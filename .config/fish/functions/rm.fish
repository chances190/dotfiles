function rm --wraps="echo -e '⚠️ \\e[1;33mWarning:\\e[0m You ran raw \\'rm\\'. Consider using \\'trm\\' instead, or bypass with \\'command rm\\'.'" --description 'Discourage raw rm in favor of trm'
    echo (set_color yellow)"[Warning]"(set_color normal)": Blocked raw 'rm'. Trash it with 'trm' instead, or bypass with 'command rm'." >&2
    return 1
end
