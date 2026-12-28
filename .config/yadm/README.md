# yadm notes

## TODO: secrets & Bitwarden

Deliberately untracked for now:

- `.ssh/id_ed25519`, `.ssh/known_hosts` (and `known_hosts.old`)
- `.ssh/aur`, `.ssh/laptop-sanches-ed25519` (private keys only)
- `.config/rclone/rclone.conf` (contains remote tokens)

Eventually either move these into Bitwarden, or store the passphrase for
`~/.local/share/yadm/archive` in Bitwarden, then run `yadm encrypt`, add the
archive, and commit it. `.config/yadm/encrypt` already lists the SSH paths to
include.

## LibreWolf

Hardening prefs live in `.config/librewolf/librewolf/librewolf.overrides.cfg`
(tracked). Browser profile directories under
`.config/librewolf/librewolf/*/` (prefs.js, logins, extensions, session state)
stay untracked.
