# Sourced by the scripts that start the real app: everything the app keeps goes to a new temporary folder, so that the
# user's own repertoire and settings are never opened or changed. The session bus is shut off as well, because the
# keychain with the user's sign-ins is reached over it.
ISOLATED=$(mktemp -d "${TMPDIR:-/tmp}/repmaster-real-app.XXXXXX") || exit 1
export HOME=$ISOLATED/home XDG_DATA_HOME=$ISOLATED/data XDG_CONFIG_HOME=$ISOLATED/config XDG_CACHE_HOME=$ISOLATED/cache
export DBUS_SESSION_BUS_ADDRESS=disabled:
mkdir -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
