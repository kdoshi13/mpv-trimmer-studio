#!/usr/bin/env bash
set -euo pipefail

# Automates mpv + trimmer.lua configuration on macOS and Linux
# Supports Normal (~/.config/mpv), Flatpak (Linux), and Portable (portable_config/) installs.

MODE=""
PORTABLE_DIR=""
LUA_PATH=""
INSTALL_DEPS=0

usage() {
  cat <<'EOF'
Usage: ./setup-trimmer.sh [OPTIONS]

Options:
  --mode <normal|portable|flatpak>  Installation mode (prompts if omitted)
  --dir <path>                      Target portable folder containing mpv (portable mode)
  --lua <path>                      Explicit path to trimmer.lua if not alongside script
  --install-deps                    Attempt automatic mpv/ffmpeg install (brew/apt/dnf/pacman)
  -h, --help                        Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) MODE="${2:-}"; shift 2 ;;
    --dir) PORTABLE_DIR="${2:-}"; shift 2 ;;
    --lua) LUA_PATH="${2:-}"; shift 2 ;;
    --install-deps) INSTALL_DEPS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

OS="$(uname -s)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

find_file() {
  for candidate in "$@"; do
    if [[ -n "$candidate" && -f "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

backup_and_copy() {
  local src="$1"
  local dst="$2"
  mkdir -p "$(dirname "$dst")"
  if [[ -f "$dst" ]]; then
    if ! cmp -s "$src" "$dst"; then
      local bak="${dst}.bak.$(date +%Y%m%d-%H%M%S)"
      cp -p "$dst" "$bak"
      echo "  [backup] $bak"
    fi
  fi
  cp "$src" "$dst"
  echo "  [ok] $dst"
}

SRC_LUA="${LUA_PATH}"
if [[ -z "$SRC_LUA" ]]; then
  SRC_LUA="$(find_file \
    "$SCRIPT_DIR/trimmer.lua" \
    "$PARENT_DIR/trimmer.lua" \
    "$SCRIPT_DIR/portable_config/scripts/trimmer.lua" \
    "$SCRIPT_DIR/scripts/trimmer.lua" \
    "$PARENT_DIR/portable_config/scripts/trimmer.lua" || true)"
fi

if [[ -z "$SRC_LUA" || ! -f "$SRC_LUA" ]]; then
  echo "Error: trimmer.lua not found beside this script. Run from the extracted release folder/repo or pass --lua <path>." >&2
  exit 1
fi

SRC_TRIMMER_CONF="$(find_file \
  "$SCRIPT_DIR/portable_config/script-opts/trimmer.conf" \
  "$SCRIPT_DIR/script-opts/trimmer.conf" \
  "$PARENT_DIR/portable_config/script-opts/trimmer.conf" \
  "$SCRIPT_DIR/trimmer.conf" || true)"

SRC_MPV_CONF="$(find_file \
  "$SCRIPT_DIR/portable_config/mpv.conf" \
  "$SCRIPT_DIR/mpv.conf" \
  "$PARENT_DIR/portable_config/mpv.conf" || true)"

SRC_INPUT_CONF="$(find_file \
  "$SCRIPT_DIR/portable_config/input.conf" \
  "$SCRIPT_DIR/input.conf" \
  "$PARENT_DIR/portable_config/input.conf" || true)"

echo "=== mpv Trimmer Setup ($OS) ==="

if [[ -z "$MODE" ]]; then
  echo "Select installation mode:"
  echo "  1) Normal   (~/.config/mpv/)"
  echo "  2) Portable (portable_config/ next to mpv + ffmpeg binaries)"
  if [[ "$OS" == "Linux" ]]; then
    echo "  3) Flatpak  (~/.var/app/io.mpv.Mpv/config/mpv/)"
  fi
  read -r -p "Choose option [1]: " choice
  case "${choice:-1}" in
    2) MODE="portable" ;;
    3) MODE="flatpak" ;;
    *) MODE="normal" ;;
  esac
fi

install_system_deps() {
  if [[ "$OS" == "Darwin" ]]; then
    if command -v brew >/dev/null 2>&1; then
      brew install mpv ffmpeg
    else
      echo "Homebrew not found. Install Homebrew or run: brew install mpv ffmpeg" >&2
    fi
  elif [[ "$OS" == "Linux" ]]; then
    if command -v apt-get >/dev/null 2>&1; then
      sudo apt-get update && sudo apt-get install -y mpv ffmpeg
    elif command -v dnf >/dev/null 2>&1; then
      sudo dnf install -y mpv ffmpeg
    elif command -v pacman >/dev/null 2>&1; then
      sudo pacman -S --needed mpv ffmpeg
    else
      echo "Please install mpv and ffmpeg with your distribution package manager."
    fi
  fi
}

case "$MODE" in
  normal)
    CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/mpv"
    echo "Installing Normal configuration into: $CONFIG_DIR"
    backup_and_copy "$SRC_LUA" "$CONFIG_DIR/scripts/trimmer.lua"
    [[ -n "$SRC_TRIMMER_CONF" ]] && backup_and_copy "$SRC_TRIMMER_CONF" "$CONFIG_DIR/script-opts/trimmer.conf"
    [[ -n "$SRC_MPV_CONF" ]]     && backup_and_copy "$SRC_MPV_CONF"     "$CONFIG_DIR/mpv.conf"
    [[ -n "$SRC_INPUT_CONF" ]]   && backup_and_copy "$SRC_INPUT_CONF"   "$CONFIG_DIR/input.conf"

    missing=()
    for cmd in mpv ffmpeg ffprobe ffplay; do
      command -v "$cmd" >/dev/null 2>&1 || missing+=("$cmd")
    done
    if [[ ${#missing[@]} -gt 0 ]]; then
      echo "Missing from PATH: ${missing[*]}"
      if [[ "$INSTALL_DEPS" -eq 1 ]]; then
        install_system_deps
      else
        read -r -p "Attempt automatic install of mpv & ffmpeg? (y/N): " ans
        if [[ "${ans:-n}" =~ ^[Yy]$ ]]; then
          install_system_deps
        fi
      fi
    else
      echo "All dependencies found on PATH (mpv, ffmpeg, ffprobe, ffplay)."
    fi
    ;;

  flatpak)
    CONFIG_DIR="$HOME/.var/app/io.mpv.Mpv/config/mpv"
    echo "Installing Flatpak mpv configuration into: $CONFIG_DIR"
    backup_and_copy "$SRC_LUA" "$CONFIG_DIR/scripts/trimmer.lua"
    [[ -n "$SRC_TRIMMER_CONF" ]] && backup_and_copy "$SRC_TRIMMER_CONF" "$CONFIG_DIR/script-opts/trimmer.conf"
    [[ -n "$SRC_MPV_CONF" ]]     && backup_and_copy "$SRC_MPV_CONF"     "$CONFIG_DIR/mpv.conf"
    [[ -n "$SRC_INPUT_CONF" ]]   && backup_and_copy "$SRC_INPUT_CONF"   "$CONFIG_DIR/input.conf"
    mkdir -p "$CONFIG_DIR/bin"
    echo "Note: If Flatpak cannot access host ffmpeg, place static ffmpeg/ffprobe/ffplay inside $CONFIG_DIR/bin/."
    ;;

  portable)
    if [[ -z "$PORTABLE_DIR" ]]; then
      DEFAULT_DIR="$PARENT_DIR"
      if [[ "$OS" == "Darwin" && -d "/Applications/mpv.app/Contents/MacOS" ]]; then
        DEFAULT_DIR="/Applications/mpv.app/Contents/MacOS"
      elif [[ -x "$SCRIPT_DIR/mpv" ]]; then
        DEFAULT_DIR="$SCRIPT_DIR"
      fi
      read -r -p "Enter portable folder path [${DEFAULT_DIR}]: " entered_dir
      PORTABLE_DIR="${entered_dir:-$DEFAULT_DIR}"
    fi
    PORTABLE_DIR="${PORTABLE_DIR%/}"
    CONFIG_DIR="$PORTABLE_DIR/portable_config"
    echo "Installing Portable configuration into: $CONFIG_DIR"

    backup_and_copy "$SRC_LUA" "$CONFIG_DIR/scripts/trimmer.lua"
    [[ -n "$SRC_TRIMMER_CONF" ]] && backup_and_copy "$SRC_TRIMMER_CONF" "$CONFIG_DIR/script-opts/trimmer.conf"
    [[ -n "$SRC_MPV_CONF" ]]     && backup_and_copy "$SRC_MPV_CONF"     "$CONFIG_DIR/mpv.conf"
    [[ -n "$SRC_INPUT_CONF" ]]   && backup_and_copy "$SRC_INPUT_CONF"   "$CONFIG_DIR/input.conf"

    for bin in mpv ffmpeg ffprobe ffplay; do
      if [[ -f "$PORTABLE_DIR/$bin" ]]; then
        chmod +x "$PORTABLE_DIR/$bin"
        if [[ "$OS" == "Darwin" ]] && command -v xattr >/dev/null 2>&1; then
          xattr -d com.apple.quarantine "$PORTABLE_DIR/$bin" 2>/dev/null || true
        fi
        echo "  [found]   $PORTABLE_DIR/$bin (executable)"
      else
        echo "  [missing] $PORTABLE_DIR/$bin"
      fi
    done

    if [[ "$OS" == "Linux" && ! -f "$PORTABLE_DIR/mpv" ]]; then
      echo "Tip: Launch system mpv with portable config using:"
      echo "  mpv --config-dir=\"$CONFIG_DIR\" your-video.mp4"
    fi
    ;;

  *)
    echo "Invalid mode: $MODE (expected normal, portable, or flatpak)" >&2
    exit 1
    ;;
esac

echo "Done! Open any video in mpv and press 'Ctrl+t' to toggle the trimmer ('h' for Help, 'f' for fullscreen)."
