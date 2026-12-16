# mpv Trimmer Studio

A zero-dependency visual multi-segment video editor for **`mpv`** (`trimmer.lua`) paired with an interactive browser-based **OSD Simulator, Options Configurator & FFmpeg Pipeline Inspector**.

Trim, split, exclude, speed-adjust, rearrange, and combine multiple videos directly inside `mpv` using `mp.assdraw` overlays—then export cleanly via lossless stream copy or an automatic FFmpeg filtergraph.

---

## Features

- **Visual Multi-Segment Timeline (`mp.assdraw`)**
  - Open/close the editor anytime with **`Ctrl+t`** (forced keybinds attach only while the editor is open and cleanly restore your normal `mpv` bindings when closed).
  - Responsive 3-tier layout (**Full**, **Compact**, **Mini**) with configurable `ui_scale` so controls remain readable across 4K, 1080p, or narrow portrait windows.
  - **Keep Cut-Out Parts Visible**: Trimming with **`In [`**, **`Out ]`**, or dragging outer section edges converts the trimmed-off portion into a visible `CUT` section rather than hiding it, making it easy to restore or resize later.
- **Frame-Accurate Scrubbing & Keyframe Snapping**
  - Drag the timeline playhead cap, scrub ruler, or use mouse wheel / **`Shift+Wheel`** (`1s` scrub / `1f` step).
  - Optional async `ffprobe` keyframe detection draws keyframe ticks on the timeline and supports snap-to-keyframe (**`k`**).
- **Custom Numeric Per-Section Speed**
  - Click the **`Speed`** box or press **`x`** to type any custom numeric multiplier (e.g. `0.5`, `1.25`, `3.5`) within `[min_speed, max_speed]`, and press **`Enter`** to apply.
  - Syncs `mpv` playback speed live across sections and chains `atempo` filters automatically on export.
- **Multi-Video Combine & Drag-to-Reorder**
  - Press **`j`** (or click **`+ Vid`**) to append extra video clips via native OS file dialog (`zenity` / `kdialog` / `yad` / GTK / macOS AppleScript / PowerShell) with a built-in **In-OSD File Browser** fallback on minimal Linux/Wayland/Flatpak setups.
  - Drag section blocks horizontally on the timeline (or press **`Alt+LEFT`** / **`Alt+RIGHT`**) to reorder sections across one or multiple clips.
- **Smart Async FFmpeg Export**
  - **Lossless Copy (`-c copy`)** automatically used for single-clip `1.0x` cuts when container-compatible.
  - **Filtergraph (`-filter_complex`)** automatically used for multi-cut, reordered, speed-changed, or multi-clip exports—normalizing resolution, frame rate, silent audio tracks (`anullsrc`), even dimensions, and `yuv420p`.
  - Automatically falls back from stream copy to Filtergraph re-encoding on stream-copy errors, and remuxes read-only/raw inputs (`rmvb`, `wtv`, `bik`, `dv`, `h264`) to `fallback_format`.
- **Portable Auto-Detection, Themes & Built-in Help**
  - Automatically resolves `ffmpeg`, `ffprobe`, and `ffplay` beside `mpv` (`~~exe_dir/`), inside `bin/` folders, or from system `PATH`.
  - Cycle **6 built-in themes** (**`c`**): `amber`, `cyan`, `emerald`, `violet`, `crimson`, and `light`.
  - Press **`h`**, **`?`**, or **`F1`** for the built-in in-OSD Help & Reference page.

---

## Requirements

| Tool | Status | Purpose |
| --- | --- | --- |
| **`mpv`** | **Required** | Hosts `trimmer.lua`, renders the interactive OSD timeline, and plays/previews clips. |
| **`ffmpeg`** | **Required** | Performs lossless stream copies (`-c copy`) and multi-section / speed / multi-clip exports. |
| **`ffprobe`** | **Optional (Recommended)** | Scans keyframes for timeline ticks/snapping and reads clip metadata when combining multiple videos. |
| **`ffplay`** | **Optional** | Only used when pressing **`p`** (**`ffplay`**) or enabling `preview_after_export=yes` to preview exported files. |

---

## Installation

### Option 1: Automated Installer Scripts (Recommended)

Run the installer from the repository root or extracted release folder—it automatically backs up existing configs and installs into **Normal**, **Portable**, or **Flatpak** `mpv` folders:

- **Windows (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\portable_config\setup-trimmer.ps1
  ```
- **macOS / Linux:**
  ```bash
  chmod +x portable_config/setup-trimmer.sh && ./portable_config/setup-trimmer.sh
  ```

---

### Option 2: Manual Normal Installation

Copy the files inside `portable_config/` to your `mpv` user configuration directory:

- **Windows:** `%APPDATA%\mpv\`
- **macOS / Linux:** `~/.config/mpv/`
- **Linux Flatpak (`io.mpv.Mpv`):** `~/.var/app/io.mpv.Mpv/config/mpv/`

Target layout:

```text
<mpv-config-dir>/
├── mpv.conf
├── input.conf
├── script-opts/
│   └── trimmer.conf          # optional overrides
└── scripts/
    └── trimmer.lua
```

> Copy `trimmer.lua` from the repository root into `scripts/trimmer.lua`.

---

### Option 3: Portable Folder Setup

Keep `mpv`, `ffmpeg` (plus optional `ffprobe` / `ffplay`), and `portable_config/` side by side in one self-contained folder:

```text
mpv-portable/
├── mpv.exe                   # or mpv on macOS/Linux
├── ffmpeg.exe                # (optional: ffprobe.exe, ffplay.exe)
├── register-portable-mpv.bat # Windows optional: double-click video file association
└── portable_config/
    ├── mpv.conf
    ├── input.conf
    ├── script-opts/
    │   └── trimmer.conf
    └── scripts/
        └── trimmer.lua
```

- **macOS Gatekeeper note:** If using standalone binaries inside `mpv.app/Contents/MacOS/` or a portable folder, run:
  ```bash
  chmod +x ffmpeg ffprobe ffplay && xattr -dr com.apple.quarantine .
  ```
- **Linux portable config with system `mpv`:**
  ```bash
  mpv --config-dir=./portable_config video.mp4
  ```

---

## Keyboard Shortcuts

| Key | Scope | Action |
| --- | --- | --- |
| **`Ctrl+t`** | Global | Toggle visual trimmer OSD on/off |
| **`s`** | Editor Open | Split section under playhead into two sections |
| **`[`** / **`]`** | Editor Open | Set active section In / Out boundary (keeps trimmed-out part as `CUT`) |
| **`DEL`** | Editor Open | Toggle Exclude (`CUT`) / Restore on active section |
| **`x`** | Editor Open | Enter numeric speed input (type digits & `.`, **`Enter`** to apply, **`Esc`** to cancel) |
| **`j`** | Editor Open | Add / combine another video clip onto the timeline |
| **`Alt+LEFT`** / **`Alt+RIGHT`** | Editor Open | Move active section earlier or later in timeline order |
| **`SPACE`** | Editor Open | Play / Pause preview |
| **`LEFT`** / **`RIGHT`** | Editor Open | Step backward / forward 1 frame |
| **`UP`** / **`DOWN`** | Editor Open | Select previous / next section |
| **`Wheel`** / **`Shift+Wheel`** | Editor Open | Scrub 1s / Step 1 frame |
| **`k`** / **`l`** / **`m`** / **`a`** | Editor Open | Toggle Keyframe Snap / A-B Loop / Mute Audio / Cycle Audio Track |
| **`ENTER`** / **`p`** | Editor Open | Start FFmpeg export / Preview last export in `ffplay` |
| **`c`** | Editor Open | Cycle OSD theme (`amber`, `cyan`, `emerald`, `violet`, `crimson`, `light`) |
| **`h`** / **`?`** / **`F1`** | Editor Open | Open or close the built-in Help & Reference overlay |
| **`ESC`** | Editor Open | Cancel speed input -> close file picker -> close help -> close editor |

---

## Configuration (`script-opts/trimmer.conf`)

All options can be customized directly in `portable_config/script-opts/trimmer.conf` or via the **Options Configurator** tab in the web app:

- **Hotkeys:** `toggle_key`, `split_key`, `set_start_key`, `set_end_key`, `delete_key`, `speed_key`, `join_key`, `move_left_key`, `move_right_key`, `play_pause_key`, `step_back_key`, `step_fwd_key`, `prev_section_key`, `next_section_key`, `snap_key`, `loop_key`, `mute_key`, `audio_cycle_key`, `export_key`, `preview_export_key`, `help_key`, `theme_key`
- **Speed Bounds:** `min_speed=0.25`, `max_speed=8.0`
- **Timeline & Behavior:** `snap_to_keyframes`, `snap_threshold_sec`, `skip_excluded_in_preview`, `min_section_duration`, `wheel_seek_step`, `auto_resolve_portable_bins`, `preview_after_export`, `disable_dblclick_fullscreen`
- **Output & Encoding:** `output_dir`, `output_suffix`, `output_format`, `fallback_format`, `export_mode` (`auto` | `copy` | `reencode`), `video_encoder` (`libx264` | `libx265` | `h264_vaapi` | `hevc_vaapi`), `video_crf`, `video_preset`, `vaapi_device`, `vaapi_qp`, `audio_encoder`, `audio_bitrate`
- **Appearance:** `theme`, `ui_scale`, `font_name`

---

## Web Studio Development

The web interface lets you test the OSD simulator with local videos, inspect live FFmpeg `-filter_complex` commands, generate customized `trimmer.conf` / `trimmer.lua` files, and browse platform setup guides.

```bash
npm install
npm run dev      # Start dev server on http://localhost:3000
npm run lint     # Type-check with TypeScript (tsc --noEmit)
npm run build    # Build production bundle to dist/
```

---

## Repository Structure

```text
.
├── trimmer.lua                         # Main mpv Lua script (OSD UI + FFmpeg pipeline)
├── portable_config/
│   ├── input.conf                      # Disables double-click fullscreen toggle
│   ├── mpv.conf                        # Frame-accurate seeking & keep-open defaults
│   ├── register-portable-mpv.bat       # Windows Explorer file-type helper
│   ├── setup-trimmer.ps1               # Automated Windows installer
│   ├── setup-trimmer.sh                # Automated macOS/Linux/Flatpak installer
│   └── script-opts/
│       └── trimmer.conf                # User script options
├── src/                                # React + TypeScript Web Studio & OSD Simulator
├── public/                             # Favicons and static assets
├── CHANGELOG.md                        # Release history
└── .github/workflows/release.yml       # Automated portable bundle release workflow
```
