"""Runs a JavaScript probe in the real WebKitGTK (the engine the desktop app uses on Linux) against the dev server.

Usage: xvfb-run -a python3 scripts/webkitgtk-probe.py [probe-file] [url]
The probe is an async function body; its return value (JSON) is printed. Start `pnpm dev` first.
"""
import json
import os
import subprocess
import sys
import gi

import isolate  # noqa: F401  (temporary data folders; must come before gi is used)

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

probe = open(sys.argv[1] if len(sys.argv) > 1 else "scripts/probe-streams.probe").read()
url = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:1420/"

win = Gtk.Window()
view = WebKit2.WebView()
win.add(view)
# PROBE_W, PROBE_H: the window size (the desktop app starts at 1180 x 800)
win.set_default_size(int(os.environ.get("PROBE_W", 900)), int(os.environ.get("PROBE_H", 600)))
win.show_all()
state = {"started": False, "ticks": 0, "mark": ""}


def on_load(v, event):
    if event == WebKit2.LoadEvent.FINISHED and not state["started"]:
        state["started"] = True
        js = "(async()=>{try{const r=await (async()=>{%s})();document.title='RESULT:'+JSON.stringify(r)}catch(e){document.title='RESULT:'+JSON.stringify({error:String(e&&e.stack||e)})}})()" % probe
        v.run_javascript(js, None, None, None)


def poll():
    state["ticks"] += 1
    t = view.get_title() or ""
    # MARK:name in the title is a checkpoint: printed once, so a script can take a screenshot at that moment
    if t.startswith("MARK:") and t != state["mark"]:
        state["mark"] = t
        print(t, flush=True)
    # MOVE:x:y:n in the title asks for a real click at screen x, y (xdotool). Real input is needed where the app
    # ignores synthetic events, as the chess board does. Each request is made once.
    if t.startswith("MOVE:") and t != state.get("move"):
        state["move"] = t
        _, x, y, _n = t.split(":")
        subprocess.run(["xdotool", "mousemove", x, y, "click", "1"], check=False)
    if t.startswith("RESULT:"):
        print(json.dumps(json.loads(t[7:]), indent=2, ensure_ascii=False))
        Gtk.main_quit()
        return False
    if state["ticks"] > int(os.environ.get("PROBE_TICKS", 300)):
        print("timeout; title =", t)
        Gtk.main_quit()
        return False
    return True


view.connect("load-changed", on_load)
GLib.timeout_add(100, poll)
view.load_uri(url)
Gtk.main()
