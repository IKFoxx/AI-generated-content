#!/usr/bin/env python3
"""
memwatch GUI - monitor memory usage, detect probable memory leaks and
(optionally) stop the leaking process. Runs in its own window; no console needed.

Run:      python memwatch_gui.py        (Windows: pythonw memwatch_gui.py hides the console)
Requires: pip install psutil            (tkinter ships with Python on Windows/macOS;
                                         on Debian/Ubuntu: sudo apt install python3-tk)

How a leak is detected
----------------------
Every "Interval" seconds the resident memory (RSS) of every process is sampled.
Once a process has "Window" samples, a straight line is fitted through them. It
is flagged as a probable leak when it is above "Min size", has grown by at
least "Min growth" and "Min rate", and the growth is steady (R2 and the share
of rising samples), so a one-off spike or a cache filling up is not flagged.

What "stop the leak" means
--------------------------
A leak is a bug inside the program, so it cannot be repaired from outside. The
only remedy a monitor has is to stop the leaking process (a service manager
will usually start a fresh one). Choose what happens with "When a leak is found".
"""

import collections
import datetime
import os
import queue
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk

try:
    import psutil
except ImportError:
    _r = tk.Tk()
    _r.withdraw()
    messagebox.showerror("memwatch", "This program needs psutil.\n\nInstall it with:\n    pip install psutil")
    sys.exit(1)

MB = 1024 * 1024
LOG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "memwatch.log")

# Never stopped automatically or manually, whatever the settings.
PROTECTED_NAMES = {
    "systemd", "init", "launchd", "kernel_task", "kthreadd", "sshd", "dbus-daemon",
    "xorg", "x", "xwayland", "gnome-shell", "plasmashell", "windowserver",
    "loginwindow", "finder", "dockerd", "containerd",
    "system", "system idle process", "registry", "smss.exe", "csrss.exe",
    "wininit.exe", "winlogon.exe", "services.exe", "lsass.exe", "svchost.exe",
    "explorer.exe", "dwm.exe", "memory compression",
}

ACTIONS = {
    "Only report": "report",
    "Ask me first": "ask",
    "Stop automatically": "auto",
}


# --------------------------------------------------------------------------- #
# Detection helpers
# --------------------------------------------------------------------------- #
def fit_line(samples):
    """Least-squares fit of memory (MB) against time (min).

    samples: list of (monotonic_seconds, rss_bytes)
    Returns (slope_mb_per_min, r_squared, rising_fraction, growth_mb) or None.
    """
    n = len(samples)
    if n < 3:
        return None
    t0 = samples[0][0]
    xs = [(t - t0) / 60.0 for t, _ in samples]
    ys = [rss / MB for _, rss in samples]
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return None
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    ss_tot = sum((y - my) ** 2 for y in ys)
    ss_res = sum((y - (my + slope * (x - mx))) ** 2 for x, y in zip(xs, ys))
    r2 = 1 - ss_res / ss_tot if ss_tot > 0 else 0.0
    rising = sum(1 for a, b in zip(ys, ys[1:]) if b >= a) / (n - 1)
    return slope, r2, rising, ys[-1] - ys[0]


def protected_pids():
    """PIDs that must never be stopped: this program and its parents."""
    pids = {0, 1, os.getpid()}
    try:
        for parent in psutil.Process().parents():
            pids.add(parent.pid)
    except psutil.Error:
        pass
    return pids


def stop_process(pid, create_time, force, grace):
    """Terminate a process, optionally force-kill it. Returns (ok, message)."""
    try:
        p = psutil.Process(pid)
        if create_time is not None and abs(p.create_time() - create_time) > 1:
            return True, "process no longer exists (PID was reused)"
        p.terminate()
        try:
            p.wait(grace)
            return True, "exited after terminate"
        except psutil.TimeoutExpired:
            if not force:
                return False, f"still running after {grace:.0f}s (enable force-kill to stop it)"
        p.kill()
        p.wait(5)
        return True, "force-killed"
    except psutil.NoSuchProcess:
        return True, "already gone"
    except psutil.AccessDenied:
        return False, "access denied (run as administrator/root to stop it)"
    except psutil.TimeoutExpired:
        return False, "did not exit even after kill"


# --------------------------------------------------------------------------- #
# Background monitor thread
# --------------------------------------------------------------------------- #
class Monitor(threading.Thread):
    """Samples memory in the background and reports to the GUI through a queue."""

    def __init__(self, settings, out_queue):
        super().__init__(daemon=True)
        self.settings = settings            # replaced (not mutated) by the GUI
        self.q = out_queue
        self.stop_event = threading.Event()
        self.history = collections.defaultdict(lambda: collections.deque(maxlen=2000))
        self.flagged = set()                # leaks already reported
        self.waiting = set()                # leaks seen but RAM still below "act above"

    def run(self):
        while not self.stop_event.is_set():
            s = self.settings
            try:
                self.cycle(s)
            except Exception as exc:        # keep the monitor alive whatever happens
                self.q.put(("log", f"monitor error: {exc!r}"))
            self.stop_event.wait(s["interval"])

    def cycle(self, s):
        now = time.monotonic()
        skip = protected_pids()
        vm = psutil.virtual_memory()
        sw = psutil.swap_memory()
        alive, rows = set(), []

        for p in psutil.process_iter(["pid", "name", "memory_info", "create_time"]):
            info = p.info
            mi = info.get("memory_info")
            if mi is None:
                continue
            pid = info["pid"]
            key = (pid, info.get("create_time"))
            alive.add(key)
            hist = self.history[key]
            hist.append((now, mi.rss))

            name = info.get("name") or "?"
            rss_mb = mi.rss / MB
            samples = list(hist)[-s["window"]:]
            full = len(samples) >= s["window"]
            fit = fit_line(samples)
            rate = fit[0] if fit else 0.0
            met = bool(
                full and fit and rss_mb >= s["min_rss"] and fit[3] >= s["min_growth"]
                and fit[0] >= s["min_rate"] and fit[1] >= s["min_r2"] and fit[2] >= 0.8
            )
            is_prot = pid in skip or name.lower() in s["protect"]

            if met:
                state = "Leak suspected" + (" (protected)" if is_prot else "")
            else:
                state = "OK" if full else "Learning..."
            rows.append((str(pid), key, name, rss_mb, rate, state, met))

            if met and key not in self.flagged:
                if s["action"] != "report" and not is_prot and vm.percent < s["act_above"]:
                    if key not in self.waiting:
                        self.waiting.add(key)
                        self.q.put(("log", f"Possible leak in {name} (PID {pid}), but RAM is at "
                                           f"{vm.percent:.0f}% (< {s['act_above']:.0f}%), waiting."))
                    continue
                self.flagged.add(key)
                self.waiting.discard(key)
                self.q.put(("leak", {
                    "key": key, "pid": pid, "name": name, "rss": rss_mb,
                    "rate": fit[0], "growth": fit[3], "r2": fit[1], "window": s["window"],
                    "protected": is_prot,
                }))

        for key in list(self.history):      # forget processes that are gone
            if key not in alive:
                del self.history[key]
                self.flagged.discard(key)
                self.waiting.discard(key)

        rows.sort(key=lambda r: r[3], reverse=True)
        shown = [r for i, r in enumerate(rows) if i < 40 or r[6]]
        self.q.put(("status", {
            "percent": vm.percent, "used": vm.used / MB, "total": vm.total / MB,
            "available": vm.available / MB, "swap": sw.percent,
            "rows": shown, "leaks": sum(1 for r in rows if r[6]),
        }))


# --------------------------------------------------------------------------- #
# GUI
# --------------------------------------------------------------------------- #
class App:
    GRAPH_POINTS = 120

    def __init__(self, root):
        self.root = root
        root.title("memwatch - memory monitor")
        root.geometry("1000x780")
        root.minsize(860, 640)

        self.q = queue.Queue()
        self.monitor = None
        self.pending = collections.deque()   # leaks waiting for a yes/no answer
        self.dialog_open = False
        self.row_keys = {}                   # tree iid -> (pid, create_time)
        self.graph = collections.deque(maxlen=self.GRAPH_POINTS)

        self.build_ui()
        self.root.protocol("WM_DELETE_WINDOW", self.on_close)
        self.root.after(200, self.poll)

    # ---- layout ----------------------------------------------------------- #
    def build_ui(self):
        pad = {"padx": 8, "pady": 4}

        # System memory
        top = ttk.LabelFrame(self.root, text="System memory")
        top.pack(fill="x", **pad)
        self.lbl_ram = ttk.Label(top, text="RAM: -", font=("TkDefaultFont", 11, "bold"))
        self.lbl_ram.pack(anchor="w", padx=8, pady=(6, 0))
        self.bar = ttk.Progressbar(top, maximum=100)
        self.bar.pack(fill="x", padx=8, pady=4)
        self.lbl_extra = ttk.Label(top, text="")
        self.lbl_extra.pack(anchor="w", padx=8)
        self.canvas = tk.Canvas(top, height=110, bg="#ffffff", highlightthickness=1,
                                highlightbackground="#bbbbbb")
        self.canvas.pack(fill="x", padx=8, pady=6)
        self.canvas.bind("<Configure>", lambda e: self.draw_graph())

        # Settings
        sf = ttk.LabelFrame(self.root, text="Settings")
        sf.pack(fill="x", **pad)
        self.vars = {}
        fields = [
            ("interval", "Interval (s)", "5"), ("window", "Window (samples)", "24"),
            ("min_rss", "Min size (MB)", "200"), ("min_growth", "Min growth (MB)", "50"),
            ("min_rate", "Min rate (MB/min)", "10"), ("min_r2", "Min fit (R2)", "0.9"),
            ("act_above", "Act only above RAM %", "0"), ("grace", "Grace after stop (s)", "10"),
        ]
        for i, (key, label, default) in enumerate(fields):
            r, c = divmod(i, 4)
            ttk.Label(sf, text=label).grid(row=r, column=c * 2, sticky="e", padx=(8, 4), pady=3)
            var = tk.StringVar(value=default)
            ttk.Entry(sf, textvariable=var, width=8).grid(row=r, column=c * 2 + 1, sticky="w", pady=3)
            self.vars[key] = var

        ttk.Label(sf, text="When a leak is found").grid(row=2, column=0, sticky="e", padx=(8, 4), pady=3)
        self.action_var = tk.StringVar(value="Ask me first")
        ttk.Combobox(sf, textvariable=self.action_var, values=list(ACTIONS), state="readonly",
                     width=18).grid(row=2, column=1, columnspan=2, sticky="w", pady=3)
        self.force_var = tk.BooleanVar(value=True)
        ttk.Checkbutton(sf, text="Force-kill if it won't exit", variable=self.force_var
                        ).grid(row=2, column=3, columnspan=2, sticky="w", pady=3)
        self.logfile_var = tk.BooleanVar(value=False)
        ttk.Checkbutton(sf, text="Save log to memwatch.log", variable=self.logfile_var
                        ).grid(row=2, column=5, columnspan=2, sticky="w", pady=3)
        ttk.Label(sf, text="Never stop (names, comma-separated)").grid(
            row=3, column=0, columnspan=3, sticky="e", padx=(8, 4), pady=3)
        self.protect_var = tk.StringVar()
        ttk.Entry(sf, textvariable=self.protect_var, width=50).grid(
            row=3, column=3, columnspan=5, sticky="we", pady=3)

        # Buttons
        bf = ttk.Frame(self.root)
        bf.pack(fill="x", **pad)
        self.btn_start = ttk.Button(bf, text="Start monitoring", command=self.toggle)
        self.btn_start.pack(side="left")
        ttk.Button(bf, text="Apply settings", command=self.apply).pack(side="left", padx=6)
        ttk.Button(bf, text="Stop selected process", command=self.stop_selected).pack(side="left")
        self.lbl_state = ttk.Label(bf, text="Stopped")
        self.lbl_state.pack(side="right")

        # Process table
        pf = ttk.LabelFrame(self.root, text="Processes (largest first)")
        pf.pack(fill="both", expand=True, **pad)
        cols = ("name", "pid", "mem", "rate", "state")
        self.tree = ttk.Treeview(pf, columns=cols, show="headings", height=9, selectmode="browse")
        for col, text, width, anchor in [
            ("name", "Process", 260, "w"), ("pid", "PID", 70, "e"),
            ("mem", "Memory (MB)", 110, "e"), ("rate", "Trend (MB/min)", 120, "e"),
            ("state", "Status", 200, "w"),
        ]:
            self.tree.heading(col, text=text)
            self.tree.column(col, width=width, anchor=anchor)
        sb = ttk.Scrollbar(pf, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=sb.set)
        self.tree.pack(side="left", fill="both", expand=True)
        sb.pack(side="right", fill="y")
        self.tree.tag_configure("leak", background="#ffd6d6")
        self.tree.tag_configure("prot", background="#fff1c2")

        # Log
        lf = ttk.LabelFrame(self.root, text="Log")
        lf.pack(fill="both", expand=True, **pad)
        self.log_text = tk.Text(lf, height=7, state="disabled", wrap="word")
        lsb = ttk.Scrollbar(lf, orient="vertical", command=self.log_text.yview)
        self.log_text.configure(yscrollcommand=lsb.set)
        self.log_text.pack(side="left", fill="both", expand=True)
        lsb.pack(side="right", fill="y")

    # ---- settings --------------------------------------------------------- #
    def read_settings(self):
        try:
            s = {
                "interval": float(self.vars["interval"].get()),
                "window": int(float(self.vars["window"].get())),
                "min_rss": float(self.vars["min_rss"].get()),
                "min_growth": float(self.vars["min_growth"].get()),
                "min_rate": float(self.vars["min_rate"].get()),
                "min_r2": float(self.vars["min_r2"].get()),
                "act_above": float(self.vars["act_above"].get()),
                "grace": float(self.vars["grace"].get()),
            }
        except ValueError:
            messagebox.showerror("Invalid setting", "All settings must be numbers.")
            return None
        if s["interval"] <= 0 or s["window"] < 3 or s["grace"] < 0:
            messagebox.showerror("Invalid setting", "Interval must be > 0 and window at least 3.")
            return None
        s["action"] = ACTIONS[self.action_var.get()]
        s["force"] = self.force_var.get()
        s["protect"] = PROTECTED_NAMES | {n.strip().lower() for n in self.protect_var.get().split(",") if n.strip()}
        return s

    def apply(self):
        s = self.read_settings()
        if s is None:
            return False
        self.settings = s
        if self.monitor:
            self.monitor.settings = s
            self.log("Settings applied.")
        return True

    # ---- start / stop ----------------------------------------------------- #
    def toggle(self):
        if self.monitor:
            self.monitor.stop_event.set()
            self.monitor = None
            self.btn_start.config(text="Start monitoring")
            self.lbl_state.config(text="Stopped")
            self.log("Monitoring stopped.")
            return
        if not self.apply():
            return
        self.monitor = Monitor(self.settings, self.q)
        self.monitor.start()
        self.btn_start.config(text="Stop monitoring")
        self.lbl_state.config(text="Monitoring...")
        self.log(f"Monitoring started (interval {self.settings['interval']:g}s, "
                 f"window {self.settings['window']}, action: {self.action_var.get()}).")

    # ---- queue from the monitor thread ------------------------------------ #
    def poll(self):
        try:
            while True:
                kind, data = self.q.get_nowait()
                if kind == "status":
                    self.on_status(data)
                elif kind == "leak":
                    self.on_leak(data)
                elif kind == "log":
                    self.log(data)
        except queue.Empty:
            pass
        self.root.after(200, self.poll)

    def on_status(self, d):
        self.lbl_ram.config(text=f"RAM: {d['percent']:.0f}% used  ({d['used']:.0f} of {d['total']:.0f} MB)")
        self.bar["value"] = d["percent"]
        self.lbl_extra.config(text=f"Available: {d['available']:.0f} MB    Swap: {d['swap']:.0f}%    "
                                   f"Suspected leaks: {d['leaks']}")
        self.graph.append(d["percent"])
        self.draw_graph()
        self.update_tree(d["rows"])

    def update_tree(self, rows):
        selected = self.tree.selection()
        wanted = {r[0] for r in rows}
        for iid in self.tree.get_children():
            if iid not in wanted:
                self.tree.delete(iid)
                self.row_keys.pop(iid, None)
        for index, (iid, key, name, mem, rate, state, met) in enumerate(rows):
            tag = ("prot",) if met and "protected" in state else (("leak",) if met else ())
            values = (name, key[0], f"{mem:,.0f}", f"{rate:+.1f}", state)
            if self.tree.exists(iid):
                self.tree.item(iid, values=values, tags=tag)
            else:
                self.tree.insert("", "end", iid=iid, values=values, tags=tag)
            self.tree.move(iid, "", index)
            self.row_keys[iid] = key
        if selected and self.tree.exists(selected[0]):
            self.tree.selection_set(selected[0])

    def draw_graph(self):
        c = self.canvas
        c.delete("all")
        w, h = c.winfo_width(), c.winfo_height()
        if w < 20 or h < 20:
            return
        for pct in (25, 50, 75):
            y = h - h * pct / 100
            c.create_line(0, y, w, y, fill="#eeeeee")
            c.create_text(4, y - 1, text=f"{pct}%", anchor="sw", fill="#999999", font=("TkDefaultFont", 7))
        pts = list(self.graph)
        if len(pts) >= 2:
            step = w / (self.GRAPH_POINTS - 1)
            x0 = w - step * (len(pts) - 1)
            coords = []
            for i, v in enumerate(pts):
                coords += [x0 + i * step, h - (h - 4) * v / 100 - 2]
            c.create_line(*coords, fill="#d32f2f" if pts[-1] >= 85 else "#1976d2", width=2)

    # ---- leak handling ----------------------------------------------------- #
    def on_leak(self, leak):
        text = (f"POSSIBLE LEAK: {leak['name']} (PID {leak['pid']}) now {leak['rss']:.0f} MB, "
                f"+{leak['growth']:.0f} MB over {leak['window']} samples "
                f"({leak['rate']:.1f} MB/min, fit R2={leak['r2']:.2f})")
        self.log(text)
        action = self.settings["action"]
        if leak["protected"]:
            self.log("  -> protected process, will not be stopped.")
        elif action == "auto":
            self.stop_in_thread(leak["key"], leak["name"])
        elif action == "ask":
            self.pending.append(leak)
            self.next_dialog()

    def next_dialog(self):
        if self.dialog_open or not self.pending:
            return
        leak = self.pending.popleft()
        self.dialog_open = True
        try:
            yes = messagebox.askyesno(
                "Possible memory leak",
                f"{leak['name']} (PID {leak['pid']}) is using {leak['rss']:.0f} MB and growing by "
                f"{leak['rate']:.1f} MB/min.\n\nStop this process?\n\n"
                "Unsaved work in that program will be lost.",
                icon="warning")
        finally:
            self.dialog_open = False
        if yes:
            self.stop_in_thread(leak["key"], leak["name"])
        else:
            self.log(f"  -> {leak['name']} (PID {leak['pid']}) left running.")
        self.root.after(100, self.next_dialog)

    def stop_selected(self):
        sel = self.tree.selection()
        if not sel:
            messagebox.showinfo("Stop process", "Select a process in the list first.")
            return
        key = self.row_keys.get(sel[0])
        name = self.tree.item(sel[0], "values")[0]
        if key is None:
            return
        if key[0] in protected_pids() or name.lower() in PROTECTED_NAMES | {
                n.strip().lower() for n in self.protect_var.get().split(",") if n.strip()}:
            messagebox.showwarning("Protected", f"{name} is a protected process and will not be stopped.")
            return
        if messagebox.askyesno("Stop process", f"Stop {name} (PID {key[0]})?\n\n"
                                               "Unsaved work in that program will be lost.",
                               icon="warning"):
            self.stop_in_thread(key, name)

    def stop_in_thread(self, key, name):
        s = getattr(self, "settings", None) or self.read_settings()
        if s is None:
            return
        force, grace = s["force"], s["grace"]
        self.log(f"Stopping {name} (PID {key[0]})...")

        def work():
            ok, msg = stop_process(key[0], key[1], force, grace)
            self.q.put(("log", f"  -> {name} (PID {key[0]}): {msg}" + ("" if ok else "  [NOT stopped]")))

        threading.Thread(target=work, daemon=True).start()

    # ---- log ---------------------------------------------------------------- #
    def log(self, msg):
        line = f"{datetime.datetime.now():%H:%M:%S}  {msg}"
        t = self.log_text
        t.config(state="normal")
        t.insert("end", line + "\n")
        if int(t.index("end-1c").split(".")[0]) > 1000:
            t.delete("1.0", "200.0")
        t.see("end")
        t.config(state="disabled")
        if self.logfile_var.get():
            try:
                with open(LOG_FILE, "a", encoding="utf-8") as fh:
                    fh.write(f"{datetime.datetime.now():%Y-%m-%d} {line}\n")
            except OSError:
                pass

    def on_close(self):
        if self.monitor:
            self.monitor.stop_event.set()
        self.root.destroy()


def main():
    root = tk.Tk()
    App(root)
    root.mainloop()


if __name__ == "__main__":
    main()
