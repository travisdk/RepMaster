"""Imported, before gi, by the scripts that open the real WebKitGTK: everything it keeps goes to a new temporary folder,
and the session bus (the way to the keychain) is shut off, so that nothing of the user's is opened or changed.
The same as isolate.sh.
"""
import os
import tempfile

root = tempfile.mkdtemp(prefix="repmaster-real-app.")
for name, folder in (("HOME", "home"), ("XDG_DATA_HOME", "data"), ("XDG_CONFIG_HOME", "config"), ("XDG_CACHE_HOME", "cache")):
    os.environ[name] = os.path.join(root, folder)
    os.makedirs(os.environ[name])
os.environ["DBUS_SESSION_BUS_ADDRESS"] = "disabled:"
