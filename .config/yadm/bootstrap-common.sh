# Shared helpers for yadm bootstrap scripts. Sourced, not executed directly.

set -euo pipefail

if [[ $EUID -eq 0 ]]; then
    echo "Do not run bootstrap as root; sudo is used for package operations."
    exit 1
fi

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache}"
export XDG_DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
export XDG_STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"

YADM_CONF_DIR="$XDG_CONFIG_HOME/yadm"
FAILED_PACKAGES=()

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

enable_user_services() {
    command -v systemctl >/dev/null 2>&1 || return 0
    systemctl --user daemon-reload || true
    systemctl --user enable --now podman.socket || true
    if [[ -f "$XDG_CONFIG_HOME/systemd/user/kompact.service" ]]; then
        systemctl --user enable --now kompact.service || true
    fi
    if [[ -f "$XDG_CONFIG_HOME/systemd/user/rclone-bisync-obsidian.timer" && -f "$XDG_CONFIG_HOME/rclone/rclone.conf" ]]; then
        systemctl --user enable --now rclone-bisync-obsidian.timer || true
    fi
}

finish_bootstrap() {
    if [[ ${#FAILED_PACKAGES[@]} -gt 0 ]]; then
        echo
        echo "Some packages failed to install:"
        printf ' - %s\n' "${FAILED_PACKAGES[@]}"
        echo "Continuing with remaining setup."
    fi
    if [[ -f "$XDG_DATA_HOME/yadm/archive" ]]; then
        yadm decrypt || echo "Warning: failed to decrypt yadm archive."
    fi
}
