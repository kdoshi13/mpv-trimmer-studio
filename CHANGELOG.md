# Changelog

## v1.0.0

- **Multi-Section Visual Timeline**: Toggle OSD editor with `Ctrl+t`, split at playhead (`s`), drag linked boundaries, exclude/restore sections (`DEL`), and snap to `ffprobe` keyframes (`k`).
- **Per-Section Speed & Live Preview**: Set speed presets (`0.5x`–`4.0x` or `+/-` step) per section with live `mpv` playback speed sync and cut-skipping.
- **Portable Binary Auto-Resolution & Double-Click Paths**: Automatically detects `ffmpeg`, `ffprobe`, and `ffplay` beside `mpv` via `~~exe_dir/` and handles Windows Explorer double-clicked file paths cleanly.
- **Responsive Small-Window Scaling**: 3-tier adaptive OSD geometry (compact, standard, and roomy) plus configurable `ui_scale` so controls stay readable even in narrow windows.
- **Universal Container & Codec Export**: Container-matched codecs (`mp4`, `mkv`, `webm`, `mov`, `avi`, `flv`, `wmv`, `ogv`, `mpg`, `vob`, `ts`, `m2ts`, `mxf`, `gif`, `webp`, `apng`), odd-dimension & `yuv420p` normalization, cover-art skipping, `fallback_format` remuxing for read-only/raw streams (`rmvb`, `wtv`, `bik`, `dv`, `h264`), and automatic `Lossless Copy` -> `Filtergraph` retry on error.
- **Built-in Help, Wheel Scrubbing & Live Themes**: In-OSD Help page (`h` / `?` / `F1`), smooth playhead/mouse-wheel scrubbing, and 6 switchable themes (`c` key or `trimmer.conf`).
- **Multi-Video Combine & Drag-to-Reorder**: Append extra video clips (`j` / `+ Vid`) onto the timeline, drag sections horizontally (or use `Alt+LEFT` / `Alt+RIGHT`) to rearrange playback and export order, and stitch everything cleanly in FFmpeg.
- **No Double-Click Fullscreen**: Disables `mpv`'s `MBTN_LEFT_DBL` fullscreen toggle via `input.conf` and `trimmer.lua` (`disable_dblclick_fullscreen=yes`) while preserving the `f` key shortcut.
