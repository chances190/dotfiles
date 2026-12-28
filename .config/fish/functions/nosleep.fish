function nosleep --description 'Inhibit sleep during a command or interactive subshell'
    if test (count $argv) -gt 0
        systemd-inhibit --what=sleep --why="$(string join ' ' -- $argv)" -- $argv
    else
        systemd-inhibit --what=sleep --why="$(basename $SHELL) (interactive)" -- $SHELL
    end
end
