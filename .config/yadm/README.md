# yadm notes

## TODO: SSH secrets

`.ssh/id_ed25519` and `.ssh/known_hosts` are deliberately untracked for now.

Eventually either move them into Bitwarden, or store the passphrase for
`~/.local/share/yadm/archive` in Bitwarden, then run `yadm encrypt` and track
the archive. `.config/yadm/encrypt` already lists the paths to include.
