# Override fifc's directory opener to use eza.
function _fifc_open_dir -d "Show directory contents"
    eza $fifc_eza_opts -- "$fifc_candidate"
end
