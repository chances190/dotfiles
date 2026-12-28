# Shared helpers for yadm bootstrap scripts. Sourced, not executed directly.

set -euo pipefail

if [[ $EUID -eq 0 ]]; then
    echo "Do not run bootstrap as root; sudo is used for package operations."
    exit 1
fi

if ! command -v sudo >/dev/null 2>&1; then
    echo "sudo is required to bootstrap packages." >&2
    exit 1
fi

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache}"
export XDG_DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
export XDG_STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"

YADM_CONF_DIR="$XDG_CONFIG_HOME/yadm"
FAILED_PACKAGES=()
FAILED_UNITS=()

read_list() {
    local file="$1"
    mapfile -t "$2" < <(awk '!/^[[:space:]]*#/ && NF {print $1}' "$file")
}

setup_fish() {
    local fish_path current_shell
    fish_path="$(command -v fish || true)"
    if [[ -z "$fish_path" ]]; then
        echo "fish was not installed properly, aborting."
        exit 1
    fi
    current_shell="$(getent passwd "$(id -un)" | cut -d: -f7 || true)"
    if [[ "$current_shell" != "$fish_path" ]]; then
        echo "Changing default shell to fish..."
        chsh -s "$fish_path"
    fi
}

setup_fish_plugins() {
    if ! fish -c 'type -q fisher' >/dev/null 2>&1; then
        echo "Installing fisher..."
        mkdir -p "$XDG_CONFIG_HOME/fish/functions"
        if ! curl -fsSL https://raw.githubusercontent.com/jorgebucaran/fisher/main/functions/fisher.fish -o "$XDG_CONFIG_HOME/fish/functions/fisher.fish"; then
            echo "Failed to install fisher." >&2
            FAILED_PACKAGES+=("fisher")
            return 0
        fi
    fi
    echo "Updating fish plugins..."
    if ! fish -c 'fisher update'; then
        echo "Failed to update fish plugins." >&2
        FAILED_PACKAGES+=("fish-plugins")
    fi
}

enable_user_services() {
    command -v systemctl >/dev/null 2>&1 || return 0
    if ! systemctl --user daemon-reload; then
        FAILED_UNITS+=("daemon-reload")
        return 0
    fi
    local unit
    if ! systemctl --user enable --now podman.socket; then
        FAILED_UNITS+=("podman.socket")
    fi
    if [[ -f "$XDG_CONFIG_HOME/systemd/user/kompact.service" ]]; then
        if ! systemctl --user enable --now kompact.service; then
            FAILED_UNITS+=("kompact.service")
        fi
    fi
    if [[ -f "$XDG_CONFIG_HOME/systemd/user/rclone-bisync-obsidian.timer" && -f "$XDG_CONFIG_HOME/rclone/rclone.conf" ]]; then
        if ! systemctl --user enable --now rclone-bisync-obsidian.timer; then
            FAILED_UNITS+=("rclone-bisync-obsidian.timer")
        fi
    fi
}

finish_bootstrap() {
    if [[ ${#FAILED_PACKAGES[@]} -gt 0 ]]; then
        echo
        echo "Some packages/plugins failed to install:"
        printf ' - %s\n' "${FAILED_PACKAGES[@]}"
    fi
    if [[ ${#FAILED_UNITS[@]} -gt 0 ]]; then
        echo
        echo "Some user units failed to enable:"
        printf ' - %s\n' "${FAILED_UNITS[@]}"
    fi
    if [[ ${#FAILED_PACKAGES[@]} -gt 0 || ${#FAILED_UNITS[@]} -gt 0 ]]; then
        echo "Continuing with remaining setup."
    fi
    if [[ -f "$XDG_DATA_HOME/yadm/archive" ]]; then
        if ! yadm decrypt; then
            echo "Warning: failed to decrypt yadm archive." >&2
        fi
    fi
}
