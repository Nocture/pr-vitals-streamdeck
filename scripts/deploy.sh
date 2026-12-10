#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_DIR=$(dirname "$SCRIPT_DIR")
source "$SCRIPT_DIR/windows-paths.sh"

if [ ! -d "$STREAMDECK_PLUGINS_DIR" ]; then
    echo "$STREAMDECK_PLUGINS_DIR is missing. Is Stream Deck installed on this PC?" >&2
    exit 1
fi

cd "$REPO_DIR"
source "$SCRIPT_DIR/use-node.sh"
set -u
# Type check, tests, build and manifest check. A failure stops the deploy before anything is copied.
npm run check

mkdir -p "$STREAMDECK_PLUGIN_DIR"
rsync -a --delete --exclude logs/ "$PLUGIN_FOLDER/" "$STREAMDECK_PLUGIN_DIR/"
echo "Deployed to $STREAMDECK_PLUGIN_DIR"

isStreamDeckRunning() {
    (cd /mnt/c && tasklist.exe /FI "IMAGENAME eq $STREAMDECK_PROCESS" /NH 2>/dev/null) | grep -qi "$STREAMDECK_PROCESS"
}

# Stream Deck starts each plugin as a direct child process. An app that a plugin opens, such as an editor that a
# key launches, is a grandchild. Only Stream Deck and its plugins stop, so that app keeps running.
stopStreamDeck() {
    (cd /mnt/c && powershell.exe -NoProfile -Command "
        \$processes = Get-CimInstance Win32_Process
        \$appIds = @(\$processes | Where-Object Name -eq '$STREAMDECK_PROCESS' | ForEach-Object ProcessId)
        \$pluginIds = @(\$processes | Where-Object { \$appIds -contains \$_.ParentProcessId } | ForEach-Object ProcessId)
        \$appIds + \$pluginIds | ForEach-Object { Stop-Process -Id \$_ -Force -ErrorAction SilentlyContinue }
    ") || true
}

# A restart of the whole app, because Stream Deck ignores the streamdeck://plugins/restart request that comes from WSL.
# The stop is forced: a change that is being typed in the Stream Deck window at that moment is lost.
restartStreamDeck() {
    local waitedSeconds=0
    stopStreamDeck
    while isStreamDeckRunning && ((waitedSeconds < STOP_TIMEOUT_SECONDS)); do
        sleep 1
        waitedSeconds=$((waitedSeconds + 1))
    done
    # Start-Process, not `cmd.exe /c start`: the app must not inherit this script's output, or the script never ends.
    (cd /mnt/c && powershell.exe -NoProfile -Command "Start-Process -FilePath '$STREAMDECK_APP_WINDOWS'")
    echo "Restarted Stream Deck"
}

STOP_TIMEOUT_SECONDS=10
if [ -e "$(wslpath "$STREAMDECK_APP_WINDOWS")" ]; then
    restartStreamDeck
fi
