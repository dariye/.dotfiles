set -g fish_greeting

if not functions -q fisher
    set -q XDG_CONFIG_HOME; or set XDG_CONFIG_HOME ~/.config
    curl --max-time 10 https://raw.githubusercontent.com/jorgebucaran/fisher/4.4.8/functions/fisher.fish --create-dirs -sLo $XDG_CONFIG_HOME/fish/functions/fisher.fish
    fish -c fisher
end

if type -q hx
    alias vim='hx'
    alias vi='hx'
end

set -gx LC_ALL en_GB.UTF-8

fish_add_path $HOME/.local/bin $HOME/go/bin

/opt/homebrew/bin/brew shellenv | source

starship init fish | source
mise activate fish | source


# Machine-local additions (installer-appended PATH lines, tokens such as
# GITHUB_TOKEN for mise) live in an untracked file, never in this repo.
test -f ~/.config/fish/local.fish; and source ~/.config/fish/local.fish

# Added by OrbStack: command-line tools and integration
# This won't be added again if you remove it.
source ~/.orbstack/shell/init2.fish 2>/dev/null || :
