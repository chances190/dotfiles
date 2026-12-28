if not functions -q __fish_help
    functions -c help __fish_help
end

function help --description 'Show command help'
    if test (count $argv) -eq 0
        __fish_help
        return
    end

    $argv --help 2>&1 | bat -plhelp
end
