function help --description 'Show command help'
    if test (count $argv) -eq 0
        man fish
        return
    end

    $argv --help 2>&1 | bat -plhelp
end
