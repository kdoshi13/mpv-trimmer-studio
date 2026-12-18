--[[
  trimmer.lua - Visual Multi-Segment Video Editor & Trimmer for mpv

  Features:
  - Normalized 1280x720 OSD UI built purely with mp.assdraw & mp.create_osd_overlay
  - Non-intrusive forced keybinds active only while editor is toggled open (default: `Ctrl+t`)
  - Multi-section timeline: split at playhead (`s`), draggable boundaries, exclude/drop (`DEL`)
  - Async ffprobe keyframe extraction, timeline tick marks, snap-to-keyframe & hover tooltip
  - Per-section speed controls with real-time mpv speed sync & optional cut skipping during preview
  - Precision transport bar: play/pause, frame-back-step, frame-step, prev/next section, A-B loop
  - Smart async FFmpeg export engine: auto-selects Lossless Copy (-c copy) vs. full
    -filter_complex pipeline (trim/setpts + atrim/asetpts + chained atempo + concat)
  - Audio track cycler (aid), mute (-an) toggle, and persistent OSD export status badge
  - Built-in responsive in-OSD Help & Reference page (`h`, `?`, or `F1`)

  Portable Installation (recommended):
    Place mpv.exe, ffmpeg.exe, ffprobe.exe, and ffplay.exe in the same folder:
      mpv-portable/
        mpv.exe
        ffmpeg.exe
        ffprobe.exe
        ffplay.exe
        portable_config/
          scripts/trimmer.lua
          script-opts/trimmer.conf  (optional)

    Standard Installation:
      Linux/macOS: ~/.config/mpv/scripts/trimmer.lua
      Windows:     %APPDATA%\mpv\scripts\trimmer.lua
]]

local mp      = require("mp")
local assdraw = require("mp.assdraw")
local options = require("mp.options")
local utils   = require("mp.utils")
local msg     = require("mp.msg")

--------------------------------------------------------------------------------
-- 1. User-Configurable Options (override via script-opts/trimmer.conf)
--------------------------------------------------------------------------------
local opts = {
    -- Keybindings
    toggle_key        = "Ctrl+t",
    split_key         = "s",
    set_start_key     = "[",
    set_end_key       = "]",
    delete_key        = "DEL",
    play_pause_key    = "SPACE",
    step_back_key     = "LEFT",
    step_fwd_key      = "RIGHT",
    prev_section_key  = "UP",
    next_section_key  = "DOWN",
    snap_key          = "k",
    loop_key          = "l",
    mute_key          = "m",
    audio_cycle_key   = "a",
    export_key        = "ENTER",
    preview_export_key = "p",
    join_key          = "j",
    move_left_key     = "Alt+LEFT",
    move_right_key    = "Alt+RIGHT",
    help_key           = "h",
    theme_key          = "c",
    speed_key          = "x",
    avoid_overlap_key  = "o",
    ripple_key         = "r",
    export_mode_key    = "e",
    osd_pos_key        = "u",
    size_preset_key    = "g",
    subtitle_key       = "b",
    save_conf_key      = "Ctrl+s",

    -- Speed controls
    min_speed          = 0.25,
    max_speed          = 8.0,

    -- Behavior
    snap_to_keyframes        = true,
    snap_threshold_sec       = 0.75,
    skip_excluded_in_preview = true,
    avoid_video_overlap      = false,
    ripple_mode              = false,
    osd_position             = "bottom", -- "bottom" | "top"
    min_section_duration     = 0.001,
    wheel_seek_step          = 1.0,     -- Seconds per mouse-wheel tick when editor is open
    auto_resolve_portable_bins = true,  -- Auto-find ffmpeg/ffprobe/ffplay next to mpv
    preview_after_export     = false,   -- Auto-open exported file in ffplay on success
    disable_dblclick_fullscreen = true, -- Disable mouse double-click fullscreen toggle (press 'f' instead)

    -- Output & FFmpeg encoding
    output_dir        = "",             -- Empty = same directory as source video (supports ~~exe_dir/exports)
    output_suffix     = "_trimmed",
    output_format     = "",             -- Empty = preserve source extension (auto-remuxes read-only formats to fallback_format)
    fallback_format   = "mp4",          -- Output container when input format is read-only/raw (e.g. rmvb, wtv, bik, dv, h264)
    export_mode       = "auto",         -- "auto" (Copy 1.0x single cut w/ Filtergraph fallback) | "copy" | "reencode"
    subtitle_mode     = "drop",         -- "drop" | "keep" | "burn"
    target_size_mb    = 0,              -- 0 = quality CRF/QP; >0 targets size in MB (e.g. 8, 10, 25, 50, 100)
    ffmpeg_path       = "ffmpeg",
    ffprobe_path      = "ffprobe",
    ffplay_path       = "ffplay",
    video_encoder     = "libx264",      -- libx264, libx265, h264_nvenc, hevc_nvenc, h264_qsv, hevc_qsv, h264_amf, hevc_amf, h264_videotoolbox, hevc_videotoolbox, h264_vaapi, hevc_vaapi
    video_crf         = 18,
    video_preset      = "medium",
    vaapi_device      = "/dev/dri/renderD128",
    vaapi_qp          = 20,
    audio_encoder     = "aac",
    audio_bitrate     = "192k",

    -- Visual theme (presets: amber | cyan | emerald | violet | crimson | light, or custom ASS BGR hex: BBGGRR)
    theme              = "amber",
    ui_scale           = 1.0,           -- Overall UI scale multiplier (0.5 - 2.5)
    font_name          = "DejaVu Sans Mono",
    debug_layout       = false,
    panel_bg           = "18130E",      -- Deep slate
    panel_alpha        = "18",          -- Hex alpha (00 = opaque, FF = transparent)
    panel_border       = "3A3128",
    track_bg           = "221B15",
    text_color         = "F5F3F0",
    text_muted         = "A89E94",
    accent_color       = "3C9AE5",      -- Warm amber (#E59A3C in BGR)
    accent_hover       = "54AEF2",
    active_text_color  = "120E0B",
    seg_normal_color   = "7A5B3E",      -- Slate blue (#3E5B7A) for 1.0x
    seg_fast_color     = "2B7BE0",      -- Warm orange (#E07B2B) for > 1.0x
    seg_slow_color     = "9E8D2A",      -- Cool teal (#2A8D9E) for < 1.0x
    seg_excluded_color = "2A2522",      -- Muted charcoal for dropped sections
    seg_active_border  = "FFFFFF",
    playhead_color     = "4444EF",      -- Crisp red (#EF4444)
    keyframe_color     = "4EC6F0",      -- Gold (#F0C64E)
    btn_bg             = "2B241D",
    btn_hover          = "3D342B",
    btn_active         = "3C9AE5",
    btn_danger         = "4842D6",      -- Crimson (#D64248)
    danger_hover       = "5A54E6",
    btn_success        = "4AA316",      -- Emerald (#16A34A)
}

local THEME_COLOR_KEYS = {
    "panel_bg", "panel_alpha", "panel_border", "track_bg",
    "text_color", "text_muted", "accent_color", "accent_hover", "active_text_color",
    "seg_normal_color", "seg_fast_color", "seg_slow_color", "seg_excluded_color",
    "seg_active_border", "playhead_color", "keyframe_color",
    "btn_bg", "btn_hover", "btn_active", "btn_danger", "danger_hover", "btn_success",
}

local DEFAULT_THEME_VALS = {}
for _, k in ipairs(THEME_COLOR_KEYS) do
    DEFAULT_THEME_VALS[k] = opts[k]
end

options.read_options(opts, "trimmer")

local THEME_ORDER = { "amber", "cyan", "emerald", "violet", "crimson", "light" }

local THEMES = {
    amber = {
        label = "Studio Amber", short = "Amb",
        panel_bg = "18130E", panel_alpha = "18", panel_border = "3A3128", track_bg = "221B15",
        text_color = "F5F3F0", text_muted = "A89E94",
        accent_color = "3C9AE5", accent_hover = "54AEF2", active_text_color = "120E0B",
        seg_normal_color = "7A5B3E", seg_fast_color = "2B7BE0", seg_slow_color = "9E8D2A", seg_excluded_color = "2A2522",
        seg_active_border = "FFFFFF", playhead_color = "4444EF", keyframe_color = "4EC6F0",
        btn_bg = "2B241D", btn_hover = "3D342B", btn_active = "3C9AE5",
        btn_danger = "4842D6", danger_hover = "5A54E6", btn_success = "4AA316",
    },
    cyan = {
        label = "Arctic Cyan", short = "Cyn",
        panel_bg = "18110B", panel_alpha = "16", panel_border = "3D2D1E", track_bg = "271B11",
        text_color = "F9F5F1", text_muted = "B8A38B",
        accent_color = "F8BD38", accent_hover = "FCD067", active_text_color = "181008",
        seg_normal_color = "7A5B2B", seg_fast_color = "0B9EF5", seg_slow_color = "A6B814", seg_excluded_color = "30251C",
        seg_active_border = "FFFFFF", playhead_color = "4444EF", keyframe_color = "47E0FD",
        btn_bg = "302216", btn_hover = "493422", btn_active = "F8BD38",
        btn_danger = "4842D6", danger_hover = "5A54E6", btn_success = "4AA316",
    },
    emerald = {
        label = "Emerald Cut", short = "Emr",
        panel_bg = "10140B", panel_alpha = "16", panel_border = "2B351F", track_bg = "191F11",
        text_color = "F5FDEC", text_muted = "98A886",
        accent_color = "5EC522", accent_hover = "80DE4A", active_text_color = "0B1405",
        seg_normal_color = "4E5F2D", seg_fast_color = "08B3EA", seg_slow_color = "E9A50E", seg_excluded_color = "21261B",
        seg_active_border = "FFFFFF", playhead_color = "4444EF", keyframe_color = "15CCFA",
        btn_bg = "1F2616", btn_hover = "303A23", btn_active = "5EC522",
        btn_danger = "4842D6", danger_hover = "5A54E6", btn_success = "4AA316",
    },
    violet = {
        label = "Ultraviolet", short = "Vio",
        panel_bg = "1A0E11", panel_alpha = "16", panel_border = "42252E", track_bg = "261419",
        text_color = "FFF3F5", text_muted = "BA99A3",
        accent_color = "F755A8", accent_hover = "FC84C0", active_text_color = "18090E",
        seg_normal_color = "783B4C", seg_fast_color = "9948EC", seg_slow_color = "BFD42D", seg_excluded_color = "301D22",
        seg_active_border = "FFFFFF", playhead_color = "8571FB", keyframe_color = "47E0FD",
        btn_bg = "331B21", btn_hover = "4B2831", btn_active = "F755A8",
        btn_danger = "4842D6", danger_hover = "5A54E6", btn_success = "4AA316",
    },
    crimson = {
        label = "Cinema Rose", short = "Crm",
        panel_bg = "100D14", panel_alpha = "16", panel_border = "2B2238", track_bg = "17131D",
        text_color = "F2F1FF", text_muted = "A096B2",
        accent_color = "5E3FF4", accent_hover = "8571FB", active_text_color = "FFFFFF",
        seg_normal_color = "63554B", seg_fast_color = "0B9EF5", seg_slow_color = "F8BD38", seg_excluded_color = "1F1B26",
        seg_active_border = "FFFFFF", playhead_color = "15CCFA", keyframe_color = "F8BD38",
        btn_bg = "1D1724", btn_hover = "2B2236", btn_active = "5E3FF4",
        btn_danger = "1C1CB9", danger_hover = "2626DC", btn_success = "4AA316",
    },
    light = {
        label = "Daylight Paper", short = "Lgt",
        panel_bg = "F9F5F1", panel_alpha = "0E", panel_border = "E1D5CB", track_bg = "F0E8E2",
        text_color = "2A170F", text_muted = "695547",
        accent_color = "EB6325", accent_hover = "F6823B", active_text_color = "FFFFFF",
        seg_normal_color = "FDC593", seg_fast_color = "3C92FB", seg_slow_color = "D4EA5E", seg_excluded_color = "E1D5CB",
        seg_active_border = "2A170F", playhead_color = "2626DC", keyframe_color = "0677D9",
        btn_bg = "FFFFFF", btn_hover = "F0E8E2", btn_active = "EB6325",
        btn_danger = "2626DC", danger_hover = "4444EF", btn_success = "4AA316",
    },
}

local function apply_theme_preset(name, preserve_user_overrides)
    local key = string.lower(tostring(name or "amber"))
    local preset = THEMES[key]
    if not preset then return false end
    opts.theme = key
    for _, field in ipairs(THEME_COLOR_KEYS) do
        if not preserve_user_overrides or opts[field] == DEFAULT_THEME_VALS[field] then
            opts[field] = preset[field]
        end
    end
    return true
end

apply_theme_preset(opts.theme, true)

--------------------------------------------------------------------------------
-- 2. Constants & Responsive Layout Geometry (Normalized 1280x720 Reference)
--------------------------------------------------------------------------------
local REF_W = 1280
local REF_H = 720

local TIER_ORDER = { "full", "compact", "mini" }

local TIER_SPECS = {
    full = {
        H_header       = 40,
        H_ruler        = 22,
        H_tl           = 56,
        btn_h          = 26,
        btn_rows       = 2,
        gap            = 4,
        gap_tl_actions = 6,
        cols           = 13,
        font_sz        = 17,
        pad_x          = 16,
        pad_top        = 2,
        pad_bottom     = 10,
        right_col_w    = 368,
        ticks          = 12,
    },
    compact = {
        H_header       = 34,
        H_ruler        = 18,
        H_tl           = 44,
        btn_h          = 22,
        btn_rows       = 2,
        gap            = 4,
        gap_tl_actions = 4,
        cols           = 13,
        font_sz        = 15,
        pad_x          = 12,
        pad_top        = 2,
        pad_bottom     = 7,
        right_col_w    = 270,
        ticks          = 10,
    },
    mini = {
        H_header       = 28,
        H_ruler        = 14,
        H_tl           = 36,
        btn_h          = 18,
        btn_rows       = 2,
        gap            = 3,
        gap_tl_actions = 2,
        cols           = 13,
        font_sz        = 13,
        pad_x          = 8,
        pad_top        = 2,
        pad_bottom     = 6,
        right_col_w    = 190,
        ticks          = 8,
    },
}

local LAYOUT = {
    tier         = "full",
    tight_h      = false,
    panel_x      = 16,
    panel_y      = 508,
    panel_w      = 1248,
    panel_h      = 200,

    track_x      = 32,
    track_w      = 1216,
    row_info_y   = 510,
    info_h       = 40,
    ruler_y      = 550,
    ruler_h      = 22,
    timeline_y   = 572,
    timeline_h   = 56,

    ctrl_y       = 634,
    h_actions    = 64,
    btn_h        = 26,
    btn_w        = 91,
    cols         = 13,
    row_gap      = 4,
    btn_gap      = 4,
    btn_rows     = 2,
    font_sz      = 17,
    right_col_w  = 368,
    ticks        = 12,
    status_y     = 0,
    status_h     = 26,
    has_status   = false,

    handle_hit_w = 9,
}

--------------------------------------------------------------------------------
-- 3. Runtime State
--------------------------------------------------------------------------------
local main_overlay   = mp.create_osd_overlay("ass-events")
main_overlay.res_x   = REF_W
main_overlay.res_y   = REF_H

local status_overlay = mp.create_osd_overlay("ass-events")
status_overlay.res_x = REF_W
status_overlay.res_y = REF_H

local state = {
    active             = false,
    duration           = 0,
    time_pos              = 0,
    manual_seek_lock_until = 0,
    paused                = false,
    filepath           = nil,

    -- Dynamic aspect-correct virtual OSD dimensions + high-res ASS raster target
    canvas_w           = REF_W,
    canvas_h           = REF_H,
    osd_w              = REF_W,
    osd_h              = REF_H,
    ui_scale           = 1.0,
    render_scale       = 2.0,
    ass_res_x          = REF_W * 2,
    ass_res_y          = REF_H * 2,

    -- Multi-source & multi-section data
    sources            = {},        -- { id, path, filename, duration, width, height, fps, has_video, has_audio, video_ff_index, video_rel_index, audio_tracks, keyframes, kf_probing, kf_cmd, meta_cmd }
    current_src_idx    = 1,
    internal_switch    = false,
    pending_switch_pos = nil,
    pending_switch_paused = nil,

    sections           = {},
    next_section_id    = 1,
    active_section     = 1,

    -- Keyframes (populated asynchronously via ffprobe)
    keyframes          = {},
    kf_probing         = false,
    kf_cmd             = nil,
    snap_keyframes     = opts.snap_to_keyframes,

    -- Preview & OSD dock behavior
    skip_excluded           = opts.skip_excluded_in_preview,
    avoid_overlap           = opts.avoid_video_overlap,
    ripple_mode             = opts.ripple_mode,
    osd_position            = (string.lower(tostring(opts.osd_position or "bottom")) == "top") and "top" or "bottom",
    osd_offset_x            = 0,
    osd_offset_y            = 0,
    pre_video_margin_bottom = nil,
    pre_video_margin_top    = nil,
    loop_active             = false,
    pre_editor_speed        = 1.0,
    pre_window_dragging     = true,
    last_skip_time          = 0,

    -- Zoom & Undo History
    tl_zoom            = 1.0,
    tl_view_start      = 0,
    undo_stack         = {},
    redo_stack         = {},

    -- Video, Audio, Subtitles & Export
    has_video          = true,
    video_ff_index     = nil,
    video_rel_index    = 0,
    audio_tracks       = {},
    selected_aid       = nil,
    subtitle_tracks    = {},
    selected_sid       = nil,
    mute_audio         = false,

    export_running     = false,
    export_cmd         = nil,
    export_start_wall  = 0,
    export_mode        = "",
    export_out_path    = "",
    last_export_path   = nil,
    export_status      = nil,       -- "running" | "success" | "error" | nil
    export_message     = "",
    export_clear_timer = nil,
    initialized_path   = nil,
    picker_cmd         = nil,

    -- Pointer / Interaction
    mouse_x            = -1,
    mouse_y            = -1,
    dragging           = nil,       -- nil | { kind = "scrub"|"start"|"end"|"drag_pending"|"reorder", ... }
    drag_poll_timer    = nil,
    last_drag_mx       = -1,
    last_seek_wall     = 0,
    pending_seek_t     = nil,
    seek_flush_timer   = nil,
    hitboxes           = {},
    layout_boxes       = {},
    speed_input_active = false,
    speed_input_buf    = "",

    -- In-OSD Help Page
    help_open          = false,
    help_tab           = 1,         -- 1 = Shortcuts, 2 = Guide & Status (used in compact/mini modal)
    help_bounds        = nil,

    -- In-OSD Video File Picker Fallback (used when no OS dialog exists, e.g. minimal Linux/Flatpak/Wayland)
    osd_picker_open    = false,
    osd_picker_dir     = "",
    osd_picker_entries = {},
    osd_picker_cursor  = 1,
    osd_picker_scroll  = 1,
    osd_picker_bounds  = nil,
}

local forced_bindings = {}
local speed_bindings = {}
local render_scheduled = false

--------------------------------------------------------------------------------
-- 3B. Portable Binary & Double-Click Path Resolution
--------------------------------------------------------------------------------
local IS_WINDOWS = (package.config:sub(1, 1) == "\\") or (mp.get_property_native("platform") == "windows")
local EXE_EXT = IS_WINDOWS and ".exe" or ""

local function strip_trailing_sep(p)
    if not p then return "" end
    -- Preserve root paths like "/" or "C:\"
    if p == "/" or p:match("^%a:[/\\]$") then return p end
    return (p:gsub("[/\\]+$", ""))
end

local function parent_dir(p)
    local clean = strip_trailing_sep(p)
    if clean == "" then return nil end
    local dir, _ = utils.split_path(clean)
    dir = strip_trailing_sep(dir)
    if dir == "" or dir == clean then return nil end
    return dir
end

local function file_exists(p)
    if not p or p == "" then return false end
    local info = utils.file_info(p)
    return info ~= nil and not info.is_dir
end

local function expand_mpv_path(p)
    if not p or p == "" then return nil end
    local expanded = mp.command_native({ "expand-path", p })
    if not expanded or expanded == "" or expanded:sub(1, 2) == "~~" then
        return nil
    end
    return strip_trailing_sep(expanded)
end

local function collect_portable_search_dirs()
    local dirs = {}
    local seen = {}
    local function add_dir(d)
        if not d or d == "" then return end
        local norm = strip_trailing_sep(d)
        local key = IS_WINDOWS and norm:lower() or norm
        if norm ~= "" and not seen[key] then
            seen[key] = true
            table.insert(dirs, norm)
        end
    end

    -- 1. Exact directory containing mpv executable (mpv.exe)
    local exe_dir = expand_mpv_path("~~exe_dir/")
    add_dir(exe_dir)

    -- 2. Portable root derived from portable_config (~~/) parent directory
    local cfg_dir = expand_mpv_path("~~/")
    local cfg_parent = parent_dir(cfg_dir)
    add_dir(cfg_parent)
    add_dir(cfg_dir)

    -- 3. Parent directories of trimmer.lua (handles portable_config/scripts/trimmer.lua)
    local script_dir = mp.get_script_directory()
    if script_dir and script_dir ~= "" then
        local cur = strip_trailing_sep(script_dir)
        for _ = 1, 4 do
            add_dir(cur)
            local p = parent_dir(cur)
            if not p then break end
            cur = p
        end
    end

    -- 4. Common nested binary folders inside portable root / exe_dir
    local roots = { exe_dir, cfg_parent }
    for _, root in ipairs(roots) do
        if root then
            add_dir(utils.join_path(root, "bin"))
            add_dir(utils.join_path(root, "ffmpeg"))
            add_dir(utils.join_path(root, utils.join_path("ffmpeg", "bin")))
        end
    end

    return dirs
end

local function resolve_portable_binary(configured, default_name)
    local cfg = configured or default_name

    -- If user supplied an explicit path (including ~~exe_dir/...), honor it
    if cfg:find("[/\\]") or cfg:sub(1, 2) == "~~" then
        local exp = cfg:sub(1, 2) == "~~" and expand_mpv_path(cfg) or cfg
        if exp and file_exists(exp) then
            return exp, true
        end
        if exp and IS_WINDOWS and not exp:lower():match("%.exe$") and file_exists(exp .. ".exe") then
            return exp .. ".exe", true
        end
        return exp or cfg, false
    end

    if opts.auto_resolve_portable_bins then
        local names = {}
        if IS_WINDOWS then
            local base = cfg:gsub("%.[eE][xX][eE]$", "")
            table.insert(names, base .. ".exe")
            table.insert(names, base)
        else
            table.insert(names, cfg)
        end

        for _, dir in ipairs(collect_portable_search_dirs()) do
            for _, bin_name in ipairs(names) do
                local candidate = utils.join_path(dir, bin_name)
                if file_exists(candidate) then
                    return candidate, true
                end
            end
        end
    end

    -- Fallback to system PATH
    return (IS_WINDOWS and not cfg:lower():match("%.exe$") and (cfg .. EXE_EXT)) or cfg, false
end

local resolved_bins = {
    ffmpeg         = opts.ffmpeg_path,
    ffprobe        = opts.ffprobe_path,
    ffplay         = opts.ffplay_path,
    ffmpeg_local   = false,
    ffprobe_local  = false,
    ffplay_local   = false,
    portable_count = 0,
}

local function init_portable_binaries()
    local f_path, f_local = resolve_portable_binary(opts.ffmpeg_path, "ffmpeg")
    local p_path, p_local = resolve_portable_binary(opts.ffprobe_path, "ffprobe")
    local y_path, y_local = resolve_portable_binary(opts.ffplay_path, "ffplay")

    resolved_bins.ffmpeg         = f_path
    resolved_bins.ffprobe        = p_path
    resolved_bins.ffplay         = y_path
    resolved_bins.ffmpeg_local   = f_local
    resolved_bins.ffprobe_local  = p_local
    resolved_bins.ffplay_local   = y_local
    resolved_bins.portable_count = (f_local and 1 or 0) + (p_local and 1 or 0) + (y_local and 1 or 0)

    msg.info(string.format("trimmer.lua binaries: ffmpeg=%s (%s), ffprobe=%s (%s), ffplay=%s (%s)",
        f_path, f_local and "portable" or "PATH",
        p_path, p_local and "portable" or "PATH",
        y_path, y_local and "portable" or "PATH"
    ))
end

init_portable_binaries()

local function is_uri(p)
    return p ~= nil and p:match("^%a%a+://") ~= nil
end

local function is_absolute_path(p)
    if not p or p == "" then return false end
    return p:match("^/") ~= nil
        or p:match("^%a:[/\\]") ~= nil
        or p:match("^\\\\") ~= nil
end

local function resolve_media_path()
    local raw = mp.get_property("path")
    if not raw or raw == "" then return nil end
    if is_uri(raw) then return raw end
    if not is_absolute_path(raw) then
        local wd = mp.get_property("working-directory")
        if wd and wd ~= "" then
            raw = utils.join_path(wd, raw)
        end
    end
    return raw
end

--------------------------------------------------------------------------------
-- 4. Utility & Formatting Helpers
--------------------------------------------------------------------------------
local function clamp(val, lo, hi)
    if val < lo then return lo end
    if val > hi then return hi end
    return val
end

local function ass_escape(s)
    if not s then return "" end
    return tostring(s)
        :gsub("\\", "\\\\")
        :gsub("{", "\\{")
        :gsub("}", "\\}")
end

local function format_time(sec, show_ms)
    if not sec or sec < 0 then sec = 0 end
    local hrs  = math.floor(sec / 3600)
    local mins = math.floor((sec % 3600) / 60)
    local secs = math.floor(sec % 60)
    local ms   = math.floor((sec - math.floor(sec)) * 1000 + 0.5)
    if ms >= 1000 then
        ms = 0
        secs = secs + 1
    end
    if hrs > 0 then
        if show_ms then
            return string.format("%02d:%02d:%02d.%03d", hrs, mins, secs, ms)
        end
        return string.format("%02d:%02d:%02d", hrs, mins, secs)
    else
        if show_ms then
            return string.format("%02d:%02d.%03d", mins, secs, ms)
        end
        return string.format("%02d:%02d.%02d", mins, secs, math.floor(ms / 10))
    end
end

local function format_time_short(sec)
    if not sec or sec < 0 then sec = 0 end
    local hrs  = math.floor(sec / 3600)
    local mins = math.floor((sec % 3600) / 60)
    local secs = math.floor(sec % 60)
    if hrs > 0 then
        return string.format("%d:%02d:%02d", hrs, mins, secs)
    end
    return string.format("%02d:%02d", mins, secs)
end

local function format_speed(spd)
    if math.abs(spd - math.floor(spd * 10 + 0.5) / 10) < 0.005 then
        return string.format("%.1fx", spd)
    end
    return string.format("%.2fx", spd)
end

local function utf8_next_idx(s, idx)
    local b = string.byte(s, idx)
    if not b then return idx end
    if b < 128 then return idx + 1 end
    if b < 224 then return idx + 2 end
    if b < 240 then return idx + 3 end
    return idx + 4
end

local function utf8_chars(s)
    local chars = {}
    local i = 1
    local len = #s
    while i <= len do
        local nxt = utf8_next_idx(s, i)
        table.insert(chars, string.sub(s, i, math.min(len, nxt - 1)))
        i = nxt
    end
    return chars
end

local function measure_mono_px(str, font_size)
    if not str or str == "" then return 0 end
    local chars = utf8_chars(str)
    return #chars * (font_size * 0.60)
end

local function truncate_ellipsis_px(str, max_px, font_size)
    if not str or str == "" then return "" end
    local chars = utf8_chars(str)
    local char_px = math.max(1, font_size * 0.60)
    if (#chars * char_px) <= max_px then
        return str
    end
    local keep = math.max(1, math.floor(max_px / char_px) - 1)
    if keep >= #chars then return str end
    return table.concat(chars, "", 1, keep) .. "…"
end

local function truncate_text(str, max_len)
    if not str then return "" end
    if max_len < 5 then max_len = 5 end
    local chars = utf8_chars(str)
    if #chars <= max_len then return str end
    return "…" .. table.concat(chars, "", #chars - max_len + 2, #chars)
end

local function compute_canvas()
    local ow, oh = mp.get_osd_size()
    if not ow or not oh or ow <= 0 or oh <= 0 then
        ow = mp.get_property_number("osd-width", REF_W) or REF_W
        oh = mp.get_property_number("osd-height", REF_H) or REF_H
    end
    if ow <= 0 then ow = REF_W end
    if oh <= 0 then oh = REF_H end

    local user_scale = clamp(tonumber(opts.ui_scale) or 1.0, 0.5, 2.5)
    local scale = user_scale
    if ow > REF_W and oh > REF_H then
        scale = math.min(ow / REF_W, oh / REF_H) * user_scale
    end
    scale = clamp(scale, 0.5, 3.0)

    local cw = math.max(320, math.floor(ow / scale + 0.5))
    local ch = math.max(160, math.floor(oh / scale + 0.5))

    -- Supersample ASS canvas to >= 2x physical pixels (min 2560px wide, capped at 5120px)
    -- so libass rasterizes hairline borders, Bezier circles, clips, and text razor-sharp.
    local target_res_w = math.min(5120, math.max(2560, math.floor(ow * 2 + 0.5)))
    local rs = clamp(target_res_w / cw, 1.5, 4.0)
    local ass_res_x = math.floor(cw * rs + 0.5)
    local ass_res_y = math.floor(ch * rs + 0.5)
    return cw, ch, ow, oh, scale, rs, ass_res_x, ass_res_y
end

local function compute_tier_panel_h(spec, include_status)
    local rows = spec.btn_rows or 4
    local h_actions = rows * spec.btn_h + (rows + 1) * spec.gap
    local base_h = spec.H_header + spec.H_ruler + spec.H_tl + (spec.gap_tl_actions or 0) + h_actions + spec.pad_top + spec.pad_bottom
    if include_status then
        return base_h + spec.btn_h + spec.gap, h_actions
    end
    return base_h, h_actions
end

local function compute_layout(opt_w, opt_h)
    local cw, ch, ow, oh, scale, rs, ass_res_x, ass_res_y
    if opt_w and opt_h then
        cw, ch, ow, oh, scale = opt_w, opt_h, opt_w, opt_h, 1.0
        local target_res_w = math.min(5120, math.max(2560, math.floor(ow * 2 + 0.5)))
        rs = clamp(target_res_w / cw, 1.5, 4.0)
        ass_res_x = math.floor(cw * rs + 0.5)
        ass_res_y = math.floor(ch * rs + 0.5)
    else
        cw, ch, ow, oh, scale, rs, ass_res_x, ass_res_y = compute_canvas()
    end

    state.canvas_w     = cw
    state.canvas_h     = ch
    state.osd_w        = ow
    state.osd_h        = oh
    state.ui_scale     = scale
    state.render_scale = rs
    state.ass_res_x    = ass_res_x
    state.ass_res_y    = ass_res_y

    local has_status = (state.export_status ~= nil)
    local tier_idx = 1
    if cw < 760 then
        tier_idx = 3
    elseif cw < 1120 then
        tier_idx = 2
    end

    local tier = TIER_ORDER[tier_idx]
    local spec = TIER_SPECS[tier]
    local panel_h, h_actions = compute_tier_panel_h(spec, has_status)

    -- Step tier down if window height cannot accommodate panel + 24px vertical breathing room
    while tier_idx < #TIER_ORDER and (ch - panel_h - 24) < 0 do
        tier_idx = tier_idx + 1
        tier = TIER_ORDER[tier_idx]
        spec = TIER_SPECS[tier]
        panel_h, h_actions = compute_tier_panel_h(spec, has_status)
    end

    local margin_x = tier == "mini" and 8 or (tier == "compact" and 12 or 16)
    local margin_y = tier == "mini" and 8 or 12
    local panel_w = math.min(cw - margin_x * 2, 1248)
    if panel_w < 280 then panel_w = math.max(240, cw - 8) end
    local base_x = math.floor((cw - panel_w) / 2)
    local base_y = (state.osd_position == "top")
        and margin_y
        or math.max(margin_y, ch - panel_h - margin_y)
    local panel_x = clamp(math.floor(base_x + (state.osd_offset_x or 0) + 0.5), 4, math.max(4, cw - panel_w - 4))
    local panel_y = clamp(math.floor(base_y + (state.osd_offset_y or 0) + 0.5), 4, math.max(4, ch - panel_h - 4))

    local pad_x   = spec.pad_x
    local track_x = panel_x + pad_x
    local track_w = math.max(120, panel_w - pad_x * 2)

    local header_y   = panel_y + spec.pad_top
    local ruler_y    = header_y + spec.H_header
    local timeline_y = ruler_y + spec.H_ruler
    local actions_y  = timeline_y + spec.H_tl + (spec.gap_tl_actions or 0)
    local status_y   = actions_y + h_actions

    local cols  = spec.cols
    local gap   = spec.gap
    local btn_w = math.max(14, math.floor((panel_w - (cols + 1) * gap) / cols))
    local right_col_w = math.min(spec.right_col_w, math.floor(track_w * 0.48))

    LAYOUT = {
        tier         = tier,
        tight_h      = (ch - panel_h - 24) < 0,
        panel_x      = panel_x,
        panel_y      = panel_y,
        panel_w      = panel_w,
        panel_h      = panel_h,

        track_x      = track_x,
        track_w      = track_w,
        row_info_y   = header_y,
        info_h       = spec.H_header,
        ruler_y      = ruler_y,
        ruler_h      = spec.H_ruler,
        timeline_y   = timeline_y,
        timeline_h   = spec.H_tl,

        ctrl_y       = actions_y,
        h_actions    = h_actions,
        btn_h        = spec.btn_h,
        btn_w        = btn_w,
        cols         = cols,
        row_gap      = gap,
        btn_gap      = gap,
        btn_rows     = spec.btn_rows or 4,
        font_sz      = spec.font_sz,
        right_col_w  = right_col_w,
        ticks        = spec.ticks,
        has_status   = has_status,
        status_y     = status_y,
        status_h     = spec.btn_h,

        handle_hit_w = tier == "mini" and 8 or 9,
    }
    return LAYOUT
end

local function sync_video_margin(force_restore)
    if force_restore or not state.active or not state.avoid_overlap then
        if state.pre_video_margin_bottom ~= nil then
            local restore_b = state.pre_video_margin_bottom
            state.pre_video_margin_bottom = nil
            pcall(mp.set_property_number, "video-margin-ratio-bottom", restore_b)
        end
        if state.pre_video_margin_top ~= nil then
            local restore_t = state.pre_video_margin_top
            state.pre_video_margin_top = nil
            pcall(mp.set_property_number, "video-margin-ratio-top", restore_t)
        end
        return
    end
    if state.pre_video_margin_bottom == nil then
        local ok_b, cur_b = pcall(mp.get_property_number, "video-margin-ratio-bottom", 0)
        state.pre_video_margin_bottom = (ok_b and type(cur_b) == "number") and cur_b or 0
    end
    if state.pre_video_margin_top == nil then
        local ok_t, cur_t = pcall(mp.get_property_number, "video-margin-ratio-top", 0)
        state.pre_video_margin_top = (ok_t and type(cur_t) == "number") and cur_t or 0
    end

    local ch = math.max(1, state.canvas_h)
    local panel_mid = (LAYOUT.panel_y or 0) + (LAYOUT.panel_h or 0) / 2
    local docked_top = panel_mid < (ch / 2)

    local target_top = state.pre_video_margin_top or 0
    local target_bot = state.pre_video_margin_bottom or 0
    if docked_top then
        target_top = clamp(((LAYOUT.panel_y or 0) + (LAYOUT.panel_h or 0) + 4) / ch, 0, 0.65)
        target_top = math.floor(target_top * 1000 + 0.5) / 1000
    else
        local dock_top = math.max(0, (LAYOUT.panel_y or ch) - 4)
        target_bot = clamp((ch - dock_top) / ch, 0, 0.65)
        target_bot = math.floor(target_bot * 1000 + 0.5) / 1000
    end

    local ok1, cur_t = pcall(mp.get_property_number, "video-margin-ratio-top", 0)
    if math.abs(((ok1 and type(cur_t) == "number") and cur_t or 0) - target_top) > 0.002 then
        pcall(mp.set_property_number, "video-margin-ratio-top", target_top)
    end
    local ok2, cur_b = pcall(mp.get_property_number, "video-margin-ratio-bottom", 0)
    if math.abs(((ok2 and type(cur_b) == "number") and cur_b or 0) - target_bot) > 0.002 then
        pcall(mp.set_property_number, "video-margin-ratio-bottom", target_bot)
    end
end

local function get_timeline_duration()
    if #state.sections == 0 then
        return math.max(0, state.duration or 0)
    end
    local total = 0
    for _, sec in ipairs(state.sections) do
        total = total + math.max(opts.min_section_duration, sec.end_time - sec.start_time)
    end
    return total
end

local function get_view_window(total_dur)
    local dur = total_dur or get_timeline_duration()
    if dur <= 0 then return 0, 0, 0 end
    local z = clamp(state.tl_zoom or 1.0, 1.0, 64.0)
    local vis = dur / z
    local max_start = math.max(0, dur - vis)
    local vs = clamp(state.tl_view_start or 0, 0, max_start)
    state.tl_view_start = vs
    return vs, vs + vis, vis
end

local function ensure_playhead_in_view(tl_pos, total_dur)
    local dur = total_dur or get_timeline_duration()
    if dur <= 0 or (state.tl_zoom or 1.0) <= 1.01 then return end
    local vs, ve, vis = get_view_window(dur)
    local pad = vis * 0.06
    if tl_pos < vs then
        state.tl_view_start = clamp(tl_pos - pad, 0, math.max(0, dur - vis))
    elseif tl_pos > ve then
        state.tl_view_start = clamp(tl_pos - vis + pad, 0, math.max(0, dur - vis))
    end
end

local function time_to_x(t, total_dur, allow_unclamped)
    local dur = total_dur or get_timeline_duration()
    if dur <= 0 then return LAYOUT.track_x end
    local vs, _, vis = get_view_window(dur)
    if vis <= 0 then return LAYOUT.track_x end
    local ratio = (t - vs) / vis
    if not allow_unclamped then
        ratio = clamp(ratio, 0, 1)
    end
    return LAYOUT.track_x + ratio * LAYOUT.track_w
end

local function x_to_time(x, total_dur)
    local dur = total_dur or get_timeline_duration()
    if dur <= 0 then return 0 end
    local vs, _, vis = get_view_window(dur)
    local ratio = clamp((x - LAYOUT.track_x) / LAYOUT.track_w, 0, 1)
    return vs + ratio * vis
end

local function get_mouse_osd()
    local mx, my = mp.get_mouse_pos()
    local ww, wh = mp.get_osd_size()
    if not ww or not wh or ww <= 0 or wh <= 0 then
        ww = mp.get_property_number("osd-width", state.osd_w) or state.osd_w
        wh = mp.get_property_number("osd-height", state.osd_h) or state.osd_h
    end
    if not mx or not my or ww <= 0 or wh <= 0 then
        return -1, -1
    end
    return (mx / ww) * state.canvas_w, (my / wh) * state.canvas_h
end

local function find_nearest_keyframe(t, kf_list)
    local kfs = kf_list or state.keyframes
    if not state.snap_keyframes or not kfs or #kfs == 0 then
        return t, false
    end
    -- Binary search for nearest keyframe
    local lo, hi = 1, #kfs
    while lo < hi do
        local mid = math.floor((lo + hi) / 2)
        if kfs[mid] < t then
            lo = mid + 1
        else
            hi = mid
        end
    end
    local best_kf = kfs[lo]
    local best_diff = math.abs(best_kf - t)
    if lo > 1 then
        local prev_kf = kfs[lo - 1]
        local prev_diff = math.abs(prev_kf - t)
        if prev_diff < best_diff then
            best_kf = prev_kf
            best_diff = prev_diff
        end
    end
    if best_diff <= opts.snap_threshold_sec then
        return best_kf, true
    end
    return t, false
end

local function is_near_keyframe(t, kf_list, tol)
    local kfs = kf_list or state.keyframes
    if not kfs or #kfs == 0 then return false, nil end
    local lo, hi = 1, #kfs
    while lo < hi do
        local mid = math.floor((lo + hi) / 2)
        if kfs[mid] < t then
            lo = mid + 1
        else
            hi = mid
        end
    end
    local best_kf = kfs[lo]
    local best_diff = math.abs(best_kf - t)
    if lo > 1 then
        local prev_diff = math.abs(kfs[lo - 1] - t)
        if prev_diff < best_diff then
            best_kf = kfs[lo - 1]
            best_diff = prev_diff
        end
    end
    local limit = tol or 0.005
    if best_diff <= limit then
        return true, best_kf
    end
    return false, nil
end

local function point_in_rect(px, py, x, y, w, h)
    return px >= x and px <= (x + w) and py >= y and py <= (y + h)
end

local function split_path(filepath)
    local dir, filename = utils.split_path(filepath)
    local base, ext = filename:match("^(.*)%.([^%.]+)$")
    if not base then
        base = filename
        ext = "mp4"
    end
    return dir, base, ext
end

local UNMUXABLE_INPUT_EXTS = {
    rm = true, rmvb = true, rv = true,
    bik = true, bk2 = true, smk = true, roq = true, nsv = true, nuv = true,
    flc = true, fli = true, amv = true, thp = true, str = true,
    wtv = true, ["dvr-ms"] = true, dvr = true, dat = true,
    ["264"] = true, h264 = true, ["265"] = true, hevc = true, ivf = true,
    m1v = true, m2v = true, mpv = true, y4m = true, yuv = true, rgb = true,
    dv = true, dif = true, mjpg = true, mjpeg = true, swf = true,
}

local MP4_FAMILY_EXTS = {
    mp4 = true, m4v = true, f4v = true, mov = true, ["3gp"] = true, ["3g2"] = true,
}

local CONTAINER_PROFILES = {
    mp4  = { allow_copy = true, movflags = "+faststart", even_dims = true },
    m4v  = { allow_copy = true, movflags = "+faststart", even_dims = true },
    f4v  = { allow_copy = true, movflags = "+faststart", even_dims = true },
    mov  = { allow_copy = true, movflags = "+faststart", even_dims = true },
    ["3gp"] = { allow_copy = true, movflags = "+faststart", even_dims = true, video_codec = "libx264", audio_codec = "aac", audio_rate = 44100, audio_channels = 2 },
    ["3g2"] = { allow_copy = true, movflags = "+faststart", even_dims = true, video_codec = "libx264", audio_codec = "aac", audio_rate = 44100, audio_channels = 2 },
    mkv  = { allow_copy = true, even_dims = true },
    mk3d = { allow_copy = true, even_dims = true },
    webm = { allow_copy = true, even_dims = true, video_codec = "libvpx-vp9", video_mode = "vp9", audio_codec = "libopus", audio_rate = 48000, audio_channels = 2 },
    ogv  = { allow_copy = true, even_dims = true, video_codec = "libtheora", video_mode = "qscale", video_q = "7", audio_codec = "libvorbis", audio_mode = "vorbis_q", audio_q = "5", audio_rate = 44100, audio_channels = 2 },
    ogg  = { allow_copy = true, even_dims = true, video_codec = "libtheora", video_mode = "qscale", video_q = "7", audio_codec = "libvorbis", audio_mode = "vorbis_q", audio_q = "5", audio_rate = 44100, audio_channels = 2 },
    avi  = { allow_copy = true, even_dims = true, video_codec = "libx264", audio_codec = "libmp3lame", audio_rate = 44100, audio_channels = 2 },
    divx = { allow_copy = true, even_dims = true, video_codec = "libx264", audio_codec = "libmp3lame", audio_rate = 44100, audio_channels = 2 },
    flv  = { allow_copy = true, even_dims = true, video_codec = "libx264_only", audio_codec = "aac", audio_rate = 44100, audio_channels = 2 },
    wmv  = { allow_copy = true, even_dims = true, video_codec = "wmv2", video_mode = "qscale", video_q = "4", audio_codec = "wmav2", audio_rate = 44100, audio_channels = 2 },
    asf  = { allow_copy = true, even_dims = true, video_codec = "wmv2", video_mode = "qscale", video_q = "4", audio_codec = "wmav2", audio_rate = 44100, audio_channels = 2 },
    mpg  = { allow_copy = true, even_dims = true, video_codec = "mpeg2video", video_mode = "qscale", video_q = "3", audio_codec = "mp2", audio_rate = 48000, audio_channels = 2 },
    mpeg = { allow_copy = true, even_dims = true, video_codec = "mpeg2video", video_mode = "qscale", video_q = "3", audio_codec = "mp2", audio_rate = 48000, audio_channels = 2 },
    mpe  = { allow_copy = true, even_dims = true, video_codec = "mpeg2video", video_mode = "qscale", video_q = "3", audio_codec = "mp2", audio_rate = 48000, audio_channels = 2 },
    vob  = { allow_copy = true, even_dims = true, video_codec = "mpeg2video", video_mode = "qscale", video_q = "3", audio_codec = "mp2", audio_rate = 48000, audio_channels = 2 },
    ts   = { allow_copy = true, even_dims = true, audio_codec = "aac", audio_rate = 48000 },
    m2ts = { allow_copy = true, even_dims = true, audio_codec = "aac", audio_rate = 48000 },
    mts  = { allow_copy = true, even_dims = true, audio_codec = "aac", audio_rate = 48000 },
    trp  = { allow_copy = true, even_dims = true, audio_codec = "aac", audio_rate = 48000 },
    tp   = { allow_copy = true, even_dims = true, audio_codec = "aac", audio_rate = 48000 },
    mxf  = { allow_copy = true, even_dims = true, video_codec = "mpeg2video", video_mode = "qscale", video_q = "2", audio_codec = "pcm_s16le", audio_mode = "pcm", audio_rate = 48000, audio_channels = 2 },
    nut  = { allow_copy = true, even_dims = true },
    gif  = { allow_copy = false, is_image = true, strip_audio = true, even_dims = false, video_codec = "gif", video_mode = "gif_palette" },
    webp = { allow_copy = false, is_image = true, strip_audio = true, even_dims = false, video_codec = "libwebp", video_mode = "webp" },
    apng = { allow_copy = false, is_image = true, strip_audio = true, even_dims = false, video_codec = "apng", video_mode = "apng" },
}

local function resolve_output_ext(src_ext)
    local raw_src = string.lower((src_ext or "mp4"):gsub("^%.", ""))
    local explicit = string.lower((opts.output_format or ""):gsub("^%.", ""):gsub("%s+", ""))
    if explicit ~= "" then
        return explicit, raw_src
    end
    local fallback = string.lower((opts.fallback_format or "mp4"):gsub("^%.", ""):gsub("%s+", ""))
    if fallback == "" then fallback = "mp4" end
    if UNMUXABLE_INPUT_EXTS[raw_src] or not CONTAINER_PROFILES[raw_src] then
        return fallback, raw_src
    end
    return raw_src, raw_src
end

local function build_unique_output_path()
    local primary = state.sources[1]
    local src = (primary and primary.path) or state.filepath or "video.mp4"
    local src_dir, base, src_ext = split_path(src)
    local out_dir = src_dir
    if opts.output_dir and opts.output_dir ~= "" then
        if opts.output_dir:sub(1, 2) == "~~" then
            out_dir = expand_mpv_path(opts.output_dir) or src_dir
        elseif not is_absolute_path(opts.output_dir) then
            local exe_dir = expand_mpv_path("~~exe_dir/")
            out_dir = exe_dir and utils.join_path(exe_dir, opts.output_dir) or opts.output_dir
        else
            out_dir = opts.output_dir
        end
    end
    local ext, clean_src_ext = resolve_output_ext(src_ext)
    local suffix = (#state.sources > 1) and (opts.output_suffix .. "_combined") or opts.output_suffix

    local candidate = utils.join_path(out_dir, base .. suffix .. "." .. ext)
    local counter = 1
    while utils.file_info(candidate) ~= nil do
        candidate = utils.join_path(out_dir, string.format("%s%s_%d.%s", base, suffix, counter, ext))
        counter = counter + 1
    end
    return candidate, clean_src_ext, ext
end

--------------------------------------------------------------------------------
-- 5. Multi-Source & Section Model + Arranged Timeline Mapping
--------------------------------------------------------------------------------
local function get_source(src_idx)
    local idx = src_idx or state.current_src_idx or 1
    return state.sources[idx] or state.sources[1]
end

local function get_section_source(sec)
    local s_idx = (sec and sec.src_idx) or 1
    return state.sources[s_idx] or {
        id              = s_idx,
        path            = state.filepath,
        filename        = "clip",
        duration        = state.duration,
        width           = mp.get_property_number("width", 1920) or 1920,
        height          = mp.get_property_number("height", 1080) or 1080,
        fps             = mp.get_property_number("container-fps", 30) or 30,
        has_video       = state.has_video,
        has_audio       = (#state.audio_tracks > 0),
        video_ff_index  = state.video_ff_index,
        video_rel_index = state.video_rel_index,
        audio_tracks    = state.audio_tracks,
        keyframes       = state.keyframes,
    }
end

local function make_section(start_t, end_t, speed, excluded, src_idx)
    local id = state.next_section_id
    state.next_section_id = state.next_section_id + 1
    return {
        id         = id,
        src_idx    = src_idx or state.current_src_idx or 1,
        start_time = start_t,
        end_time   = end_t,
        speed      = speed or 1.0,
        excluded   = excluded or false,
    }
end

local function get_active_section()
    if #state.sections == 0 then return nil end
    state.active_section = clamp(state.active_section, 1, #state.sections)
    return state.sections[state.active_section]
end

local function get_kept_sections()
    local kept = {}
    for _, sec in ipairs(state.sections) do
        if not sec.excluded and (sec.end_time - sec.start_time) >= opts.min_section_duration then
            table.insert(kept, sec)
        end
    end
    return kept
end

local function get_total_export_duration()
    local total = 0
    for _, sec in ipairs(get_kept_sections()) do
        total = total + (sec.end_time - sec.start_time) / sec.speed
    end
    return total
end

local function get_timeline_slots()
    local slots = {}
    local cur = 0
    for i, sec in ipairs(state.sections) do
        local raw_d = math.max(opts.min_section_duration, sec.end_time - sec.start_time)
        table.insert(slots, {
            sec_idx    = i,
            sec        = sec,
            slot_start = cur,
            slot_end   = cur + raw_d,
            raw_dur    = raw_d,
            adj_dur    = raw_d / sec.speed,
        })
        cur = cur + raw_d
    end
    return slots, cur
end

local function timeline_to_source(tl_t)
    local slots, total_dur = get_timeline_slots()
    if #slots == 0 then return nil end
    local clamped = clamp(tl_t, 0, total_dur)
    for _, sl in ipairs(slots) do
        if clamped <= sl.slot_end + 0.0005 or sl.sec_idx == #slots then
            local src_t = clamp(sl.sec.start_time + (clamped - sl.slot_start), sl.sec.start_time, sl.sec.end_time)
            return sl.sec_idx, sl.sec, src_t, sl
        end
    end
    return nil
end

local function source_to_timeline(src_t, pref_sec_idx)
    local slots, total_dur = get_timeline_slots()
    if #slots == 0 then return clamp(src_t or 0, 0, state.duration) end

    if pref_sec_idx and slots[pref_sec_idx] then
        local sl = slots[pref_sec_idx]
        if (sl.sec.src_idx or 1) == (state.current_src_idx or 1)
           and src_t >= sl.sec.start_time - 0.05
           and src_t <= sl.sec.end_time + 0.05 then
            return clamp(sl.slot_start + (src_t - sl.sec.start_time), sl.slot_start, sl.slot_end)
        end
    end

    for _, sl in ipairs(slots) do
        if (sl.sec.src_idx or 1) == (state.current_src_idx or 1)
           and src_t >= sl.sec.start_time - 0.001
           and src_t <= sl.sec.end_time + 0.001 then
            return clamp(sl.slot_start + (src_t - sl.sec.start_time), sl.slot_start, sl.slot_end)
        end
    end

    local active_sl = slots[clamp(state.active_section, 1, #slots)]
    if active_sl and (active_sl.sec.src_idx or 1) == (state.current_src_idx or 1) then
        return active_sl.slot_start
    end
    return clamp(src_t or 0, 0, total_dur)
end

local function find_section_at_time(t, target_src_idx)
    local s_idx = target_src_idx or state.current_src_idx or 1
    -- Prefer active section when timestamps match across identical/duplicate cuts
    local act = state.sections[state.active_section]
    if act and (act.src_idx or 1) == s_idx and t >= act.start_time - 0.001 and t <= act.end_time + 0.001 then
        return state.active_section, act
    end
    for i, sec in ipairs(state.sections) do
        if (sec.src_idx or 1) == s_idx and t >= sec.start_time - 0.001 and t <= sec.end_time + 0.001 then
            return i, sec
        end
    end
    return nil, nil
end

local function sync_ab_loop()
    if not state.active or not state.loop_active then
        mp.set_property("ab-loop-a", "no")
        mp.set_property("ab-loop-b", "no")
        return
    end
    local sec = get_active_section()
    if sec and (sec.src_idx or 1) == (state.current_src_idx or 1) then
        mp.set_property_number("ab-loop-a", sec.start_time)
        mp.set_property_number("ab-loop-b", sec.end_time)
    else
        mp.set_property("ab-loop-a", "no")
        mp.set_property("ab-loop-b", "no")
    end
end

local function refresh_audio_tracks()
    local tracks = mp.get_property_native("track-list") or {}
    local audio_list = {}
    local sub_list = {}
    local audio_rel_idx = 0
    local sub_rel_idx = 0
    local video_rel_idx = 0
    local found_video = false
    local v_ff_idx = nil
    local v_rel = 0
    local current_aid = mp.get_property_number("aid", nil)
    local current_sid = mp.get_property_number("sid", nil)

    for _, tr in ipairs(tracks) do
        if tr.type == "video" and not tr.albumart then
            if not found_video or tr.selected then
                found_video = true
                v_ff_idx = tr["ff-index"]
                v_rel = video_rel_idx
            end
            video_rel_idx = video_rel_idx + 1
        elseif tr.type == "audio" then
            table.insert(audio_list, {
                id       = tr.id,
                ff_a_idx = audio_rel_idx,
                ff_index = tr["ff-index"],
                lang     = tr.lang or "",
                title    = tr.title or "",
                selected = tr.selected or false,
            })
            if tr.selected then
                current_aid = tr.id
            end
            audio_rel_idx = audio_rel_idx + 1
        elseif tr.type == "sub" then
            table.insert(sub_list, {
                id       = tr.id,
                ff_s_idx = sub_rel_idx,
                ff_index = tr["ff-index"],
                lang     = tr.lang or "",
                title    = tr.title or "",
                codec    = tr.codec or "",
                selected = tr.selected or false,
            })
            if tr.selected then
                current_sid = tr.id
            end
            sub_rel_idx = sub_rel_idx + 1
        end
    end

    state.has_video       = (#tracks == 0) and true or found_video
    state.video_ff_index  = v_ff_idx
    state.video_rel_index = v_rel
    state.audio_tracks    = audio_list
    state.subtitle_tracks = sub_list
    if current_aid then
        state.selected_aid = current_aid
    elseif #audio_list > 0 then
        state.selected_aid = audio_list[1].id
    else
        state.selected_aid = nil
    end
    if current_sid then
        state.selected_sid = current_sid
    elseif #sub_list > 0 then
        state.selected_sid = sub_list[1].id
    else
        state.selected_sid = nil
    end

    local cur_src = state.sources[state.current_src_idx]
    if cur_src then
        cur_src.has_video       = state.has_video
        cur_src.has_audio       = (#audio_list > 0)
        cur_src.video_ff_index  = state.video_ff_index
        cur_src.video_rel_index = state.video_rel_index
        cur_src.audio_tracks    = audio_list
        cur_src.sub_tracks      = sub_list
        local pw = mp.get_property_number("width", nil)
        local ph = mp.get_property_number("height", nil)
        if pw and pw > 0 and ph and ph > 0 then
            cur_src.width = pw
            cur_src.height = ph
        end
        local fps = mp.get_property_number("container-fps", nil)
        if fps and fps > 0 then
            cur_src.fps = fps
        end
    end
end

local function get_selected_audio_track()
    for _, tr in ipairs(state.audio_tracks) do
        if tr.id == state.selected_aid then
            return tr
        end
    end
    return state.audio_tracks[1]
end

local function get_selected_sub_track(sub_list)
    local list = sub_list or state.subtitle_tracks
    if not list or #list == 0 then return nil end
    for _, tr in ipairs(list) do
        if tr.id == state.selected_sid then
            return tr
        end
    end
    return list[1]
end

local function reset_to_primary_source()
    state.sections = {}
    state.next_section_id = 1
    state.active_section = 1
    state.current_src_idx = 1

    if #state.sources > 1 then
        local first = state.sources[1]
        state.sources = { first }
    end

    local first = state.sources[1]
    local dur = (first and first.duration > 0) and first.duration or state.duration
    if dur > 0 then
        table.insert(state.sections, make_section(0, dur, 1.0, false, 1))
    end
    sync_ab_loop()
end

local function init_sections()
    reset_to_primary_source()
end

local function switch_mpv_to_source(target_src_idx, target_time, keep_paused)
    local src = state.sources[target_src_idx]
    if not src or not src.path then return false end
    if (state.current_src_idx or 1) == target_src_idx then
        mp.set_property_number("time-pos", clamp(target_time or 0, 0, math.max(0, (src.duration or state.duration) - 0.001)))
        return true
    end

    state.internal_switch      = true
    state.current_src_idx      = target_src_idx
    state.filepath             = src.path
    state.duration             = src.duration or 0
    state.keyframes            = src.keyframes or {}
    state.kf_probing           = src.kf_probing or false
    state.pending_switch_pos   = clamp(target_time or 0, 0, math.max(0, (src.duration or 0) - 0.001))
    state.pending_switch_paused = keep_paused

    mp.commandv("loadfile", src.path, "replace")
    return true
end

--------------------------------------------------------------------------------
-- 6. Section Actions (Split, Move/Arrange, Combine Videos, Exclude, Speed, Loop)
--------------------------------------------------------------------------------
local schedule_render -- forward declaration

local function sync_preview_speed(t)
    if not state.active or #state.sections == 0 then return end
    if state.internal_switch then return end
    local pos = t or state.time_pos
    local act_idx = clamp(state.active_section, 1, #state.sections)
    local sec = state.sections[act_idx]

    -- Follow arranged order during live playback
    if sec and (sec.src_idx or 1) == (state.current_src_idx or 1) then
        local sec_dur = math.max(opts.min_section_duration, sec.end_time - sec.start_time)
        local start_tol = math.min(0.03, math.max(0.0005, sec_dur * 0.25))
        local end_tol   = math.min(0.025, math.max(0.0005, sec_dur * 0.25))
        if pos >= sec.start_time - start_tol and pos <= sec.end_time - end_tol then
            if not sec.excluded then
                local cur_speed = mp.get_property_number("speed", 1.0)
                if math.abs(cur_speed - sec.speed) > 0.005 then
                    mp.set_property_number("speed", sec.speed)
                end
                return
            end
        elseif pos > sec.end_time - end_tol and not state.paused and not state.dragging then
            -- Advance sequentially to the next kept section in arranged order
            local now = mp.get_time()
            if (now - state.last_skip_time) < 0.12 then return end
            for ni = act_idx + 1, #state.sections do
                local cand = state.sections[ni]
                if not cand.excluded then
                    state.last_skip_time = now
                    state.active_section = ni
                    mp.set_property_number("speed", cand.speed)
                    if (cand.src_idx or 1) ~= (state.current_src_idx or 1) then
                        switch_mpv_to_source(cand.src_idx or 1, cand.start_time, false)
                    else
                        mp.set_property_number("time-pos", cand.start_time)
                    end
                    sync_ab_loop()
                    schedule_render()
                    return
                end
            end
            state.last_skip_time = now
            mp.set_property_bool("pause", true)
            return
        end
    end

    local found_idx, found_sec = find_section_at_time(pos, state.current_src_idx)
    if found_sec and not found_sec.excluded then
        state.active_section = found_idx
        local cur_speed = mp.get_property_number("speed", 1.0)
        if math.abs(cur_speed - found_sec.speed) > 0.005 then
            mp.set_property_number("speed", found_sec.speed)
        end
    elseif state.skip_excluded and not state.paused and not state.dragging then
        local now = mp.get_time()
        if (now - state.last_skip_time) < 0.15 then return end

        local next_kept = nil
        local next_idx = nil
        for ci = act_idx, #state.sections do
            local candidate = state.sections[ci]
            if not candidate.excluded then
                if (candidate.src_idx or 1) ~= (state.current_src_idx or 1) or candidate.start_time > pos + 0.002 then
                    next_kept = candidate
                    next_idx = ci
                    break
                end
            end
        end

        if next_kept then
            state.last_skip_time = now
            state.active_section = next_idx
            mp.set_property_number("speed", next_kept.speed)
            if (next_kept.src_idx or 1) ~= (state.current_src_idx or 1) then
                switch_mpv_to_source(next_kept.src_idx or 1, next_kept.start_time, false)
            else
                mp.set_property_number("time-pos", next_kept.start_time)
            end
            sync_ab_loop()
            schedule_render()
        else
            local kept = get_kept_sections()
            if #kept > 0 and (kept[#kept].src_idx or 1) == (state.current_src_idx or 1) then
                local last_kept = kept[#kept]
                local last_tol = math.min(0.02, math.max(0.0005, (last_kept.end_time - last_kept.start_time) * 0.25))
                if pos >= last_kept.end_time - last_tol then
                    state.last_skip_time = now
                    mp.set_property_bool("pause", true)
                end
            end
        end
    end
end

local MAX_UNDO_HISTORY = 50

local function clone_sections(list)
    local out = {}
    for _, s in ipairs(list or state.sections) do
        table.insert(out, {
            id         = s.id,
            src_idx    = s.src_idx,
            start_time = s.start_time,
            end_time   = s.end_time,
            speed      = s.speed,
            excluded   = s.excluded,
        })
    end
    return out
end

local function sections_signature(list)
    local parts = {}
    for _, s in ipairs(list or {}) do
        table.insert(parts, string.format("%d:%d:%.4f:%.4f:%.2f:%d",
            s.id or 0, s.src_idx or 1, s.start_time or 0, s.end_time or 0, s.speed or 1, s.excluded and 1 or 0
        ))
    end
    return table.concat(parts, "|")
end

local function snapshot_sections()
    return {
        sections       = clone_sections(state.sections),
        active_section = state.active_section,
        next_id        = state.next_section_id,
    }
end

local function push_undo_snapshot(snap)
    table.insert(state.undo_stack, snap or snapshot_sections())
    if #state.undo_stack > MAX_UNDO_HISTORY then
        table.remove(state.undo_stack, 1)
    end
    state.redo_stack = {}
end

local function apply_history_snapshot(snap)
    if not snap or not snap.sections then return end
    state.sections       = clone_sections(snap.sections)
    state.active_section = clamp(snap.active_section or 1, 1, math.max(1, #state.sections))
    state.next_section_id = math.max(state.next_section_id or 1, snap.next_id or 1)
    local sec = get_active_section()
    if sec and (sec.src_idx or 1) == (state.current_src_idx or 1) then
        local t = clamp(state.time_pos, sec.start_time, sec.end_time)
        state.time_pos = t
        mp.commandv("seek", string.format("%.6f", t), "absolute+exact")
    end
    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function undo_history()
    if #state.undo_stack == 0 then
        mp.osd_message("Nothing to undo", 1.1)
        return
    end
    local prev = table.remove(state.undo_stack)
    table.insert(state.redo_stack, snapshot_sections())
    if #state.redo_stack > MAX_UNDO_HISTORY then
        table.remove(state.redo_stack, 1)
    end
    apply_history_snapshot(prev)
    mp.osd_message(string.format("Undo (%d left)", #state.undo_stack), 1.0)
end

local function redo_history()
    if #state.redo_stack == 0 then
        mp.osd_message("Nothing to redo", 1.1)
        return
    end
    local nxt = table.remove(state.redo_stack)
    table.insert(state.undo_stack, snapshot_sections())
    if #state.undo_stack > MAX_UNDO_HISTORY then
        table.remove(state.undo_stack, 1)
    end
    apply_history_snapshot(nxt)
    mp.osd_message(string.format("Redo (%d left)", #state.redo_stack), 1.0)
end

local function move_section(from_idx, to_idx, skip_history)
    if #state.sections <= 1 then return false end
    from_idx = clamp(from_idx, 1, #state.sections)
    to_idx   = clamp(to_idx, 1, #state.sections)
    if from_idx == to_idx then return false end
    if not skip_history then
        push_undo_snapshot()
    end
    local item = table.remove(state.sections, from_idx)
    table.insert(state.sections, to_idx, item)
    state.active_section = to_idx
    sync_ab_loop()
    schedule_render()
    return true
end

local function shift_active_section(delta)
    local cur = clamp(state.active_section, 1, #state.sections)
    local nxt = clamp(cur + delta, 1, #state.sections)
    if nxt ~= cur then
        move_section(cur, nxt)
        mp.osd_message(string.format("Moved Section #%d -> #%d", cur, nxt), 1.0)
    end
end

local function split_at_playhead()
    if #state.sections == 0 then return end
    local act_sec = get_active_section()
    local cur_src = state.sources[state.current_src_idx or 1]
    local kfs = (cur_src and cur_src.keyframes) or state.keyframes
    local t = state.time_pos
    local snapped, did_snap = find_nearest_keyframe(t, kfs)
    if did_snap then t = snapped end

    local idx, sec = find_section_at_time(t, state.current_src_idx)
    if (not idx or not sec) and act_sec and (act_sec.src_idx or 1) == (state.current_src_idx or 1) then
        if t >= act_sec.start_time and t <= act_sec.end_time then
            idx = state.active_section
            sec = act_sec
        end
    end

    if not idx or not sec then
        mp.osd_message("Playhead is outside active clip sections", 1.5)
        return
    end

    local min_d = opts.min_section_duration
    if (t - sec.start_time) < min_d or (sec.end_time - t) < min_d then
        mp.osd_message("Too close to section boundary to split", 1.5)
        return
    end

    push_undo_snapshot()
    local right_sec = make_section(t, sec.end_time, sec.speed, sec.excluded, sec.src_idx)
    sec.end_time = t
    table.insert(state.sections, idx + 1, right_sec)
    state.active_section = idx + 1

    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function ripple_delete_active()
    local sec = get_active_section()
    if not sec then return end
    if #state.sections <= 1 then
        push_undo_snapshot()
        sec.excluded = not sec.excluded
        sync_preview_speed(state.time_pos)
        schedule_render()
        mp.osd_message(sec.excluded and "Only section marked CUT" or "Section restored", 1.2)
        return
    end
    push_undo_snapshot()
    local del_idx = state.active_section
    table.remove(state.sections, del_idx)
    state.active_section = clamp(del_idx, 1, #state.sections)
    local nxt = state.sections[state.active_section]
    if nxt then
        if (nxt.src_idx or 1) ~= (state.current_src_idx or 1) then
            switch_mpv_to_source(nxt.src_idx or 1, nxt.start_time, state.paused)
        else
            state.time_pos = nxt.start_time
            mp.commandv("seek", string.format("%.6f", nxt.start_time), "absolute+exact")
        end
    end
    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
    mp.osd_message(string.format("Ripple deleted Section #%d", del_idx), 1.1)
end

local function toggle_exclude_active()
    local sec = get_active_section()
    if not sec then return end
    if state.ripple_mode and #state.sections > 1 then
        ripple_delete_active()
        return
    end
    push_undo_snapshot()
    sec.excluded = not sec.excluded
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function set_active_section_speed(new_speed)
    local sec = get_active_section()
    if not sec then return end
    local lo = math.min(opts.min_speed, opts.max_speed)
    local hi = math.max(opts.min_speed, opts.max_speed)
    new_speed = clamp(math.floor(new_speed * 100 + 0.5) / 100, lo, hi)
    if math.abs(sec.speed - new_speed) < 0.001 then return end
    push_undo_snapshot()
    sec.speed = new_speed
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function remove_speed_bindings()
    for _, name in ipairs(speed_bindings) do
        mp.remove_key_binding(name)
    end
    speed_bindings = {}
end

local function exit_speed_input(commit)
    local buf = state.speed_input_buf
    state.speed_input_active = false
    state.speed_input_buf = ""
    remove_speed_bindings()
    if commit and buf and buf ~= "" then
        local val = tonumber(buf)
        if val and val > 0 then
            set_active_section_speed(val)
            return
        else
            mp.osd_message("Invalid speed value", 1.2)
        end
    end
    schedule_render()
end

local function append_speed_char(ch)
    if not state.speed_input_active then return end
    if ch == "." then
        if state.speed_input_buf:find("%.") then return end
        if state.speed_input_buf == "" then
            state.speed_input_buf = "0."
        elseif #state.speed_input_buf < 6 then
            state.speed_input_buf = state.speed_input_buf .. "."
        end
    else
        if #state.speed_input_buf >= 6 then return end
        state.speed_input_buf = state.speed_input_buf .. ch
    end
    schedule_render()
end

local function enter_speed_input()
    if not state.active then return end
    local sec = get_active_section()
    if not sec then return end
    remove_speed_bindings()
    state.speed_input_active = true
    state.speed_input_buf = ""

    local function add_spd_key(key, name, fn, flags)
        mp.add_forced_key_binding(key, name, fn, flags)
        table.insert(speed_bindings, name)
    end

    for d = 0, 9 do
        local ds = tostring(d)
        add_spd_key(ds, "trimmer-spd-d" .. ds, function() append_speed_char(ds) end, { repeatable = true })
        add_spd_key("KP" .. ds, "trimmer-spd-kp" .. ds, function() append_speed_char(ds) end, { repeatable = true })
    end
    add_spd_key(".", "trimmer-spd-dot", function() append_speed_char(".") end)
    add_spd_key("KP_DEC", "trimmer-spd-kpdot", function() append_speed_char(".") end)
    add_spd_key("BS", "trimmer-spd-bs", function()
        if #state.speed_input_buf > 0 then
            state.speed_input_buf = state.speed_input_buf:sub(1, -2)
            schedule_render()
        end
    end, { repeatable = true })
    add_spd_key("ENTER", "trimmer-spd-enter", function() exit_speed_input(true) end)
    add_spd_key("KP_ENTER", "trimmer-spd-kpenter", function() exit_speed_input(true) end)
    add_spd_key("ESC", "trimmer-spd-esc", function() exit_speed_input(false) end)
    schedule_render()
end

local function set_active_boundary(edge)
    local sec = get_active_section()
    if not sec then return end
    if (sec.src_idx or 1) ~= (state.current_src_idx or 1) then
        mp.osd_message("Select & seek inside this section's clip first", 1.5)
        return
    end
    local idx = state.active_section
    local src_obj = get_section_source(sec)
    local max_dur = (src_obj and src_obj.duration > 0) and src_obj.duration or state.duration
    local raw_t = state.time_pos
    local t, did_snap = find_nearest_keyframe(raw_t, src_obj and src_obj.keyframes)
    local min_d = opts.min_section_duration
    -- Never let keyframe snap pull an intentional trim back onto the existing boundary
    if did_snap then
        if edge == "start" and raw_t > sec.start_time + min_d and t <= sec.start_time + min_d then
            t = raw_t
        elseif edge == "end" and raw_t < sec.end_time - min_d and t >= sec.end_time - min_d then
            t = raw_t
        end
    end

    push_undo_snapshot()

    if edge == "start" then
        local prev = state.sections[idx - 1]
        local nxt  = state.sections[idx + 1]
        local same_prev = prev and (prev.src_idx or 1) == (sec.src_idx or 1) and math.abs(prev.end_time - sec.start_time) < 0.0005
        local same_nxt  = nxt  and (nxt.src_idx or 1) == (sec.src_idx or 1)  and math.abs(nxt.start_time - sec.end_time) < 0.0005
        if state.ripple_mode then
            if same_prev and prev.excluded then
                -- Ripple-collapse excluded left gap if trimming right, or remove excluded stub completely
                table.remove(state.sections, idx - 1)
                idx = math.max(1, idx - 1)
                state.active_section = idx
            end
            sec.start_time = clamp(t, 0, sec.end_time - min_d)
        elseif sec.excluded and same_nxt and not nxt.excluded then
            local clamped = clamp(t, sec.start_time, nxt.end_time - min_d)
            if clamped <= sec.start_time + min_d then
                nxt.start_time = sec.start_time
                table.remove(state.sections, idx)
                state.active_section = idx
            else
                sec.end_time = clamped
                nxt.start_time = clamped
                state.active_section = idx + 1
            end
        elseif same_prev and prev.excluded then
            local clamped = clamp(t, prev.start_time, sec.end_time - min_d)
            if clamped <= prev.start_time + min_d then
                sec.start_time = prev.start_time
                table.remove(state.sections, idx - 1)
                state.active_section = math.max(1, idx - 1)
            else
                prev.end_time = clamped
                sec.start_time = clamped
            end
        elseif (not sec.excluded) and t > sec.start_time + min_d then
            local clamped = clamp(t, sec.start_time + min_d, sec.end_time - min_d)
            if clamped > sec.start_time + min_d and (sec.end_time - clamped) >= min_d then
                local cut_sec = make_section(sec.start_time, clamped, sec.speed, true, sec.src_idx)
                sec.start_time = clamped
                table.insert(state.sections, idx, cut_sec)
                state.active_section = idx + 1
            end
        elseif same_prev then
            local clamped = clamp(t, prev.start_time + min_d, sec.end_time - min_d)
            prev.end_time = clamped
            sec.start_time = clamped
        else
            sec.start_time = clamp(t, 0, sec.end_time - min_d)
        end
    elseif edge == "end" then
        local prev = state.sections[idx - 1]
        local nxt  = state.sections[idx + 1]
        local same_prev = prev and (prev.src_idx or 1) == (sec.src_idx or 1) and math.abs(prev.end_time - sec.start_time) < 0.0005
        local same_nxt  = nxt  and (nxt.src_idx or 1) == (sec.src_idx or 1)  and math.abs(nxt.start_time - sec.end_time) < 0.0005
        if state.ripple_mode then
            if same_nxt and nxt.excluded then
                table.remove(state.sections, idx + 1)
            end
            sec.end_time = clamp(t, sec.start_time + min_d, max_dur)
        elseif sec.excluded and same_prev and not prev.excluded then
            local clamped = clamp(t, prev.start_time + min_d, sec.end_time)
            if clamped >= sec.end_time - min_d then
                prev.end_time = sec.end_time
                table.remove(state.sections, idx)
                state.active_section = math.max(1, idx - 1)
            else
                prev.end_time = clamped
                sec.start_time = clamped
                state.active_section = idx - 1
            end
        elseif same_nxt and nxt.excluded then
            local clamped = clamp(t, sec.start_time + min_d, nxt.end_time)
            if clamped >= nxt.end_time - min_d then
                sec.end_time = nxt.end_time
                table.remove(state.sections, idx + 1)
            else
                nxt.start_time = clamped
                sec.end_time = clamped
            end
        elseif (not sec.excluded) and t < sec.end_time - min_d then
            local clamped = clamp(t, sec.start_time + min_d, sec.end_time - min_d)
            if clamped < sec.end_time - min_d and (clamped - sec.start_time) >= min_d then
                local cut_sec = make_section(clamped, sec.end_time, sec.speed, true, sec.src_idx)
                sec.end_time = clamped
                table.insert(state.sections, idx + 1, cut_sec)
            end
        elseif same_nxt then
            local clamped = clamp(t, sec.start_time + min_d, nxt.end_time - min_d)
            nxt.start_time = clamped
            sec.end_time = clamped
        else
            sec.end_time = clamp(t, sec.start_time + min_d, max_dur)
        end
    end

    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function select_section(idx, seek_to_start)
    if #state.sections == 0 then return end
    if state.speed_input_active then
        exit_speed_input(false)
    end
    state.active_section = clamp(idx, 1, #state.sections)
    local sec = state.sections[state.active_section]
    if seek_to_start and sec then
        local s_idx = sec.src_idx or 1
        if s_idx ~= (state.current_src_idx or 1) then
            switch_mpv_to_source(s_idx, sec.start_time, state.paused)
        else
            mp.set_property_number("time-pos", sec.start_time)
        end
        local slots, total_dur = get_timeline_slots()
        local sl = slots[state.active_section]
        if sl then
            ensure_playhead_in_view(sl.slot_start, total_dur)
        end
    end
    sync_ab_loop()
    sync_preview_speed()
    schedule_render()
end

local function cycle_audio_track()
    refresh_audio_tracks()
    if #state.audio_tracks == 0 then
        mp.osd_message("No audio tracks in file", 1.5)
        return
    end
    local cur_i = 1
    for i, tr in ipairs(state.audio_tracks) do
        if tr.id == state.selected_aid then
            cur_i = i
            break
        end
    end
    local next_i = (cur_i % #state.audio_tracks) + 1
    state.selected_aid = state.audio_tracks[next_i].id
    mp.set_property_number("aid", state.selected_aid)
    schedule_render()
end

local function toggle_mute()
    state.mute_audio = not state.mute_audio
    mp.set_property_bool("mute", state.mute_audio)
    schedule_render()
end

local function toggle_loop()
    state.loop_active = not state.loop_active
    sync_ab_loop()
    schedule_render()
end

local function toggle_snap()
    state.snap_keyframes = not state.snap_keyframes
    schedule_render()
end

local function toggle_skip_excluded()
    state.skip_excluded = not state.skip_excluded
    schedule_render()
end

local function toggle_avoid_overlap()
    state.avoid_overlap = not state.avoid_overlap
    sync_video_margin(not state.avoid_overlap)
    schedule_render()
    local pos_msg = state.osd_position == "top" and "below Top dock" or "above Bottom dock"
    mp.osd_message(
        state.avoid_overlap
            and ("No-Overlap Mode: ON (video fitted " .. pos_msg .. ")")
            or "No-Overlap Mode: OFF (full-frame video)",
        1.5
    )
end

local function toggle_ripple_mode()
    state.ripple_mode = not state.ripple_mode
    schedule_render()
    mp.osd_message(
        state.ripple_mode
            and "Ripple Mode: ON (trims & DEL collapse gaps)"
            or "Ripple Mode: OFF (gap-preserving cuts)",
        1.5
    )
end

local EXPORT_MODE_ORDER = { "auto", "copy", "reencode" }
local function cycle_export_mode()
    local cur = string.lower(tostring(opts.export_mode or "auto"))
    local nxt = "auto"
    for i, m in ipairs(EXPORT_MODE_ORDER) do
        if m == cur then
            nxt = EXPORT_MODE_ORDER[(i % #EXPORT_MODE_ORDER) + 1]
            break
        end
    end
    opts.export_mode = nxt
    schedule_render()
    local lbl = nxt == "auto" and "Auto (Copy 1.0x + Filter fallback)"
        or (nxt == "copy" and "Force Lossless Copy (-c copy)" or "Force Re-encode (Filtergraph)")
    mp.osd_message("Export Mode: " .. lbl, 1.5)
end

local function toggle_osd_position()
    state.osd_position = (state.osd_position == "top") and "bottom" or "top"
    state.osd_offset_x = 0
    state.osd_offset_y = 0
    compute_layout()
    sync_video_margin(false)
    schedule_render()
    mp.osd_message("OSD Dock Position: " .. (state.osd_position == "top" and "Top" or "Bottom"), 1.3)
end

local SIZE_PRESETS_MB = { 0, 8, 10, 25, 50, 100 }
local function cycle_target_size_preset()
    local cur = tonumber(opts.target_size_mb) or 0
    local nxt = SIZE_PRESETS_MB[1]
    for i, sz in ipairs(SIZE_PRESETS_MB) do
        if cur == sz then
            nxt = SIZE_PRESETS_MB[(i % #SIZE_PRESETS_MB) + 1]
            break
        elseif cur < sz then
            nxt = sz
            break
        end
    end
    opts.target_size_mb = nxt
    schedule_render()
    mp.osd_message(nxt > 0 and string.format("Target Size Preset: %d MB (2-pass rate target)", nxt) or "Target Size Preset: OFF (CRF/QP quality)", 1.5)
end

local SUBTITLE_MODES = { "drop", "keep", "burn" }
local function cycle_subtitle_mode()
    local cur = string.lower(tostring(opts.subtitle_mode or "drop"))
    local nxt = "drop"
    for i, m in ipairs(SUBTITLE_MODES) do
        if m == cur then
            nxt = SUBTITLE_MODES[(i % #SUBTITLE_MODES) + 1]
            break
        end
    end
    opts.subtitle_mode = nxt
    schedule_render()
    local desc = nxt == "drop" and "Drop (-sn)" or (nxt == "keep" and "Keep stream (-c:s)" or "Burn-in subtitles (Filtergraph)")
    mp.osd_message("Subtitle Mode: " .. desc, 1.5)
end

local function zoom_timeline(factor, anchor_x_opt)
    local total_dur = get_timeline_duration()
    if total_dur <= 0 then return end
    local old_z = clamp(state.tl_zoom or 1.0, 1.0, 64.0)
    local new_z = clamp(old_z * factor, 1.0, 64.0)
    if new_z <= 1.03 then
        new_z = 1.0
        state.tl_zoom = 1.0
        state.tl_view_start = 0
        schedule_render()
        mp.osd_message("Timeline Zoom: 1.0x", 0.9)
        return
    end

    local anchor_t
    if anchor_x_opt and point_in_rect(anchor_x_opt, state.mouse_y, LAYOUT.track_x, LAYOUT.ruler_y, LAYOUT.track_w, LAYOUT.ruler_h + LAYOUT.timeline_h) then
        anchor_t = x_to_time(anchor_x_opt, total_dur)
    else
        anchor_t = source_to_timeline(state.time_pos, state.active_section)
    end
    local vs, _, vis = get_view_window(total_dur)
    local anchor_ratio = vis > 0 and clamp((anchor_t - vs) / vis, 0, 1) or 0.5
    local new_vis = total_dur / new_z
    state.tl_zoom = new_z
    state.tl_view_start = clamp(anchor_t - anchor_ratio * new_vis, 0, math.max(0, total_dur - new_vis))
    schedule_render()
    mp.osd_message(string.format("Timeline Zoom: %.1fx", new_z), 0.9)
end

local function reset_timeline_zoom()
    if (state.tl_zoom or 1.0) <= 1.01 then return end
    state.tl_zoom = 1.0
    state.tl_view_start = 0
    schedule_render()
    mp.osd_message("Timeline Zoom: 1.0x", 0.9)
end

--------------------------------------------------------------------------------
-- 7. Async Keyframe Extraction & Multi-Video Combine Helpers (ffprobe + Picker)
--------------------------------------------------------------------------------
local function abort_keyframe_probe()
    if state.kf_cmd then
        mp.abort_async_command(state.kf_cmd)
        state.kf_cmd = nil
    end
    for _, s in ipairs(state.sources) do
        if s.kf_cmd then
            mp.abort_async_command(s.kf_cmd)
            s.kf_cmd = nil
            s.kf_probing = false
        end
        if s.meta_cmd then
            mp.abort_async_command(s.meta_cmd)
            s.meta_cmd = nil
        end
    end
    state.kf_probing = false
end

local function probe_keyframes(filepath, target_src_idx)
    local s_idx = target_src_idx or state.current_src_idx or 1
    local src_obj = state.sources[s_idx]
    if src_obj then
        if src_obj.kf_cmd then
            mp.abort_async_command(src_obj.kf_cmd)
            src_obj.kf_cmd = nil
        end
        src_obj.keyframes = {}
    end
    if s_idx == (state.current_src_idx or 1) then
        state.keyframes = {}
    end
    if not filepath or filepath == "" or is_uri(filepath) then
        return
    end

    if src_obj then src_obj.kf_probing = true end
    if s_idx == (state.current_src_idx or 1) then
        state.kf_probing = true
    end

    local args = {
        resolved_bins.ffprobe,
        "-v", "error",
        "-select_streams", "v:0",
        "-skip_frame", "nokey",
        "-show_entries", "frame=pkt_pts_time,best_effort_timestamp_time",
        "-of", "csv=p=0",
        filepath,
    }

    local cmd = mp.command_native_async({
        name           = "subprocess",
        playback_only  = false,
        capture_stdout = true,
        capture_stderr = true,
        args           = args,
    }, function(success, result, err)
        if src_obj then
            src_obj.kf_cmd = nil
            src_obj.kf_probing = false
        end
        if s_idx == (state.current_src_idx or 1) then
            state.kf_cmd = nil
            state.kf_probing = false
        end

        if not success or not result or result.status ~= 0 then
            msg.warn("ffprobe keyframe scan failed: " .. tostring(err or (result and result.stderr) or "unknown"))
            schedule_render()
            return
        end

        local kfs = {}
        local seen = {}
        for line in (result.stdout or ""):gmatch("[^\r\n]+") do
            local num_str = line:match("([%d%.]+)")
            local val = tonumber(num_str)
            if val then
                local rounded = math.floor(val * 1000 + 0.5) / 1000
                if not seen[rounded] then
                    seen[rounded] = true
                    table.insert(kfs, rounded)
                end
            end
        end
        table.sort(kfs)
        if src_obj then src_obj.keyframes = kfs end
        if s_idx == (state.current_src_idx or 1) then
            state.keyframes = kfs
        end
        msg.info(string.format("Loaded %d keyframes for clip #%d", #kfs, s_idx))
        schedule_render()
    end)

    if src_obj then src_obj.kf_cmd = cmd end
    if s_idx == (state.current_src_idx or 1) then
        state.kf_cmd = cmd
    end
end

local function parse_fps_str(str)
    if not str or str == "" then return 30 end
    local num, den = str:match("^(%d+)%s*/%s*(%d+)$")
    if num and den then
        local n, d = tonumber(num), tonumber(den)
        if n and d and d > 0 then return n / d end
    end
    return tonumber(str) or 30
end

local function probe_extra_source(src_idx, sec_id)
    local src_obj = state.sources[src_idx]
    if not src_obj or not src_obj.path then return end

    local args = {
        resolved_bins.ffprobe,
        "-v", "error",
        "-show_entries", "format=duration:stream=index,codec_type,width,height,r_frame_rate:stream_tags=language,title",
        "-of", "json",
        src_obj.path,
    }

    src_obj.meta_cmd = mp.command_native_async({
        name           = "subprocess",
        playback_only  = false,
        capture_stdout = true,
        capture_stderr = true,
        args           = args,
    }, function(success, result, err)
        src_obj.meta_cmd = nil
        if not success or not result or result.status ~= 0 then
            msg.warn("ffprobe metadata scan failed for clip #" .. src_idx .. ": " .. tostring(err or ""))
            return
        end

        local data = utils.parse_json(result.stdout or "{}")
        if not data then return end

        local dur = data.format and tonumber(data.format.duration) or 0
        local audio_list = {}
        local sub_list = {}
        local a_rel = 0
        local s_rel = 0
        local v_rel = 0
        local found_v = false

        if data.streams then
            for _, st in ipairs(data.streams) do
                if st.codec_type == "video" and not found_v and (tonumber(st.width) or 0) > 0 then
                    found_v = true
                    src_obj.width = tonumber(st.width) or src_obj.width
                    src_obj.height = tonumber(st.height) or src_obj.height
                    src_obj.fps = clamp(parse_fps_str(st.r_frame_rate), 1, 240)
                    src_obj.video_ff_index = st.index
                    src_obj.video_rel_index = v_rel
                    v_rel = v_rel + 1
                elseif st.codec_type == "audio" then
                    local tags = st.tags or {}
                    table.insert(audio_list, {
                        id       = a_rel + 1,
                        ff_a_idx = a_rel,
                        ff_index = st.index,
                        lang     = tags.language or "",
                        title    = tags.title or "",
                        selected = (a_rel == 0),
                    })
                    a_rel = a_rel + 1
                elseif st.codec_type == "subtitle" then
                    local tags = st.tags or {}
                    table.insert(sub_list, {
                        id       = s_rel + 1,
                        ff_s_idx = s_rel,
                        ff_index = st.index,
                        lang     = tags.language or "",
                        title    = tags.title or "",
                        codec    = st.codec_name or "",
                        selected = (s_rel == 0),
                    })
                    s_rel = s_rel + 1
                end
            end
        end

        src_obj.has_video = found_v or true
        src_obj.audio_tracks = audio_list
        src_obj.sub_tracks = sub_list
        src_obj.has_audio = (#audio_list > 0)
        if dur and dur > 0 then
            src_obj.duration = dur
            for _, sec in ipairs(state.sections) do
                if sec.id == sec_id then
                    sec.end_time = dur
                end
            end
        end

        mp.osd_message(string.format("Added Clip #%d: %s (%.1fs)", src_idx, src_obj.filename, src_obj.duration), 2.0)
        schedule_render()
    end)
end

local function add_video_source(filepath, append_section)
    if not filepath or filepath == "" or is_uri(filepath) then return nil end
    local _, base, ext = split_path(filepath)
    local fname = ext ~= "" and (base .. "." .. ext) or base

    if append_section and #state.sections > 0 then
        push_undo_snapshot()
    end

    local s_idx = #state.sources + 1
    local src_obj = {
        id              = s_idx,
        path            = filepath,
        filename        = fname,
        duration        = 10.0,
        width           = (state.sources[1] and state.sources[1].width) or 1920,
        height          = (state.sources[1] and state.sources[1].height) or 1080,
        fps             = (state.sources[1] and state.sources[1].fps) or 30,
        has_video       = true,
        has_audio       = true,
        video_ff_index  = nil,
        video_rel_index = 0,
        audio_tracks    = {},
        sub_tracks      = {},
        keyframes       = {},
        kf_probing      = false,
        kf_cmd          = nil,
        meta_cmd        = nil,
    }
    table.insert(state.sources, src_obj)

    local created_sec = nil
    if append_section then
        created_sec = make_section(0, src_obj.duration, 1.0, false, s_idx)
        table.insert(state.sections, created_sec)
        state.active_section = #state.sections
    end

    probe_extra_source(s_idx, created_sec and created_sec.id or nil)
    probe_keyframes(filepath, s_idx)
    schedule_render()
    return s_idx
end

local function find_unadded_playlist_file()
    local pl = mp.get_property_native("playlist") or {}
    local seen = {}
    for _, s in ipairs(state.sources) do
        if s.path then seen[s.path] = true end
    end
    for _, entry in ipairs(pl) do
        local fn = entry.filename
        if fn and fn ~= "" and not is_uri(fn) then
            local abs = is_absolute_path(fn) and fn or utils.join_path(utils.getcwd() or "", fn)
            if not seen[abs] and not seen[fn] and file_exists(abs) then
                return abs
            end
        end
    end
    return nil
end

local PICKER_VIDEO_EXTS = {
    mp4 = true, mkv = true, webm = true, mov = true, avi = true,
    flv = true, wmv = true, m4v = true, mpg = true, mpeg = true,
    vob = true, ts = true, m2ts = true, mts = true, ogv = true,
    ["3gp"] = true, mxf = true, rmvb = true, wtv = true, dv = true,
    gif = true, webp = true, y4m = true, asf = true, mk3d = true,
}

local function normalize_picked_path(raw)
    if not raw or raw == "" then return "" end
    local s = raw:gsub("^%s+", ""):gsub("%s+$", "")
    local line = s:match("^([^\r\n]+)")
    if not line then return "" end
    s = line:gsub("^%s+", ""):gsub("%s+$", "")
    if s:sub(1, 7) == "file://" then
        s = s:sub(8)
        -- Strip optional localhost prefix (file://localhost/...)
        if s:sub(1, 9) == "localhost" and s:sub(10, 10) == "/" then
            s = s:sub(10)
        end
        s = s:gsub("%%(%x%x)", function(hex)
            return string.char(tonumber(hex, 16))
        end)
    end
    return s
end

local function get_picker_start_dir()
    local cur_src = state.sources[state.current_src_idx or 1] or state.sources[1]
    local ref_path = (cur_src and cur_src.path) or state.filepath
    if ref_path and ref_path ~= "" and not is_uri(ref_path) then
        local d = split_path(ref_path)
        d = strip_trailing_sep(d)
        local info = d ~= "" and utils.file_info(d) or nil
        if info and info.is_dir then
            return d
        end
    end
    local cwd = utils.getcwd()
    if cwd and cwd ~= "" then
        local info = utils.file_info(cwd)
        if info and info.is_dir then return strip_trailing_sep(cwd) end
    end
    local home = os.getenv("HOME") or os.getenv("USERPROFILE") or "/"
    return strip_trailing_sep(home)
end

local function load_osd_picker_dir(dir_path)
    local target = strip_trailing_sep(dir_path or "")
    if target == "" then target = get_picker_start_dir() end
    local entries = {}
    local pdir = parent_dir(target)
    if pdir then
        table.insert(entries, { name = "..", path = pdir, is_dir = true, is_parent = true })
    end

    local dirs = utils.readdir(target, "dirs") or {}
    table.sort(dirs, function(a, b) return a:lower() < b:lower() end)
    for _, name in ipairs(dirs) do
        if name ~= "." and name ~= ".." and name:sub(1, 1) ~= "." then
            table.insert(entries, {
                name   = name,
                path   = utils.join_path(target, name),
                is_dir = true,
            })
        end
    end

    local files = utils.readdir(target, "files") or {}
    table.sort(files, function(a, b) return a:lower() < b:lower() end)
    for _, name in ipairs(files) do
        if name:sub(1, 1) ~= "." then
            local ext = (name:match("%.([^%.]+)$") or ""):lower()
            if PICKER_VIDEO_EXTS[ext] then
                table.insert(entries, {
                    name   = name,
                    path   = utils.join_path(target, name),
                    is_dir = false,
                })
            end
        end
    end

    state.osd_picker_dir     = target
    state.osd_picker_entries = entries
    state.osd_picker_cursor  = clamp(1, 1, math.max(1, #entries))
    state.osd_picker_scroll  = 1
end

local function close_osd_picker()
    if not state.osd_picker_open then return end
    state.osd_picker_open   = false
    state.osd_picker_bounds = nil
    schedule_render()
end

local function open_osd_picker(dir_path)
    state.help_open   = false
    state.help_bounds = nil
    state.dragging    = nil
    load_osd_picker_dir(dir_path or get_picker_start_dir())
    state.osd_picker_open = true
    schedule_render()
end

local function activate_osd_picker_entry(entry)
    if not entry then return end
    if entry.is_dir then
        load_osd_picker_dir(entry.path)
        schedule_render()
    elseif file_exists(entry.path) then
        state.osd_picker_open   = false
        state.osd_picker_bounds = nil
        add_video_source(entry.path, true)
    end
end

local function move_osd_picker_cursor(delta)
    local total = #state.osd_picker_entries
    if total == 0 then return end
    state.osd_picker_cursor = clamp(state.osd_picker_cursor + delta, 1, total)
    local vis = 10
    if state.osd_picker_cursor < state.osd_picker_scroll then
        state.osd_picker_scroll = state.osd_picker_cursor
    elseif state.osd_picker_cursor >= state.osd_picker_scroll + vis then
        state.osd_picker_scroll = state.osd_picker_cursor - vis + 1
    end
    schedule_render()
end

local function pick_and_add_video()
    -- 1. If mpv already has another file queued in its playlist, combine it right away
    local pl_next = find_unadded_playlist_file()
    if pl_next then
        add_video_source(pl_next, true)
        return
    end

    if state.picker_cmd then
        mp.osd_message("File picker is already open...", 1.5)
        return
    end

    local start_dir = get_picker_start_dir()

    -- 2. Otherwise open native OS file picker asynchronously
    local picker_args
    if IS_WINDOWS then
        picker_args = {
            "powershell", "-NoProfile", "-STA", "-Command",
            "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; $f.Title = 'Select Video to Combine'; $f.Filter = 'Video Files|*.mp4;*.mkv;*.webm;*.mov;*.avi;*.flv;*.wmv;*.m4v;*.mpg;*.vob;*.ts;*.m2ts;*.mts;*.ogv;*.3gp;*.mxf;*.rmvb;*.wtv;*.gif;*.webp|All Files|*.*'; if($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){ Write-Output $f.FileName }"
        }
    elseif (mp.get_property_native("platform") == "darwin") then
        picker_args = {
            "osascript", "-e",
            'POSIX path of (choose file with prompt "Select Video to Combine")'
        }
    else
        local linux_script = [===[
START_DIR="$1"
[ -d "$START_DIR" ] || START_DIR="$HOME"
[ -d "$START_DIR" ] || START_DIR="."

if command -v zenity >/dev/null 2>&1; then
  exec zenity --file-selection --title="Select Video to Combine" --filename="${START_DIR%/}/"
elif command -v qarma >/dev/null 2>&1; then
  exec qarma --file-selection --title="Select Video to Combine" --filename="${START_DIR%/}/"
elif command -v matedialog >/dev/null 2>&1; then
  exec matedialog --file-selection --title="Select Video to Combine" --filename="${START_DIR%/}/"
elif command -v kdialog >/dev/null 2>&1; then
  exec kdialog --getopenfilename "$START_DIR" --title "Select Video to Combine"
elif command -v yad >/dev/null 2>&1; then
  exec yad --file --title="Select Video to Combine" --filename="${START_DIR%/}/"
elif command -v python3 >/dev/null 2>&1; then
  python3 - "$START_DIR" << 'PYEOF'
import sys, os
start_dir = sys.argv[1] if len(sys.argv) > 1 and os.path.isdir(sys.argv[1]) else os.path.expanduser("~")
try:
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gtk
    dlg = Gtk.FileChooserNative.new("Select Video to Combine", None, Gtk.FileChooserAction.OPEN, "Open", "Cancel")
    dlg.set_current_folder(start_dir)
    res = dlg.run()
    fn = dlg.get_filename() if res == Gtk.ResponseType.ACCEPT else ""
    dlg.destroy()
    if fn:
        print(fn)
    sys.exit(0 if res in (Gtk.ResponseType.ACCEPT, Gtk.ResponseType.CANCEL, Gtk.ResponseType.DELETE_EVENT) else 1)
except Exception:
    pass
try:
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    fn = filedialog.askopenfilename(initialdir=start_dir, title="Select Video to Combine")
    root.destroy()
    if fn:
        print(fn)
    sys.exit(0)
except Exception:
    sys.exit(127)
PYEOF
  exit $?
else
  exit 127
fi
]===]
        picker_args = { "sh", "-c", linux_script, "mpv-trimmer-picker", start_dir }
    end

    mp.osd_message("Select second video to combine...", 2.0)
    state.picker_cmd = mp.command_native_async({
        name           = "subprocess",
        playback_only  = false,
        capture_stdout = true,
        capture_stderr = true,
        args           = picker_args,
    }, function(success, result, err)
        state.picker_cmd = nil
        local chosen = result and normalize_picked_path(result.stdout or "") or ""
        if chosen ~= "" and file_exists(chosen) then
            add_video_source(chosen, true)
            return
        end

        local status = result and result.status or -1
        -- Status 1 in zenity/kdialog/yad/qarma means user explicitly clicked Cancel
        if success and result and status == 1 and chosen == "" then
            return
        end
        if success and result and status == 0 and chosen == "" and (IS_WINDOWS or mp.get_property_native("platform") == "darwin") then
            return
        end

        if result and result.stderr and result.stderr ~= "" then
            msg.warn("Native file picker fallback (" .. tostring(status) .. "): " .. result.stderr:gsub("[\r\n]+$", ""))
        elseif not success then
            msg.warn("Native file picker failed: " .. tostring(err or "unavailable"))
        end

        -- Guaranteed zero-dependency fallback inside mpv OSD (ideal for minimal Linux / Flatpak / Wayland)
        open_osd_picker(start_dir)
    end)
end

--------------------------------------------------------------------------------
-- 8. Smart FFmpeg Export Engine (Lossless Copy vs. Multi-Video Filtergraph)
--------------------------------------------------------------------------------
local function build_atempo_chain(speed)
    if math.abs(speed - 1.0) < 0.0005 then
        return ""
    end
    local parts = {}
    local rem = speed
    while rem > 2.0001 do
        table.insert(parts, "atempo=2.0")
        rem = rem / 2.0
    end
    while rem < 0.4999 do
        table.insert(parts, "atempo=0.5")
        rem = rem / 0.5
    end
    if math.abs(rem - 1.0) > 0.0005 then
        table.insert(parts, string.format("atempo=%.6f", rem))
    end
    if #parts == 0 then return "" end
    return "," .. table.concat(parts, ",")
end

local function count_unique_sources(kept)
    local seen = {}
    local count = 0
    for _, sec in ipairs(kept) do
        local s_idx = sec.src_idx or 1
        if not seen[s_idx] then
            seen[s_idx] = true
            count = count + 1
        end
    end
    return count
end

local function parse_bitrate_kbps(str)
    local s = tostring(str or "192k"):lower():gsub("%s+", "")
    local num = tonumber(s:match("^([%d%.]+)")) or 192
    if s:find("m") then
        return math.max(32, math.floor(num * 1000))
    end
    if num > 20000 then
        return math.max(32, math.floor(num / 1000))
    end
    return math.max(32, math.floor(num))
end

local function compute_target_video_kbps(kept, target_mb, has_audio, audio_bitrate_str)
    local mb = tonumber(target_mb) or 0
    if mb <= 0 then return nil end
    local out_dur = 0
    for _, sec in ipairs(kept) do
        out_dur = out_dur + math.max(0.001, (sec.end_time - sec.start_time) / (sec.speed or 1.0))
    end
    if out_dur <= 0 then return nil end
    local a_kbps = has_audio and parse_bitrate_kbps(audio_bitrate_str) or 0
    -- Reserve ~6% container & mux overhead so target file size caps (e.g. 10MB/25MB) are safely met
    local total_kbps = (mb * 8192 * 0.94) / math.max(0.5, out_dur)
    return math.max(100, math.floor(total_kbps - a_kbps))
end

local function map_nvenc_preset(preset)
    local p = string.lower(tostring(preset or "medium"))
    local map = {
        ultrafast = "p1",
        superfast = "p2",
        veryfast  = "p2",
        faster    = "p3",
        fast      = "p3",
        medium    = "p4",
        slow      = "p5",
        slower    = "p6",
        veryslow  = "p7",
    }
    if map[p] then return map[p] end
    if p:match("^p[1-7]$") then return p end
    return "p4"
end

local function escape_filter_path(p)
    return tostring(p or "")
        :gsub("\\", "/")
        :gsub(":", "\\:")
        :gsub("'", "\\'")
        :gsub("%[", "\\[")
        :gsub("%]", "\\]")
end

local function format_zoom_tick(sec, vis_dur)
    if vis_dur < 6.0 then
        return format_time(sec, true)
    elseif vis_dur < 30.0 then
        return format_time(sec, false)
    end
    return format_time_short(sec)
end

local function can_use_fast_copy(kept, src_ext, out_ext)
    local mode = string.lower(tostring(opts.export_mode or "auto"))
    if mode == "reencode" then return false end
    if (tonumber(opts.target_size_mb) or 0) > 0 then return false end
    if string.lower(tostring(opts.subtitle_mode or "drop")) == "burn" then return false end
    if #kept ~= 1 then return false end
    if count_unique_sources(kept) > 1 then return false end
    if math.abs(kept[1].speed - 1.0) >= 0.0005 then return false end

    local _, src_clean, out_clean
    if src_ext and out_ext then
        src_clean = string.lower(src_ext)
        out_clean = string.lower(out_ext)
    else
        local sec_src = get_section_source(kept[1])
        local p = (sec_src and sec_src.path) or state.filepath or "video.mp4"
        local s_ext = select(3, split_path(p)) or "mp4"
        out_clean, src_clean = resolve_output_ext(s_ext)
    end

    local profile = CONTAINER_PROFILES[out_clean]
    if profile and profile.allow_copy == false then
        return false
    end

    if mode == "copy" then
        return true
    end

    if UNMUXABLE_INPUT_EXTS[src_clean] then
        return false
    end

    local container_ok = (src_clean == out_clean)
        or (MP4_FAMILY_EXTS[src_clean] and MP4_FAMILY_EXTS[out_clean])
        or (out_clean == "mkv")
    if not container_ok then
        return false
    end

    -- In "auto" mode, -c copy can only start/cut accurately on keyframes.
    -- Non-keyframe trims must route through Filtergraph so FFmpeg cuts at exact frames.
    local sec = kept[1]
    local sec_src = get_section_source(sec)
    local src_dur = (sec_src and sec_src.duration and sec_src.duration > 0) and sec_src.duration or (state.duration or 0)
    local kfs = (sec_src and sec_src.keyframes) or ((sec.src_idx or 1) == (state.current_src_idx or 1) and state.keyframes) or {}
    local start_safe = (sec.start_time <= 0.0005) or is_near_keyframe(sec.start_time, kfs, 0.005)
    local end_safe   = (src_dur > 0 and sec.end_time >= src_dur - 0.0005) or is_near_keyframe(sec.end_time, kfs, 0.005)
    return start_safe and end_safe
end

local function build_export_command(kept, out_path, src_ext, out_ext, force_reencode)
    local primary_src = state.sources[1]
    local src = (primary_src and primary_src.path) or state.filepath
    if not src_ext or not out_ext then
        local s_ext = src and select(3, split_path(src)) or "mp4"
        out_ext, src_ext = resolve_output_ext(s_ext)
    end
    local profile = CONTAINER_PROFILES[out_ext] or CONTAINER_PROFILES.mp4
    local sub_mode = string.lower(tostring(opts.subtitle_mode or "drop"))

    -- Fast path: single kept section from single video at 1.0x speed -> lossless stream copy
    if (not force_reencode) and can_use_fast_copy(kept, src_ext, out_ext) then
        local sec = kept[1]
        local sec_src = get_section_source(sec)
        local in_file = (sec_src and sec_src.path) or src
        local has_video = (sec_src and sec_src.has_video ~= false)
        local a_tracks = (sec_src and sec_src.audio_tracks) or state.audio_tracks
        local s_tracks = (sec_src and sec_src.sub_tracks) or state.subtitle_tracks
        local has_audio = (not profile.strip_audio) and (not state.mute_audio) and (#a_tracks > 0)
        local audio_tr = (sec.src_idx == (state.current_src_idx or 1)) and get_selected_audio_track() or a_tracks[1]
        local sub_tr = (sec.src_idx == (state.current_src_idx or 1)) and get_selected_sub_track(s_tracks) or s_tracks[1]
        local v_spec = (sec_src and sec_src.video_ff_index) and tostring(sec_src.video_ff_index) or string.format("v:%d", (sec_src and sec_src.video_rel_index) or 0)
        local a_spec = (audio_tr and audio_tr.ff_index) and tostring(audio_tr.ff_index) or string.format("a:%d", (audio_tr and audio_tr.ff_a_idx) or 0)
        local keep_subs = (sub_mode == "keep") and (not profile.is_image) and (#s_tracks > 0)
        local s_spec = (sub_tr and sub_tr.ff_index) and tostring(sub_tr.ff_index) or string.format("s:%d", (sub_tr and sub_tr.ff_s_idx) or 0)

        local copy_start = sec.start_time
        local kfs = (sec_src and sec_src.keyframes) or ((sec.src_idx or 1) == (state.current_src_idx or 1) and state.keyframes) or {}
        if copy_start > 0.0005 then
            local ok_kf, matched_kf = is_near_keyframe(copy_start, kfs, 0.005)
            if ok_kf and matched_kf and matched_kf > 0 then
                copy_start = matched_kf
            end
        end
        local dur = math.max(0.001, sec.end_time - copy_start)
        local args = {
            resolved_bins.ffmpeg,
            "-y",
            "-fflags", "+genpts",
            "-ss", string.format("%.6f", copy_start),
            "-i", in_file,
            "-t", string.format("%.6f", dur),
        }
        if has_video then
            table.insert(args, "-map")
            table.insert(args, "0:" .. v_spec)
        end
        if has_audio then
            table.insert(args, "-map")
            table.insert(args, "0:" .. a_spec .. "?")
        else
            table.insert(args, "-an")
        end
        if keep_subs then
            table.insert(args, "-map")
            table.insert(args, "0:" .. s_spec .. "?")
        else
            table.insert(args, "-sn")
        end
        table.insert(args, "-dn")
        table.insert(args, "-c")
        table.insert(args, "copy")
        if keep_subs and MP4_FAMILY_EXTS[out_ext] then
            table.insert(args, "-c:s")
            table.insert(args, "mov_text")
        end
        table.insert(args, "-avoid_negative_ts")
        table.insert(args, "make_zero")
        table.insert(args, "-max_muxing_queue_size")
        table.insert(args, "4096")
        if profile.movflags then
            table.insert(args, "-movflags")
            table.insert(args, profile.movflags)
        end
        table.insert(args, out_path)
        return args, "Lossless Copy"
    end

    -- Multi-input deduplication: collect every source file referenced by kept sections
    local input_paths = {}
    local src_to_in_idx = {}
    local has_video = false
    local any_audio = false

    for _, sec in ipairs(kept) do
        local s_idx = sec.src_idx or 1
        local sec_src = get_section_source(sec)
        if not src_to_in_idx[s_idx] then
            src_to_in_idx[s_idx] = #input_paths
            table.insert(input_paths, (sec_src and sec_src.path) or src)
        end
        if not sec_src or sec_src.has_video ~= false then
            has_video = true
        end
        local a_list = (sec_src and sec_src.audio_tracks) or {}
        if (not profile.strip_audio) and (not state.mute_audio) and (#a_list > 0) then
            any_audio = true
        end
    end

    local multi_input = (#input_paths > 1)
    local ref_src = get_section_source(kept[1])
    local target_w = math.max(2, math.floor(((ref_src and ref_src.width) or 1920) / 2) * 2)
    local target_h = math.max(2, math.floor(((ref_src and ref_src.height) or 1080) / 2) * 2)
    local target_fps = clamp((ref_src and ref_src.fps) or 30, 1, 120)

    -- Filtergraph path: multi-video combine, arranged cuts, custom speed, burn-in subtitles, or format transcode
    local chains = {}
    local concat_inputs = {}

    for i, sec in ipairs(kept) do
        local idx = i - 1
        local s_idx = sec.src_idx or 1
        local in_i = src_to_in_idx[s_idx] or 0
        local sec_src = get_section_source(sec)
        local v_spec = (sec_src and sec_src.video_ff_index) and tostring(sec_src.video_ff_index) or string.format("v:%d", (sec_src and sec_src.video_rel_index) or 0)
        local a_list = (sec_src and sec_src.audio_tracks) or {}
        local s_list = (sec_src and sec_src.sub_tracks) or {}
        local audio_tr = (s_idx == (state.current_src_idx or 1)) and get_selected_audio_track() or a_list[1]
        local sub_tr = (s_idx == (state.current_src_idx or 1)) and get_selected_sub_track(s_list) or s_list[1]
        local a_spec = (audio_tr and audio_tr.ff_index) and tostring(audio_tr.ff_index) or string.format("a:%d", (audio_tr and audio_tr.ff_a_idx) or 0)

        if has_video then
            local burn_prefix = ""
            if sub_mode == "burn" and (not profile.is_image) and #s_list > 0 and sec_src and sec_src.path then
                local si = (sub_tr and sub_tr.ff_s_idx) or 0
                burn_prefix = string.format("subtitles='%s':si=%d,", escape_filter_path(sec_src.path), si)
            end
            local norm_v = ""
            if multi_input then
                norm_v = string.format(
                    ",scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=%.3f,format=yuv420p",
                    target_w, target_h, target_w, target_h, target_fps
                )
            end
            local v_chain = string.format(
                "[%d:%s]%strim=start=%.6f:end=%.6f,setpts=(PTS-STARTPTS)/%.6f%s[v%d]",
                in_i, v_spec, burn_prefix, sec.start_time, sec.end_time, sec.speed, norm_v, idx
            )
            table.insert(chains, v_chain)
        end

        if any_audio then
            if #a_list > 0 then
                local atempo = build_atempo_chain(sec.speed)
                local norm_a = multi_input and ",aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo" or ""
                local a_chain = string.format(
                    "[%d:%s]atrim=start=%.6f:end=%.6f,asetpts=PTS-STARTPTS%s%s[a%d]",
                    in_i, a_spec, sec.start_time, sec.end_time, atempo, norm_a, idx
                )
                table.insert(chains, a_chain)
            else
                local adj_d = math.max(0.001, (sec.end_time - sec.start_time) / sec.speed)
                table.insert(chains, string.format(
                    "anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=%.6f[a%d]",
                    adj_d, idx
                ))
            end
        end

        if has_video and any_audio then
            table.insert(concat_inputs, string.format("[v%d][a%d]", idx, idx))
        elseif has_video then
            table.insert(concat_inputs, string.format("[v%d]", idx))
        elseif any_audio then
            table.insert(concat_inputs, string.format("[a%d]", idx))
        end
    end

    local v_codec = tostring(opts.video_encoder or "libx264")
    if profile.video_codec == "libx264_only" then
        if not (v_codec == "libx264" or v_codec:match("^h264_")) then
            v_codec = "libx264"
        end
    elseif profile.video_codec then
        v_codec = profile.video_codec
    end

    local is_vaapi = has_video and (v_codec:match("_vaapi$") ~= nil)
    local is_nvenc = has_video and (v_codec:match("_nvenc$") ~= nil)
    local is_qsv   = has_video and (v_codec:match("_qsv$") ~= nil)
    local is_amf   = has_video and (v_codec:match("_amf$") ~= nil)
    local is_vt    = has_video and (v_codec:match("_videotoolbox$") ~= nil)

    local v_out_label = "[outv]"
    local concat_line = string.format(
        "%sconcat=n=%d:v=%d:a=%d%s%s",
        table.concat(concat_inputs, ""),
        #kept,
        has_video and 1 or 0,
        any_audio and 1 or 0,
        has_video and "[outv]" or "",
        any_audio and "[outa]" or ""
    )
    table.insert(chains, concat_line)

    if has_video then
        if profile.video_mode == "gif_palette" then
            table.insert(chains, "[outv]split[g0][g1];[g0]palettegen=stats_mode=diff[pal];[g1][pal]paletteuse=dither=bayer:bayer_scale=5[outv_gif]")
            v_out_label = "[outv_gif]"
        elseif is_vaapi then
            table.insert(chains, "[outv]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=nv12,hwupload[outv_hw]")
            v_out_label = "[outv_hw]"
        elseif profile.even_dims ~= false then
            table.insert(chains, "[outv]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[outv_fmt]")
            v_out_label = "[outv_fmt]"
        end
    end

    local filter_complex = table.concat(chains, ";")
    local args = { resolved_bins.ffmpeg, "-y", "-fflags", "+genpts" }

    if is_vaapi then
        table.insert(args, "-vaapi_device")
        table.insert(args, opts.vaapi_device)
    end

    for _, ipath in ipairs(input_paths) do
        table.insert(args, "-i")
        table.insert(args, ipath)
    end
    table.insert(args, "-filter_complex")
    table.insert(args, filter_complex)

    if has_video then
        table.insert(args, "-map")
        table.insert(args, v_out_label)
    else
        table.insert(args, "-vn")
    end

    if any_audio then
        table.insert(args, "-map")
        table.insert(args, "[outa]")
    else
        table.insert(args, "-an")
    end

    local target_v_kbps = (not profile.is_image)
        and compute_target_video_kbps(kept, opts.target_size_mb, any_audio, opts.audio_bitrate)
        or nil

    local function append_bitrate_args(kbps)
        table.insert(args, "-b:v")
        table.insert(args, tostring(kbps) .. "k")
        table.insert(args, "-maxrate")
        table.insert(args, tostring(math.floor(kbps * 1.5)) .. "k")
        table.insert(args, "-bufsize")
        table.insert(args, tostring(math.floor(kbps * 2)) .. "k")
    end

    if has_video then
        table.insert(args, "-c:v")
        table.insert(args, v_codec)

        if profile.video_mode == "gif_palette" then
            table.insert(args, "-loop")
            table.insert(args, "0")
        elseif profile.video_mode == "webp" then
            table.insert(args, "-lossless")
            table.insert(args, "0")
            table.insert(args, "-q:v")
            table.insert(args, "75")
            table.insert(args, "-loop")
            table.insert(args, "0")
        elseif profile.video_mode == "apng" then
            table.insert(args, "-plays")
            table.insert(args, "0")
        elseif profile.video_mode == "vp9" then
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-crf")
                table.insert(args, tostring(opts.video_crf))
                table.insert(args, "-b:v")
                table.insert(args, "0")
            end
            table.insert(args, "-deadline")
            table.insert(args, "good")
            table.insert(args, "-row-mt")
            table.insert(args, "1")
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        elseif profile.video_mode == "qscale" then
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-q:v")
                table.insert(args, profile.video_q or "4")
            end
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        elseif is_vaapi then
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-qp")
                table.insert(args, tostring(opts.vaapi_qp))
            end
        elseif is_nvenc then
            table.insert(args, "-preset")
            table.insert(args, map_nvenc_preset(opts.video_preset))
            table.insert(args, "-rc")
            table.insert(args, "vbr")
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-cq")
                table.insert(args, tostring(opts.video_crf))
                table.insert(args, "-b:v")
                table.insert(args, "0")
            end
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        elseif is_qsv then
            table.insert(args, "-preset")
            table.insert(args, opts.video_preset)
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-global_quality")
                table.insert(args, tostring(opts.video_crf))
            end
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        elseif is_amf then
            if target_v_kbps then
                table.insert(args, "-rc")
                table.insert(args, "vbr_peak")
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-rc")
                table.insert(args, "cqp")
                table.insert(args, "-qp_i")
                table.insert(args, tostring(opts.video_crf))
                table.insert(args, "-qp_p")
                table.insert(args, tostring(opts.video_crf))
            end
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        elseif is_vt then
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                local vt_q = clamp(math.floor(100 - (tonumber(opts.video_crf) or 18) * 1.8 + 0.5), 25, 95)
                table.insert(args, "-q:v")
                table.insert(args, tostring(vt_q))
            end
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        else
            if target_v_kbps then
                append_bitrate_args(target_v_kbps)
            else
                table.insert(args, "-crf")
                table.insert(args, tostring(opts.video_crf))
            end
            table.insert(args, "-preset")
            table.insert(args, opts.video_preset)
            table.insert(args, "-pix_fmt")
            table.insert(args, "yuv420p")
        end
    end

    if any_audio then
        local a_codec = profile.audio_codec or opts.audio_encoder
        table.insert(args, "-c:a")
        table.insert(args, a_codec)
        if profile.audio_mode == "vorbis_q" then
            table.insert(args, "-q:a")
            table.insert(args, profile.audio_q or "5")
        elseif profile.audio_mode ~= "pcm" and a_codec ~= "pcm_s16le" then
            table.insert(args, "-b:a")
            table.insert(args, opts.audio_bitrate)
        end
        if profile.audio_rate then
            table.insert(args, "-ar")
            table.insert(args, tostring(profile.audio_rate))
        end
        if profile.audio_channels then
            table.insert(args, "-ac")
            table.insert(args, tostring(profile.audio_channels))
        end
    end

    -- Preserve subtitle stream only on single untouched-speed segment when subtitle_mode=keep
    local can_keep_subs = (sub_mode == "keep")
        and (not profile.is_image)
        and (#kept == 1)
        and (count_unique_sources(kept) == 1)
        and math.abs(kept[1].speed - 1.0) < 0.0005
    if can_keep_subs then
        local s_tracks = (get_section_source(kept[1]) and get_section_source(kept[1]).sub_tracks) or state.subtitle_tracks
        if #s_tracks > 0 then
            local sub_tr = (kept[1].src_idx == (state.current_src_idx or 1)) and get_selected_sub_track(s_tracks) or s_tracks[1]
            local s_spec = (sub_tr and sub_tr.ff_index) and tostring(sub_tr.ff_index) or string.format("s:%d", (sub_tr and sub_tr.ff_s_idx) or 0)
            table.insert(args, "-map")
            table.insert(args, "0:" .. s_spec .. "?")
            table.insert(args, "-c:s")
            table.insert(args, MP4_FAMILY_EXTS[out_ext] and "mov_text" or "copy")
        else
            table.insert(args, "-sn")
        end
    else
        table.insert(args, "-sn")
    end

    if not profile.is_image then
        table.insert(args, "-max_muxing_queue_size")
        table.insert(args, "4096")
    end
    if profile.movflags then
        table.insert(args, "-movflags")
        table.insert(args, profile.movflags)
    end
    table.insert(args, out_path)

    return args, target_v_kbps and string.format("Filtergraph (%dMB)", tonumber(opts.target_size_mb)) or "Filtergraph"
end

local function save_conf_to_disk()
    -- Sync live UI toggles back into opts before saving
    opts.snap_to_keyframes        = state.snap_keyframes
    opts.skip_excluded_in_preview = state.skip_excluded
    opts.avoid_video_overlap      = state.avoid_overlap
    opts.ripple_mode              = state.ripple_mode
    opts.osd_position             = state.osd_position

    local target = mp.find_config_file("script-opts/trimmer.conf")
    if not target or target == "" then
        target = expand_mpv_path("~~/script-opts/trimmer.conf")
    end
    if not target or target == "" then
        local cfg_dir = expand_mpv_path("~~/")
        if cfg_dir and cfg_dir ~= "" then
            target = utils.join_path(utils.join_path(cfg_dir, "script-opts"), "trimmer.conf")
        end
    end
    if not target or target == "" then
        mp.osd_message("Could not resolve script-opts/trimmer.conf path", 2.0)
        return
    end

    local dir_path = parent_dir(target)
    if dir_path and dir_path ~= "" and not utils.file_info(dir_path) then
        local mkdir_args = IS_WINDOWS
            and { "cmd", "/c", "mkdir", dir_path }
            or { "mkdir", "-p", dir_path }
        mp.command_native({
            name           = "subprocess",
            playback_only  = false,
            capture_stdout = true,
            capture_stderr = true,
            args           = mkdir_args,
        })
    end

    local function yn(v) return v and "yes" or "no" end
    local lines = {
        "# mpv Trimmer Script Options (saved from trimmer.lua)",
        "",
        "# Keybindings",
        "toggle_key=" .. tostring(opts.toggle_key),
        "split_key=" .. tostring(opts.split_key),
        "set_start_key=" .. tostring(opts.set_start_key),
        "set_end_key=" .. tostring(opts.set_end_key),
        "delete_key=" .. tostring(opts.delete_key),
        "play_pause_key=" .. tostring(opts.play_pause_key),
        "step_back_key=" .. tostring(opts.step_back_key),
        "step_fwd_key=" .. tostring(opts.step_fwd_key),
        "prev_section_key=" .. tostring(opts.prev_section_key),
        "next_section_key=" .. tostring(opts.next_section_key),
        "snap_key=" .. tostring(opts.snap_key),
        "loop_key=" .. tostring(opts.loop_key),
        "mute_key=" .. tostring(opts.mute_key),
        "audio_cycle_key=" .. tostring(opts.audio_cycle_key),
        "export_key=" .. tostring(opts.export_key),
        "preview_export_key=" .. tostring(opts.preview_export_key),
        "join_key=" .. tostring(opts.join_key),
        "move_left_key=" .. tostring(opts.move_left_key),
        "move_right_key=" .. tostring(opts.move_right_key),
        "help_key=" .. tostring(opts.help_key),
        "theme_key=" .. tostring(opts.theme_key),
        "speed_key=" .. tostring(opts.speed_key),
        "avoid_overlap_key=" .. tostring(opts.avoid_overlap_key),
        "ripple_key=" .. tostring(opts.ripple_key),
        "export_mode_key=" .. tostring(opts.export_mode_key),
        "osd_pos_key=" .. tostring(opts.osd_pos_key),
        "size_preset_key=" .. tostring(opts.size_preset_key),
        "subtitle_key=" .. tostring(opts.subtitle_key),
        "save_conf_key=" .. tostring(opts.save_conf_key),
        "",
        "# Behavior",
        "min_speed=" .. tostring(opts.min_speed),
        "max_speed=" .. tostring(opts.max_speed),
        "snap_to_keyframes=" .. yn(opts.snap_to_keyframes),
        "snap_threshold_sec=" .. tostring(opts.snap_threshold_sec),
        "skip_excluded_in_preview=" .. yn(opts.skip_excluded_in_preview),
        "avoid_video_overlap=" .. yn(opts.avoid_video_overlap),
        "ripple_mode=" .. yn(opts.ripple_mode),
        "osd_position=" .. tostring(opts.osd_position),
        "min_section_duration=" .. tostring(opts.min_section_duration),
        "wheel_seek_step=" .. tostring(opts.wheel_seek_step),
        "auto_resolve_portable_bins=" .. yn(opts.auto_resolve_portable_bins),
        "preview_after_export=" .. yn(opts.preview_after_export),
        "disable_dblclick_fullscreen=" .. yn(opts.disable_dblclick_fullscreen),
        "",
        "# Output & FFmpeg Encoders",
        "output_dir=" .. tostring(opts.output_dir),
        "output_suffix=" .. tostring(opts.output_suffix),
        "output_format=" .. tostring(opts.output_format),
        "fallback_format=" .. tostring(opts.fallback_format),
        "export_mode=" .. tostring(opts.export_mode),
        "subtitle_mode=" .. tostring(opts.subtitle_mode),
        "target_size_mb=" .. tostring(opts.target_size_mb),
        "video_encoder=" .. tostring(opts.video_encoder),
        "video_crf=" .. tostring(opts.video_crf),
        "video_preset=" .. tostring(opts.video_preset),
        "vaapi_device=" .. tostring(opts.vaapi_device),
        "vaapi_qp=" .. tostring(opts.vaapi_qp),
        "audio_encoder=" .. tostring(opts.audio_encoder),
        "audio_bitrate=" .. tostring(opts.audio_bitrate),
        "",
        "# Visual Theme & Layout",
        "theme=" .. tostring(opts.theme),
        "ui_scale=" .. tostring(opts.ui_scale),
        "font_name=" .. tostring(opts.font_name),
        "debug_layout=" .. yn(opts.debug_layout),
    }

    local f, open_err = io.open(target, "w")
    if not f then
        mp.osd_message("Failed to write trimmer.conf: " .. tostring(open_err or "permission denied"), 2.4)
        return
    end
    f:write(table.concat(lines, "\n") .. "\n")
    f:close()
    mp.osd_message("Saved settings to script-opts/trimmer.conf", 2.0)
end

local render_status_badge -- forward declaration

local function clear_export_status()
    if state.export_clear_timer then
        state.export_clear_timer:kill()
        state.export_clear_timer = nil
    end
    state.export_status = nil
    state.export_message = ""
    status_overlay:remove()
end

local function cancel_export()
    if state.export_running and state.export_cmd then
        mp.abort_async_command(state.export_cmd)
        state.export_cmd = nil
        state.export_running = false
        state.export_status = "error"
        state.export_message = "Export cancelled"
        render_status_badge()
        state.export_clear_timer = mp.add_timeout(4, clear_export_status)
        schedule_render()
    end
end

local function preview_last_export()
    if not state.last_export_path or not file_exists(state.last_export_path) then
        mp.osd_message("No exported file ready to preview", 1.8)
        return
    end
    local args = {
        resolved_bins.ffplay,
        "-autoexit",
        "-window_title", "mpv Trimmer Preview",
        state.last_export_path,
    }
    mp.command_native_async({
        name          = "subprocess",
        playback_only = false,
        detach        = true,
        args          = args,
    }, function(success, _, err)
        if not success then
            msg.warn("ffplay preview failed: " .. tostring(err))
        end
    end)
    mp.osd_message("Opening export in ffplay...", 1.5)
end

local export_ticker = mp.add_periodic_timer(0.25, function()
    if state.export_running then
        render_status_badge()
    end
end)
export_ticker:stop()

local function run_export()
    if state.export_running then
        mp.osd_message("An export is already in progress", 2)
        return
    end
    if not state.filepath or state.filepath == "" then
        state.filepath = resolve_media_path()
    end
    if not state.filepath or state.filepath == "" or is_uri(state.filepath) then
        mp.osd_message("No local media file to export", 2)
        return
    end

    local kept = get_kept_sections()
    if #kept == 0 then
        mp.osd_message("No kept sections to export (all sections excluded)", 2.5)
        return
    end

    if state.export_clear_timer then
        state.export_clear_timer:kill()
        state.export_clear_timer = nil
    end

    local out_path, src_ext, out_ext = build_unique_output_path()

    local function launch_attempt(force_reencode)
        local args, mode_label = build_export_command(kept, out_path, src_ext, out_ext, force_reencode)

        state.export_running    = true
        if not force_reencode then
            state.export_start_wall = mp.get_time()
        end
        state.export_mode       = force_reencode and "Filtergraph (Auto-Fallback)" or mode_label
        state.export_out_path   = out_path
        state.export_status     = "running"
        state.export_message    = force_reencode
            and "Copy unsupported · Re-encoding..."
            or string.format("Exporting (%s)...", mode_label)

        msg.info("Running FFmpeg export: " .. table.concat(args, " "))
        export_ticker:resume()
        render_status_badge()
        schedule_render()

        state.export_cmd = mp.command_native_async({
            name           = "subprocess",
            playback_only  = false,
            capture_stdout = true,
            capture_stderr = true,
            args           = args,
        }, function(success, result, err)
            state.export_cmd = nil

            -- If user clicked Cancel, export_running is already false
            if not state.export_running then
                export_ticker:stop()
                return
            end

            if success and result and result.status == 0 then
                export_ticker:stop()
                state.export_running   = false
                state.last_export_path = out_path
                state.export_status    = "success"
                local elapsed = mp.get_time() - state.export_start_wall
                local done_mode = force_reencode and "Safe Re-encode" or mode_label
                state.export_message   = string.format("Export Complete (%s · %.1fs)", done_mode, elapsed)
                msg.info("Export succeeded: " .. out_path)
                if opts.preview_after_export then
                    preview_last_export()
                end
                state.export_clear_timer = mp.add_timeout(8, clear_export_status)
                render_status_badge()
                schedule_render()
                return
            end

            -- Automatic fallback from Lossless Copy -> Container-Matched Filtergraph
            local can_retry = (not force_reencode)
                and mode_label == "Lossless Copy"
                and string.lower(tostring(opts.export_mode or "auto")) ~= "copy"
            if can_retry then
                msg.warn("Lossless copy failed on this format; retrying with Filtergraph re-encode...")
                pcall(os.remove, out_path)
                launch_attempt(true)
                return
            end

            export_ticker:stop()
            state.export_running = false
            state.export_status  = "error"
            pcall(os.remove, out_path)
            local detail = err or (result and result.stderr and result.stderr:match("[^\r\n]+$")) or "ffmpeg failed"
            state.export_message = "Export Failed: " .. truncate_text(detail, 46)
            msg.error("FFmpeg export failed:\n" .. tostring(result and result.stderr or err))
            state.export_clear_timer = mp.add_timeout(10, clear_export_status)
            render_status_badge()
            schedule_render()
        end)
    end

    launch_attempt(false)
end

--------------------------------------------------------------------------------
-- 9. Modular ASS Drawing & Hit-Box Helpers
--------------------------------------------------------------------------------
local function format_clip(clip)
    if not clip then return "" end
    local rs = state.render_scale or 1.0
    return string.format(
        "\\clip(%d,%d,%d,%d)",
        math.floor(clip[1] * rs + 0.5),
        math.floor(clip[2] * rs + 0.5),
        math.floor(clip[3] * rs + 0.5),
        math.floor(clip[4] * rs + 0.5)
    )
end

local function draw_rect(ass, x, y, w, h, fill, alpha, radius, border_color, border_w, clip)
    if w <= 0 or h <= 0 then return end
    local rs = state.render_scale or 1.0
    ass:new_event()
    ass:pos(0, 0)
    local bw = (border_w or 0) * rs
    local bc = border_color or opts.panel_border
    local ba = bw > 0 and "00" or "FF"
    ass:append(string.format(
        "{%s\\an7\\bord%.2f\\shad0\\1c&H%s&\\1a&H%s&\\3c&H%s&\\3a&H%s&}",
        format_clip(clip), bw, fill or opts.panel_bg, alpha or "00", bc, ba
    ))
    ass:draw_start()
    local r = radius and math.min(radius, w / 2, h / 2) or 0
    if r > 0.25 then
        ass:round_rect_cw(x * rs, y * rs, (x + w) * rs, (y + h) * rs, r * rs)
    else
        ass:rect_cw(x * rs, y * rs, (x + w) * rs, (y + h) * rs)
    end
    ass:draw_stop()
end

local function draw_circle(ass, cx, cy, r, fill, alpha, border_color, border_w, clip)
    if r <= 0 then return end
    local rs = state.render_scale or 1.0
    local cx_r = cx * rs
    local cy_r = cy * rs
    local rr   = r * rs
    local k    = 0.5522847 * rr
    ass:new_event()
    ass:pos(0, 0)
    local bw = (border_w or 0) * rs
    local bc = border_color or opts.panel_bg
    local ba = bw > 0 and "00" or "FF"
    ass:append(string.format(
        "{%s\\an7\\bord%.2f\\shad0\\1c&H%s&\\1a&H%s&\\3c&H%s&\\3a&H%s&}",
        format_clip(clip), bw, fill or opts.playhead_color, alpha or "00", bc, ba
    ))
    ass:append(string.format(
        "{\\p1}m %.2f %.2f b %.2f %.2f %.2f %.2f %.2f %.2f b %.2f %.2f %.2f %.2f %.2f %.2f b %.2f %.2f %.2f %.2f %.2f %.2f b %.2f %.2f %.2f %.2f %.2f %.2f{\\p0}",
        cx_r, cy_r - rr,
        cx_r + k, cy_r - rr, cx_r + rr, cy_r - k, cx_r + rr, cy_r,
        cx_r + rr, cy_r + k, cx_r + k, cy_r + rr, cx_r, cy_r + rr,
        cx_r - k, cy_r + rr, cx_r - rr, cy_r + k, cx_r - rr, cy_r,
        cx_r - rr, cy_r - k, cx_r - k, cy_r - rr, cx_r, cy_r - rr
    ))
end

local function draw_text(ass, x, y, text, size, color, align, bold, alpha, clip)
    local rs = state.render_scale or 1.0
    ass:new_event()
    ass:pos(x * rs, y * rs)
    local fs = math.max(7, math.floor(((size or 14) * rs) + 0.5))
    ass:append(string.format(
        "{%s\\an%d\\q2\\fn%s\\fs%d\\b%d\\bord0\\shad0\\1c&H%s&\\1a&H%s&}%s",
        format_clip(clip),
        align or 7,
        opts.font_name,
        fs,
        bold and 1 or 0,
        color or opts.text_color,
        alpha or "00",
        ass_escape(text)
    ))
end

local function push_layout_box(kind, id, x, y, w, h, parent_id)
    table.insert(state.layout_boxes, {
        kind   = kind,
        id     = id,
        x      = x,
        y      = y,
        w      = w,
        h      = h,
        parent = parent_id,
    })
end

local function boxes_overlap(a, b)
    return a.x < (b.x + b.w - 0.05)
        and (a.x + a.w - 0.05) > b.x
        and a.y < (b.y + b.h - 0.05)
        and (a.y + a.h - 0.05) > b.y
end

local function verify_layout_invariants(boxes, L)
    if not opts.debug_layout then return true end
    for i = 1, #boxes do
        local a = boxes[i]
        for j = i + 1, #boxes do
            local b = boxes[j]
            local is_family = (a.parent and a.parent == b.id) or (b.parent and b.parent == a.id)
            if not is_family and boxes_overlap(a, b) then
                local err = string.format(
                    "Layout invariant violation: %s (%s) overlaps %s (%s)",
                    a.id, a.kind, b.id, b.kind
                )
                msg.error(err)
                assert(false, err)
                return false
            end
        end
    end
    return true
end

local function register_hitbox(id, x, y, w, h, on_click)
    table.insert(state.hitboxes, {
        id       = id,
        x        = x,
        y        = y,
        w        = w,
        h        = h,
        on_click = on_click,
    })
end

local function draw_button(ass, id, x, y, w, h, label, cfg)
    cfg = cfg or {}
    local hovered = (not cfg.disabled) and point_in_rect(state.mouse_x, state.mouse_y, x, y, w, h)
    local fill = opts.panel_bg
    local fill_alpha = "00"
    local text_col = opts.text_color
    local text_alpha = "10"
    local border_col = opts.seg_excluded_color
    local border_w = 1
    local is_bold = cfg.bold or false

    if cfg.disabled then
        fill = opts.seg_excluded_color
        fill_alpha = "00"
        text_col = opts.text_color
        text_alpha = "80"
        border_w = 0
    elseif cfg.variant == "danger" then
        fill = hovered and (opts.danger_hover or opts.btn_danger) or opts.btn_danger
        text_col = "FFFFFF"
        text_alpha = "00"
        border_w = 0
        is_bold = true
    elseif cfg.variant == "primary" then
        fill = opts.accent_color
        text_col = opts.active_text_color or opts.panel_bg
        text_alpha = "10"
        border_w = 0
        is_bold = true
    elseif cfg.active then
        fill = opts.accent_color
        text_col = opts.active_text_color or opts.panel_bg
        text_alpha = "10"
        border_w = 0
    elseif hovered then
        fill = opts.panel_bg
        border_col = opts.accent_color
        border_w = 1
    end

    local fs = cfg.font_size or 13
    local fitted_lbl = truncate_ellipsis_px(label, math.max(8, w - 8), fs)
    draw_rect(ass, x, y, w, h, fill, fill_alpha, 4, border_col, border_w)
    draw_text(ass, x + w / 2, y + h / 2, fitted_lbl, fs, text_col, 5, is_bold, text_alpha, { x, y, x + w, y + h })

    if cfg.track_box ~= false then
        push_layout_box("button", id, x, y, w, h, "zone_actions")
    end
    if not cfg.disabled and cfg.on_click then
        register_hitbox(id, x, y, w, h, cfg.on_click)
    end
end

local function layout_button_row(ass, items, start_x, y, total_w, h, gap, font_size)
    local count = #items
    if count == 0 then return end
    local total_weight = 0
    for _, item in ipairs(items) do
        total_weight = total_weight + (item.weight or 1)
    end
    local avail_w = math.max(count * 12, total_w - gap * (count - 1))
    local cur_x = start_x
    for i, item in ipairs(items) do
        local w
        if i == count then
            w = math.max(12, (start_x + total_w) - cur_x)
        else
            w = math.max(12, math.floor(avail_w * ((item.weight or 1) / total_weight) + 0.5))
        end
        draw_button(ass, item.id, cur_x, y, w, h, item.label, {
            active       = item.active,
            disabled     = item.disabled,
            variant      = item.variant,
            bold         = item.bold,
            font_size    = item.font_size or font_size,
            on_click     = item.on_click,
            track_box    = false,
        })
        cur_x = cur_x + w + gap
    end
end

local function layout_button_grid_row(ass, items, start_x, y, btn_w, btn_h, gap, cols, font_size)
    local col = 1
    for _, item in ipairs(items) do
        if col > cols then break end
        local span = item.fill_row and (cols - col + 1) or math.max(1, math.min(cols - col + 1, item.span or 1))
        local bx = start_x + (col - 1) * (btn_w + gap)
        local bw = span * btn_w + (span - 1) * gap
        draw_button(ass, item.id, bx, y, bw, btn_h, item.label, {
            active    = item.active,
            disabled  = item.disabled,
            variant   = item.variant,
            bold      = item.bold,
            font_size = item.font_size or font_size,
            on_click  = item.on_click,
            track_box = true,
        })
        col = col + span
    end
end

local function draw_excluded_hatch(ass, x, y, w, h, clip)
    if w < 3 or h < 4 then return end
    local rs = state.render_scale or 1.0
    local step = 10
    local x1 = x
    local y1 = y
    local x2 = x + w
    local y2 = y + h
    local parts = {}
    for d = -h, w + h, step do
        local sx = x1 + d
        local sy = y2
        local ex = x1 + d + h
        local ey = y1
        table.insert(parts, string.format(
            "m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f",
            sx * rs, sy * rs, (sx + 1.6) * rs, sy * rs, (ex + 1.6) * rs, ey * rs, ex * rs, ey * rs
        ))
    end
    if #parts == 0 then return end
    ass:new_event()
    ass:pos(0, 0)
    ass:append(string.format(
        "{%s\\an7\\bord0\\shad0\\1c&H%s&\\1a&H60&}{\\p1}%s{\\p0}",
        format_clip(clip or { x1, y1, x2, y2 }),
        opts.btn_danger,
        table.concat(parts, " ")
    ))
end

--------------------------------------------------------------------------------
-- 10. Persistent OSD Export Status Badge Renderer (Bottom-Right, Height = btn_h)
--------------------------------------------------------------------------------
local function get_status_badge_payload()
    if not state.export_status then return nil end
    local accent = opts.accent_color
    if state.export_status == "success" then
        accent = opts.btn_success
    elseif state.export_status == "error" then
        accent = opts.btn_danger
    end
    local headline = state.export_message
    if state.export_status == "running" then
        local elapsed = mp.get_time() - state.export_start_wall
        headline = string.format("Exporting (%s) · %.1fs", state.export_mode, elapsed)
    end
    return headline, accent
end

render_status_badge = function()
    if not state.export_status or state.active then
        status_overlay:remove()
        return
    end

    local L = compute_layout()
    local cw, ch = state.canvas_w, state.canvas_h
    status_overlay.res_x = state.ass_res_x or cw
    status_overlay.res_y = state.ass_res_y or ch

    local headline, accent = get_status_badge_payload()
    local margin = L.btn_gap
    local bh = L.btn_h
    local bw = math.min(math.max(200, math.floor(L.panel_w * 0.42)), cw - margin * 2)
    local bx = cw - bw - margin
    local by = ch - bh - margin
    local fs = math.max(9, L.font_sz - 4)

    local ass = assdraw.ass_new()
    draw_rect(ass, bx, by, bw, bh, opts.panel_bg, "10", 4, accent, 1)
    draw_text(
        ass,
        bx + bw - 8,
        by + bh / 2,
        truncate_ellipsis_px(headline, math.max(24, bw - 16), fs),
        fs,
        accent,
        6,
        true,
        "10",
        { bx, by, bx + bw, by + bh }
    )

    status_overlay.data = ass.text
    status_overlay:update()
end

--------------------------------------------------------------------------------
-- 10B. In-OSD Responsive Help & Reference Page
--------------------------------------------------------------------------------
local function truncate_right(str, max_len)
    if not str then return "" end
    if max_len < 5 then max_len = 5 end
    if #str <= max_len then return str end
    return string.sub(str, 1, max_len - 3) .. "..."
end

local function close_help()
    if not state.help_open then return end
    state.help_open = false
    state.help_bounds = nil
    schedule_render()
end

local function toggle_help()
    state.help_open = not state.help_open
    state.dragging = nil
    if not state.help_open then
        state.help_bounds = nil
    end
    schedule_render()
end

local function set_help_tab(tab_idx)
    state.help_tab = clamp(tab_idx, 1, 2)
    schedule_render()
end

local function cycle_theme()
    local cur = string.lower(tostring(opts.theme or "amber"))
    local next_idx = 1
    for i, name in ipairs(THEME_ORDER) do
        if name == cur then
            next_idx = (i % #THEME_ORDER) + 1
            break
        end
    end
    local next_name = THEME_ORDER[next_idx]
    apply_theme_preset(next_name, false)
    local preset = THEMES[next_name]
    mp.osd_message("Trimmer theme: " .. (preset and preset.label or next_name), 1.4)
    if state.export_status then
        render_status_badge()
    end
    schedule_render()
end

local function draw_help_shortcuts_col(ass, x, y, w, h, show_heading)
    local rows = {
        { opts.toggle_key .. " / Esc",                                "Toggle editor / close help" },
        { opts.help_key .. " / ? / F1",                               "Open or close help (1/2/Tab tabs)" },
        { opts.theme_key .. " / " .. opts.avoid_overlap_key .. " / " .. opts.osd_pos_key, "Theme / No-Overlap / Dock Top-Bottom" },
        { opts.play_pause_key .. " / " .. opts.step_back_key .. "/" .. opts.step_fwd_key, "Play-Pause / -1f +1f frame step" },
        { "Shift/Ctrl+" .. opts.step_back_key .. "/" .. opts.step_fwd_key, "Precision step +-1ms / +-10ms" },
        { opts.prev_section_key .. "/" .. opts.next_section_key .. " · " .. opts.move_left_key, "Select section / Move left-right" },
        { opts.set_start_key .. " / " .. opts.set_end_key .. " · " .. opts.split_key, "Set In / Out / Split at playhead" },
        { opts.delete_key .. " / Shift+" .. opts.delete_key,         "Cut-Drop / Force Ripple Delete" },
        { opts.ripple_key .. " / Ctrl+z / Ctrl+y",                    "Ripple mode / Undo / Redo" },
        { "= / - / 0 / Alt+Wheel",                                    "Zoom timeline in, out, reset 1.0x" },
        { opts.join_key .. " / " .. opts.speed_key,                   "+Combine video / Type speed (0-9,.)" },
        { opts.audio_cycle_key .. " / " .. opts.mute_key .. " / " .. opts.loop_key, "Audio track / Mute / Loop section" },
        { opts.snap_key .. " / " .. opts.export_mode_key,             "Keyframe Snap / Cycle Export mode" },
        { opts.size_preset_key .. " / " .. opts.subtitle_key,         "Size cap (MB) / Subs (drop/keep/burn)" },
        { opts.export_key .. " / " .. opts.preview_export_key,        "Export video / Preview in ffplay" },
        { opts.save_conf_key,                                         "Save settings to trimmer.conf" },
    }

    local cur_y = y
    local avail_h = h
    if show_heading then
        local head_h = math.max(18, math.min(24, math.floor(h * 0.08)))
        draw_text(ass, x, cur_y + head_h / 2, "Shortcuts & Precision Keys", clamp(math.floor(head_h * 0.62), 11, 13), opts.accent_color, 4, true)
        cur_y = cur_y + head_h + 2
        avail_h = math.max(40, h - head_h - 2)
    end

    local row_h = avail_h / #rows
    local fs = clamp(math.floor(row_h * 0.54), 9, 13)
    local key_fs = clamp(fs - 1, 9, 12)
    local key_w = clamp(math.floor(w * 0.36), 80, 146)
    local key_max_chars = math.max(8, math.floor((key_w - 4) / (key_fs * 0.58)))
    local desc_x = x + key_w + 8
    local desc_max_chars = math.max(12, math.floor((w - key_w - 12) / (fs * 0.58)))

    for i, item in ipairs(rows) do
        local ry = cur_y + (i - 1) * row_h
        local cy = ry + row_h / 2
        if i > 1 then
            draw_rect(ass, x, ry, w, 1, opts.panel_border, "B5", 0, nil, 0)
        end
        draw_text(ass, x, cy, truncate_right(item[1], key_max_chars), key_fs, opts.accent_color, 4, true)
        draw_text(ass, desc_x, cy, truncate_right(item[2], desc_max_chars), fs, opts.text_color, 4, false)
    end
end

local function draw_help_guide_col(ass, x, y, w, h)
    local bin_f = resolved_bins.ffmpeg_local and "Portable" or "PATH"
    local bin_p = resolved_bins.ffprobe_local and "Portable" or "PATH"
    local bin_y = resolved_bins.ffplay_local and "Portable" or "PATH"
    local out_desc = (opts.output_dir ~= "" and opts.output_dir) or ("Source folder (*" .. opts.output_suffix .. ")")
    local kf_info = state.kf_probing and "Scanning..." or (#state.keyframes .. " keyframes loaded")
    local out_fmt = (opts.output_format ~= "" and opts.output_format) or ("source / " .. opts.fallback_format)
    local is_vaapi = string.find(tostring(opts.video_encoder or ""), "vaapi") ~= nil
    local q_str = is_vaapi and string.format("QP %s", tostring(opts.vaapi_qp)) or string.format("CRF %s · %s", tostring(opts.video_crf), tostring(opts.video_preset))
    local cap_str = ((tonumber(opts.target_size_mb) or 0) > 0) and string.format("%d MB cap", tonumber(opts.target_size_mb)) or "Unlimited (CRF/QP)"
    local beh_str = string.format(
        "Ripple:%s · Dock:%s · Zoom:%.1fx",
        state.ripple_mode and "ON" or "OFF",
        state.osd_position == "top" and "Top" or "Bot",
        state.tl_zoom or 1.0
    )

    local entries = {
        { heading = "Mouse & Drag Handles" },
        { label = "Header Bar",     text = "Drag top header bar to reposition OSD" },
        { label = "Wheel / Alt",    text = string.format("Seek %.1fs · Shift=1f · Ctrl=1ms · Alt=Zoom", opts.wheel_seek_step) },
        { label = "Block / Edge",   text = "Drag body to reorder · Edge to trim" },
        { heading = "Hidden Config Options (trimmer.conf)" },
        { label = "Export / Size",  text = string.format("%s · %s · %s", opts.export_mode, cap_str, out_fmt) },
        { label = "Video Encode",   text = string.format("%s · %s", opts.video_encoder, q_str) },
        { label = "Audio / Subs",   text = string.format("%s @ %s · Subs: %s", opts.audio_encoder, opts.audio_bitrate, opts.subtitle_mode) },
        { label = "Precision/UI",   text = string.format("Min %.3fs · Snap %.2fs · Scale %.1fx", opts.min_section_duration, opts.snap_threshold_sec, opts.ui_scale) },
        { label = "Active Modes",   text = beh_str },
        { heading = "Environment & Paths" },
        { label = "Live Preview",   text = string.format("SkipCuts:%s · NoOvlp:%s · %d Undo", state.skip_excluded and "ON" or "OFF", state.avoid_overlap and "ON" or "OFF", #state.undo_stack) },
        { label = "ffmpeg / Clips", text = bin_f .. " · " .. #state.sources .. " clip(s) loaded" },
        { label = "ffprobe/play",   text = bin_p .. " / " .. bin_y .. " · " .. kf_info },
        { label = "Output",         text = out_desc },
    }

    local row_h = h / #entries
    local fs = clamp(math.floor(row_h * 0.54), 9, 13)
    local head_fs = clamp(fs, 10, 13)
    local lbl_w = clamp(math.floor(w * 0.30), 72, 120)
    local lbl_max_chars = math.max(8, math.floor((lbl_w - 6) / (fs * 0.58)))
    local val_x = x + lbl_w + 8
    local val_max_chars = math.max(12, math.floor((w - lbl_w - 12) / (fs * 0.56)))

    for i, item in ipairs(entries) do
        local ry = y + (i - 1) * row_h
        local cy = ry + row_h / 2
        if item.heading then
            if i > 1 then
                draw_rect(ass, x, ry + 1, w, 1, opts.panel_border, "65", 0, nil, 0)
            end
            draw_text(ass, x, cy + 1, item.heading, head_fs, opts.accent_color, 4, true)
        else
            draw_text(ass, x, cy, truncate_right(item.label, lbl_max_chars), fs, opts.text_color, 4, true)
            draw_text(ass, val_x, cy, truncate_right(item.text, val_max_chars), fs, opts.text_muted, 4, false)
        end
    end
end

local function draw_help_page(ass)
    -- Clear dock hitboxes so clicks never leak through to the timeline or buttons behind Help
    state.hitboxes = {}

    local cw = state.canvas_w
    local ch = state.canvas_h
    local pad_outer = cw < 480 and 8 or (cw < 720 and 12 or 18)
    local mw = math.min(900, math.max(160, cw - pad_outer * 2))
    local mh = math.min(498, math.max(120, ch - pad_outer * 2))
    mw = math.min(mw, math.max(120, cw - 8))
    mh = math.min(mh, math.max(100, ch - 8))
    local mx = math.floor((cw - mw) / 2)
    local my = math.floor((ch - mh) / 2)

    state.help_bounds = { x = mx, y = my, w = mw, h = mh }

    -- Full-screen dim scrim + centered Help modal card
    draw_rect(ass, 0, 0, cw, ch, "080604", "40", 0, nil, 0)
    draw_rect(ass, mx, my, mw, mh, opts.panel_bg, "0A", 8, opts.panel_border, 1.2)

    local two_col   = (mw >= 640 and mh >= 350)
    local inner_pad = mw < 420 and 10 or 16
    local header_h  = mh < 230 and 26 or (mh < 340 and 30 or 38)
    local title_fs  = mh < 230 and 12 or (mw < 460 and 13 or 16)
    local close_w   = mw < 420 and 48 or 86
    local close_h   = math.max(18, header_h - 10)
    local close_x   = mx + mw - inner_pad - close_w
    local close_y   = my + math.floor((header_h - close_h) / 2)

    local title_text = mw < 440 and "Trimmer Help" or "mpv Trimmer — Help & Reference"
    draw_text(ass, mx + inner_pad, my + header_h / 2, title_text, title_fs, opts.accent_color, 4, true)
    if mw >= 320 then
        local cur_theme = THEMES[opts.theme]
        local th_label = mw < 480 and ("Theme: " .. (cur_theme and cur_theme.short or opts.theme)) or ("Theme: " .. (cur_theme and cur_theme.label or opts.theme))
        local th_w = mw < 480 and 80 or 126
        local th_x = close_x - 6 - th_w
        draw_button(ass, "help_theme", th_x, close_y, th_w, close_h, th_label, {
            font_size = mh < 230 and 10 or 11,
            on_click  = cycle_theme,
        })
    end
    draw_button(ass, "help_close", close_x, close_y, close_w, close_h, mw < 420 and "Close" or "Close (Esc)", {
        font_size = mh < 230 and 10 or 11,
        on_click  = close_help,
    })

    -- Header divider
    draw_rect(ass, mx + inner_pad, my + header_h, mw - inner_pad * 2, 1, opts.panel_border, "40", 0, nil, 0)

    local body_y = my + header_h + 8
    if not two_col then
        -- Compact/mini tabbed switcher so all content stays readable on tiny or portrait windows
        local tab_h = mh < 230 and 22 or 26
        local tab_y = my + header_h + 5
        local tab_fs = mh < 230 and 10 or 12
        layout_button_row(ass, {
            { id = "help_tab_1", label = "1. Shortcuts",       weight = 1, active = state.help_tab == 1, on_click = function() set_help_tab(1) end },
            { id = "help_tab_2", label = "2. Options & Guide", weight = 1, active = state.help_tab == 2, on_click = function() set_help_tab(2) end },
        }, mx + inner_pad, tab_y, mw - inner_pad * 2, tab_h, 6, tab_fs)
        body_y = tab_y + tab_h + 6
    end

    local footer_h = mh >= 230 and (mh < 320 and 20 or 24) or 0
    local body_bottom = my + mh - footer_h - 6
    local body_h = math.max(56, body_bottom - body_y)
    local content_w = mw - inner_pad * 2

    if two_col then
        local col_gap = 20
        local col_w = math.floor((content_w - col_gap) / 2)
        local left_x = mx + inner_pad
        local right_x = left_x + col_w + col_gap
        draw_help_shortcuts_col(ass, left_x, body_y, col_w, body_h, true)
        draw_rect(ass, left_x + col_w + math.floor(col_gap / 2), body_y, 1, body_h, opts.panel_border, "55", 0, nil, 0)
        draw_help_guide_col(ass, right_x, body_y, col_w, body_h)
    else
        if state.help_tab == 1 then
            draw_help_shortcuts_col(ass, mx + inner_pad, body_y, content_w, body_h, false)
        else
            draw_help_guide_col(ass, mx + inner_pad, body_y, content_w, body_h)
        end
    end

    if footer_h > 0 then
        local fy = my + mh - footer_h
        draw_rect(ass, mx + inner_pad, fy, content_w, 1, opts.panel_border, "50", 0, nil, 0)
        local footer_fs = mh < 320 and 10 or 11
        local footer_msg = two_col
            and "Press Esc, h, ? or click outside to close  ·  Customize all hidden options in script-opts/trimmer.conf"
            or "Esc / h / click outside to close  ·  1 / 2 switch tab"
        local max_c = math.max(18, math.floor(content_w / (footer_fs * 0.56)))
        draw_text(ass, mx + mw / 2, fy + footer_h / 2, truncate_right(footer_msg, max_c), footer_fs, opts.text_muted, 5, false)
    end
end

local function draw_osd_picker(ass)
    local cw = state.canvas_w
    local ch = state.canvas_h
    local L  = LAYOUT

    local mw = clamp(cw - 32, 260, 640)
    local top_pad = 12
    local bot_limit = math.max(210, L.panel_y - 10)
    if bot_limit < 220 then bot_limit = ch - 12 end
    local mh = clamp(bot_limit - top_pad, 200, 410)
    local mx = math.floor((cw - mw) / 2)
    local my = math.max(8, math.floor((bot_limit - mh) / 2))

    state.osd_picker_bounds = { x = mx, y = my, w = mw, h = mh }

    draw_rect(ass, 0, 0, cw, ch, "000000", "52", 0, nil, 0)
    draw_rect(ass, mx, my, mw, mh, opts.panel_bg, "06", 8, opts.panel_border, 1.2)

    local pad = mw < 380 and 12 or 18
    local content_w = mw - pad * 2
    local hdr_h = 46
    local ftr_h = 38

    draw_text(ass, mx + pad, my + 12, "Combine Video — Select File", mw < 380 and 13 or 15, opts.accent_color, 7, true)
    local dir_chars = math.max(18, math.floor((content_w - 76) / 6.2))
    draw_text(ass, mx + pad, my + 31, truncate_text(state.osd_picker_dir, dir_chars), 10, opts.text_muted, 7, false)

    draw_button(ass, "picker_close", mx + mw - pad - 68, my + 10, 68, 26, "Close (Esc)", {
        font_size = 11,
        on_click  = close_osd_picker,
    })

    draw_rect(ass, mx + pad, my + hdr_h, content_w, 1, opts.panel_border, "55", 0, nil, 0)

    local list_y = my + hdr_h + 6
    local list_h = mh - hdr_h - ftr_h - 12
    local row_h  = 24
    local vis    = math.max(4, math.floor(list_h / row_h))
    local entries = state.osd_picker_entries or {}
    local total = #entries

    if state.osd_picker_cursor < state.osd_picker_scroll then
        state.osd_picker_scroll = state.osd_picker_cursor
    elseif state.osd_picker_cursor >= state.osd_picker_scroll + vis then
        state.osd_picker_scroll = state.osd_picker_cursor - vis + 1
    end
    state.osd_picker_scroll = clamp(state.osd_picker_scroll, 1, math.max(1, total - vis + 1))

    if total == 0 then
        draw_text(ass, mx + mw / 2, list_y + list_h / 2, "No video files or subfolders found here", 12, opts.text_muted, 5, false)
    else
        local max_name = math.max(18, math.floor((content_w - 40) / 6.8))
        for row_i = 0, vis - 1 do
            local idx = state.osd_picker_scroll + row_i
            local ent = entries[idx]
            if not ent then break end
            local ry = list_y + row_i * row_h
            local is_sel = (idx == state.osd_picker_cursor)
            local hovered = point_in_rect(state.mouse_x, state.mouse_y, mx + pad, ry, content_w, row_h - 2)
            local bg = is_sel and opts.accent_color or (hovered and opts.btn_hover or opts.panel_bg)
            local fg = is_sel and opts.active_text_color or (ent.is_dir and opts.accent_color or opts.text_color)
            if is_sel or hovered then
                draw_rect(ass, mx + pad, ry, content_w, row_h - 2, bg, is_sel and "12" or "25", 4, is_sel and opts.accent_color or opts.panel_border, is_sel and 1 or 0)
            elseif row_i > 0 then
                draw_rect(ass, mx + pad, ry, content_w, 1, opts.panel_border, "B5", 0, nil, 0)
            end
            local label = ent.is_dir and ("Folder / " .. truncate_right(ent.name, max_name)) or truncate_right(ent.name, max_name)
            draw_text(ass, mx + pad + 8, ry + (row_h - 2) / 2, label, 11, fg, 4, is_sel or ent.is_dir)
            register_hitbox("picker_item_" .. idx, mx + pad, ry, content_w, row_h - 2, function()
                state.osd_picker_cursor = idx
                activate_osd_picker_entry(ent)
            end)
        end
    end

    local fy = my + mh - ftr_h
    draw_rect(ass, mx + pad, fy, content_w, 1, opts.panel_border, "50", 0, nil, 0)
    draw_button(ass, "picker_up", mx + pad, fy + 6, 62, 24, "Up (..)", {
        font_size = 10,
        disabled  = not parent_dir(state.osd_picker_dir),
        on_click  = function()
            local p = parent_dir(state.osd_picker_dir)
            if p then load_osd_picker_dir(p); schedule_render() end
        end,
    })
    draw_button(ass, "picker_pgup", mx + pad + 68, fy + 6, 52, 24, "Prev", {
        font_size = 10,
        disabled  = state.osd_picker_scroll <= 1,
        on_click  = function() move_osd_picker_cursor(-math.max(1, vis - 1)) end,
    })
    draw_button(ass, "picker_pgdn", mx + pad + 126, fy + 6, 52, 24, "Next", {
        font_size = 10,
        disabled  = (state.osd_picker_scroll + vis - 1) >= total,
        on_click  = function() move_osd_picker_cursor(math.max(1, vis - 1)) end,
    })
    local hint_x = mx + pad + 186
    local hint_w = math.max(40, (mx + mw - pad) - hint_x)
    local hint_max = math.max(12, math.floor(hint_w / 5.8))
    draw_text(ass, mx + mw - pad, fy + 18, truncate_right("Click file or UP/DOWN + Enter", hint_max), 10, opts.text_muted, 6, false)
end

--------------------------------------------------------------------------------
-- 11. Main Editor OSD Renderer (Strict 5-Zone Fixed Layout Spec 2.1)
--------------------------------------------------------------------------------
local function render_ui()
    render_scheduled = false
    if not state.active then
        main_overlay:remove()
        return
    end

    local L = compute_layout()
    sync_video_margin(false)
    main_overlay.res_x = state.ass_res_x or state.canvas_w
    main_overlay.res_y = state.ass_res_y or state.canvas_h

    state.hitboxes     = {}
    state.layout_boxes = {}
    local ass = assdraw.ass_new()
    local tier = L.tier
    local font_sz = L.font_sz

    -- Outer dock panel
    draw_rect(ass, L.panel_x, L.panel_y, L.panel_w, L.panel_h, opts.panel_bg, opts.panel_alpha, 8, opts.panel_border, 1.2)

    local sec = get_active_section()
    local kept = get_kept_sections()
    local fast_copy = can_use_fast_copy(kept)
    local slots, total_tl_dur = get_timeline_slots()
    local disp_dur = (total_tl_dur > 0) and total_tl_dur or math.max(0, state.duration or 0)
    local vs, ve, vis_dur = get_view_window(disp_dur)
    local multi_clips = (#state.sources > 1)
    local cur_src_idx = state.current_src_idx or 1
    local export_mode_full = (#kept == 0) and "No Kept" or (fast_copy and "Copy" or "Filtergraph")
    local export_mode_short = (#kept == 0) and "None" or (fast_copy and "Copy" or "Filter")

    ----------------------------------------------------------------------------
    -- Zone 1: Header Zone (height H_header = 40 / 34 / 28, also acts as drag handle)
    ----------------------------------------------------------------------------
    local header_y = L.row_info_y
    local header_h = L.info_h
    push_layout_box("zone", "zone_header", L.track_x, header_y, L.track_w, header_h, nil)

    local info_cy = header_y + math.floor(header_h / 2)
    local right_col_w = L.right_col_w
    local left_max_w = math.max(40, L.track_w - right_col_w - 16)

    -- Subtle drag-grip dots inside outer left gutter (never collides with header layout boxes)
    if (L.track_x - L.panel_x) >= 10 then
        local gx = L.panel_x + math.floor((L.track_x - L.panel_x) / 2) - 2
        for di = -1, 1 do
            draw_rect(ass, gx, info_cy + di * 4 - 1, 2, 2, opts.text_muted, "70", 0, nil, 0)
            draw_rect(ass, gx + 3, info_cy + di * 4 - 1, 2, 2, opts.text_muted, "70", 0, nil, 0)
        end
    end

    local info_left = "No media loaded"
    if sec then
        local status_lbl = sec.excluded and "CUT" or "KEEP"
        local clip_tag   = multi_clips and string.format("V%d · ", sec.src_idx or 1) or ""
        local orig_dur   = math.max(0, sec.end_time - sec.start_time)
        local adj_dur    = orig_dur / sec.speed
        if tier == "full" then
            info_left = string.format(
                "%sSection %d/%d · %s · %s–%s · Orig %s · Adj %s · %s",
                clip_tag,
                state.active_section,
                #state.sections,
                status_lbl,
                format_time(sec.start_time, true),
                format_time(sec.end_time, true),
                format_time(orig_dur, true),
                format_time(adj_dur, true),
                format_speed(sec.speed)
            )
        else
            info_left = string.format(
                "%sSection %d/%d · %s · %s–%s · %s",
                clip_tag,
                state.active_section,
                #state.sections,
                status_lbl,
                format_time(sec.start_time, true),
                format_time(sec.end_time, true),
                format_speed(sec.speed)
            )
        end
    end

    local kf_info = state.kf_probing and "KF..." or string.format("%d KF", #state.keyframes)
    local clips_badge = multi_clips and string.format("%dV · ", #state.sources) or ""
    local mode_badges = {}
    if state.ripple_mode then table.insert(mode_badges, "Ripple") end
    if (state.tl_zoom or 1.0) > 1.01 then table.insert(mode_badges, string.format("%.1fx", state.tl_zoom)) end
    local sz_mb = tonumber(opts.target_size_mb) or 0
    if sz_mb > 0 then table.insert(mode_badges, string.format("%dMB", sz_mb)) end
    local sub_m = string.lower(tostring(opts.subtitle_mode or "drop"))
    if sub_m == "keep" then
        table.insert(mode_badges, "Sub:Keep")
    elseif sub_m == "burn" then
        table.insert(mode_badges, "Sub:Burn")
    end
    if state.osd_position == "top" then table.insert(mode_badges, "Top") end
    local mode_prefix = (#mode_badges > 0) and (table.concat(mode_badges, " · ") .. " · ") or ""

    local info_right = string.format(
        "%s%s%s · %d/%d Kept · Out %s · %s",
        mode_prefix, clips_badge, kf_info, #kept, #state.sections, format_time(get_total_export_duration(), true), export_mode_full
    )

    local hdr_left_fs  = math.max(10, font_sz - 4)
    local hdr_right_fs = math.max(9, font_sz - 5)
    local left_clip  = { L.track_x, header_y, L.track_x + left_max_w, header_y + header_h - 1 }
    local right_clip = { L.track_x + L.track_w - right_col_w, header_y, L.track_x + L.track_w, header_y + header_h - 1 }
    draw_text(ass, L.track_x, info_cy, truncate_ellipsis_px(info_left, left_max_w, hdr_left_fs), hdr_left_fs, opts.text_color, 4, true, "00", left_clip)
    draw_text(ass, L.track_x + L.track_w, info_cy, truncate_ellipsis_px(info_right, right_col_w, hdr_right_fs), hdr_right_fs, opts.text_color, 6, false, "60", right_clip)
    push_layout_box("child", "header_left", L.track_x, header_y, left_max_w, header_h - 1, "zone_header")
    push_layout_box("child", "header_right", L.track_x + L.track_w - right_col_w, header_y, right_col_w, header_h - 1, "zone_header")

    -- 1px divider under header (strictly inside header zone)
    draw_rect(ass, L.track_x, header_y + header_h - 1, L.track_w, 1, opts.panel_border, "40", 0, nil, 0)

    ----------------------------------------------------------------------------
    -- Zone 2: Ruler Zone (height H_ruler = 22 / 18 / 14)
    ----------------------------------------------------------------------------
    local ruler_y = L.ruler_y
    local ruler_h = L.ruler_h
    local ruler_clip = { L.track_x, ruler_y, L.track_x + L.track_w, ruler_y + ruler_h }
    push_layout_box("zone", "zone_ruler", L.track_x, ruler_y, L.track_w, ruler_h, nil)

    if disp_dur > 0 and vis_dur > 0 then
        local ticks = L.ticks
        local ruler_fs = font_sz - 8
        local lbl_y = ruler_y + math.max(4, math.floor((ruler_h - 2) / 2))
        for i = 0, ticks do
            local frac = i / ticks
            local tx = L.track_x + frac * L.track_w
            local ts = vs + frac * vis_dur
            draw_rect(ass, tx - 0.5, ruler_y + ruler_h - 2, 1, 2, opts.text_color, "60", 0, nil, 0, ruler_clip)
            local align = (i == 0 and 4) or (i == ticks and 6) or 5
            draw_text(ass, tx, lbl_y, format_zoom_tick(ts, vis_dur), ruler_fs, opts.text_color, align, false, "60", ruler_clip)
        end
    end

    ----------------------------------------------------------------------------
    -- Zone 3: Timeline Zone (height H_tl = 56 / 44 / 36)
    ----------------------------------------------------------------------------
    local tl_x = L.track_x
    local tl_y = L.timeline_y
    local tl_w = L.track_w
    local tl_h = L.timeline_h
    local tl_clip = { tl_x, tl_y, tl_x + tl_w, tl_y + tl_h }
    push_layout_box("zone", "zone_timeline", tl_x, tl_y, tl_w, tl_h, nil)

    draw_rect(ass, tl_x, tl_y, tl_w, tl_h, opts.track_bg, "10", 4, opts.panel_border, 1)

    local is_reordering = state.dragging and state.dragging.kind == "reorder"
    local dragged_sec_idx = is_reordering and state.dragging.sec_idx or nil

    -- Build visible blocks across zoomed [vs, ve] viewport
    local vis_blocks = {}
    local prev_end_x = tl_x
    for _, sl in ipairs(slots) do
        if sl.slot_end > vs - 0.0001 and sl.slot_start < ve + 0.0001 then
            local raw_sx = time_to_x(sl.slot_start, disp_dur, true)
            local raw_ex = time_to_x(sl.slot_end, disp_dur, true)
            local csx = math.max(tl_x, raw_sx)
            local cex = math.min(tl_x + tl_w, raw_ex)
            local sx = math.max(prev_end_x, csx)
            local sw = math.max(2, cex - sx)
            if sx + sw > tl_x + tl_w then
                sx = math.max(prev_end_x, (tl_x + tl_w) - 2)
                sw = math.max(2, (tl_x + tl_w) - sx)
            end
            prev_end_x = sx + sw
            table.insert(vis_blocks, { sl = sl, sx = sx, ex = sx + sw, sw = sw, raw_sx = raw_sx, raw_ex = raw_ex })
        end
    end

    -- Pass 1: Section Blocks + Clipped CUT Diagonal Hatch
    for _, vb in ipairs(vis_blocks) do
        local sl = vb.sl
        local i = sl.sec_idx
        local s = sl.sec
        local sx, ex, sw = vb.sx, vb.ex, vb.sw
        local is_active = (i == state.active_section)
        local is_dragged = (dragged_sec_idx == i)

        local fill = opts.seg_normal_color
        if s.excluded then
            fill = opts.seg_excluded_color
        elseif s.speed > 1.005 then
            fill = opts.seg_fast_color
        elseif s.speed < 0.995 then
            fill = opts.seg_slow_color
        end

        local border_col = is_active and opts.seg_active_border or opts.panel_bg
        local border_w   = is_active and 2 or 1
        local fill_alpha = is_dragged and "90" or (s.excluded and "20" or "14")
        local bx1 = math.max(tl_x, sx)
        local bx2 = math.min(tl_x + tl_w, ex)
        local blk_clip = { bx1, tl_y + 1, bx2, tl_y + tl_h - 1 }

        draw_rect(ass, sx, tl_y + 1, sw, tl_h - 2, fill, fill_alpha, 2, border_col, border_w, tl_clip)
        if bx2 > bx1 then
            push_layout_box("block", "block_" .. i, bx1, tl_y + 1, bx2 - bx1, tl_h - 2, "zone_timeline")
        end

        if s.excluded then
            draw_excluded_hatch(ass, sx, tl_y + 1, sw, tl_h - 2, blk_clip)
        end

        if sw >= 14 and tl_h >= 24 then
            local grip_col = is_active and opts.seg_active_border or opts.text_muted
            local grip_alpha = is_active and "00" or "75"
            local grip_pad = math.max(6, math.floor(tl_h * 0.24))
            draw_rect(ass, sx + 2, tl_y + grip_pad, 2, tl_h - grip_pad * 2, grip_col, grip_alpha, 1, nil, 0, blk_clip)
            draw_rect(ass, ex - 4, tl_y + grip_pad, 2, tl_h - grip_pad * 2, grip_col, grip_alpha, 1, nil, 0, blk_clip)
        end
    end

    -- Pass 2: Keyframe Ticks (2px wide, bottom 25% of timeline zone, behind block labels, clipped to block width)
    if disp_dur > 0 and #vis_blocks > 0 then
        local kf_top = tl_y + math.floor(tl_h * 0.75)
        local kf_bot = tl_y + tl_h - 1
        for _, vb in ipairs(vis_blocks) do
            local sl = vb.sl
            local s = sl.sec
            local s_src = get_section_source(s)
            local kfs = (s_src and s_src.keyframes) or ((s.src_idx or 1) == cur_src_idx and state.keyframes) or {}
            local bx1 = math.max(tl_x, vb.sx)
            local bx2 = math.min(tl_x + tl_w, vb.ex)
            if #kfs > 0 and bx2 > bx1 then
                local kf_clip = { bx1, kf_top, bx2, kf_bot }
                local last_kf_x = -999
                ass:new_event()
                ass:pos(0, 0)
                ass:append(string.format("{%s\\an7\\bord0\\shad0\\1c&H%s&\\1a&H30&}", format_clip(kf_clip), opts.keyframe_color))
                local kf_rs = state.render_scale or 1.0
                ass:draw_start()
                for _, kf in ipairs(kfs) do
                    if kf >= s.start_time and kf <= s.end_time then
                        local kx = time_to_x(sl.slot_start + (kf - s.start_time), disp_dur, true)
                        if kx >= bx1 and kx <= bx2 and (kx - last_kf_x) >= 3.0 then
                            ass:rect_cw((kx - 1) * kf_rs, kf_top * kf_rs, (kx + 1) * kf_rs, kf_bot * kf_rs)
                            last_kf_x = kx
                        end
                    end
                end
                ass:draw_stop()
            end
        end
    end

    -- Pass 3: Section Block Labels (font_sz - 8, alpha 0x10, vertically centered, clipped to block & timeline)
    local blk_fs = font_sz - 8
    for _, vb in ipairs(vis_blocks) do
        local sl = vb.sl
        local i = sl.sec_idx
        local s = sl.sec
        local sx, ex, sw = vb.sx, vb.ex, vb.sw
        local bx1 = math.max(tl_x, sx)
        local bx2 = math.min(tl_x + tl_w, ex)
        if bx2 > bx1 and sw >= 10 then
            local lbl_clip = { bx1, tl_y, bx2, tl_y + tl_h }
            local speed_or_cut = s.excluded and "CUT" or format_speed(s.speed)
            local cy = tl_y + tl_h / 2
            local lcx = (bx1 + bx2) / 2
            if sw >= 70 then
                local line_gap = math.max(5, math.floor(blk_fs * 0.70))
                local line1 = string.format("#%d %s", i, speed_or_cut)
                local line2 = format_time((s.end_time - s.start_time) / s.speed, true)
                draw_text(ass, lcx, cy - line_gap, line1, blk_fs, opts.text_color, 5, true, "10", lbl_clip)
                draw_text(ass, lcx, cy + line_gap, line2, blk_fs, opts.text_color, 5, false, "10", lbl_clip)
            else
                draw_text(ass, lcx, cy, string.format("#%d", i), blk_fs, opts.text_color, 5, true, "10", lbl_clip)
            end
        end
    end

    -- Thin Zoom Viewport Scrollbar when timeline is zoomed in
    if disp_dur > 0 and (state.tl_zoom or 1.0) > 1.01 then
        local sb_x = tl_x + (vs / disp_dur) * tl_w
        local sb_w = clamp((vis_dur / disp_dur) * tl_w, 12, tl_w)
        draw_rect(ass, sb_x, tl_y + 1, sb_w, 2.5, opts.accent_color, "30", 1, nil, 0, tl_clip)
    end

    -- Drag-to-Reorder drop insertion indicator & ghost block
    if is_reordering and state.dragging.drop_idx then
        local drop_idx = clamp(state.dragging.drop_idx, 1, #slots)
        local target_sl = slots[drop_idx]
        local drop_x
        if drop_idx > state.dragging.sec_idx then
            drop_x = time_to_x(target_sl.slot_end, disp_dur)
        else
            drop_x = time_to_x(target_sl.slot_start, disp_dur)
        end
        draw_rect(ass, drop_x - 2, tl_y, 4, tl_h, opts.accent_color, "00", 1, opts.seg_active_border, 1, tl_clip)

        local ghost_w = clamp(state.dragging.ghost_w or 76, 54, math.min(180, tl_w * 0.4))
        local ghost_x = clamp(state.mouse_x - ghost_w / 2, tl_x, tl_x + tl_w - ghost_w)
        local ghost_lbl = string.format("#%d -> #%d", dragged_sec_idx, drop_idx)
        draw_rect(ass, ghost_x, tl_y + 1, ghost_w, tl_h - 2, opts.accent_color, "35", 4, opts.seg_active_border, 1.5, tl_clip)
        draw_text(ass, ghost_x + ghost_w / 2, tl_y + tl_h / 2, ghost_lbl, font_sz - 4, opts.text_color, 5, true, "10", tl_clip)
    end

    -- Playhead: 5px radius cap at top of Ruler zone + 2px vertical line from ruler bottom to timeline bottom
    if disp_dur > 0 then
        local tl_pos = source_to_timeline(state.time_pos, state.active_section)
        local px_raw = time_to_x(tl_pos, disp_dur, true)
        if px_raw >= (tl_x - 4) and px_raw <= (tl_x + tl_w + 4) then
            local px = clamp(px_raw, tl_x, tl_x + tl_w)
            local cap_clip = { L.panel_x, ruler_y, L.panel_x + L.panel_w, ruler_y + ruler_h }
            draw_circle(ass, px, ruler_y + 5, 5, opts.playhead_color, "00", nil, 0, cap_clip)
            draw_rect(ass, px - 1, ruler_y + 9, 2, ruler_h - 9, opts.playhead_color, "00", 0, nil, 0, cap_clip)
            draw_rect(ass, px - 1, tl_y, 2, tl_h, opts.playhead_color, "00", 0, nil, 0, { L.panel_x, tl_y, L.panel_x + L.panel_w, tl_y + tl_h })
        end
    end

    -- Hover Timestamp & Keyframe Tooltip (floats cleanly outside dock, flipping below if docked top)
    if disp_dur > 0 and point_in_rect(state.mouse_x, state.mouse_y, tl_x, ruler_y, tl_w, ruler_h + tl_h) then
        local raw_tl_t = x_to_time(state.mouse_x, disp_dur)
        local h_idx, h_sec, src_t = timeline_to_source(raw_tl_t)
        local s_src = h_sec and get_section_source(h_sec)
        local disp_t, is_kf = find_nearest_keyframe(src_t or raw_tl_t, s_src and s_src.keyframes)
        local tip_text
        if is_reordering and state.dragging.drop_idx then
            tip_text = string.format("Drop #%d -> Pos #%d", dragged_sec_idx, state.dragging.drop_idx)
        else
            tip_text = format_time(disp_t, true)
            if is_kf then tip_text = tip_text .. " [KF]" end
            if h_idx then
                local vp = multi_clips and string.format("V%d ", (h_sec and h_sec.src_idx) or 1) or ""
                tip_text = tip_text .. string.format(" · %s#%d", vp, h_idx)
            end
        end

        local tip_fs = math.max(9, font_sz - 4)
        local tip_w  = math.min(tl_w, math.max(124, math.floor(measure_mono_px(tip_text, tip_fs) + 18)))
        local tip_h  = math.max(18, L.btn_h - 2)
        local tip_x  = clamp(state.mouse_x - tip_w / 2, tl_x, tl_x + tl_w - tip_w)
        local tip_y  = L.panel_y - tip_h - 4
        if tip_y < 4 then
            tip_y = math.min(math.max(4, state.canvas_h - tip_h - 4), L.panel_y + L.panel_h + 4)
        end

        draw_rect(ass, state.mouse_x, ruler_y, 1, ruler_h + tl_h, opts.text_color, "80", 0, nil, 0, { tl_x, ruler_y, tl_x + tl_w, tl_y + tl_h })
        draw_rect(ass, tip_x, tip_y, tip_w, tip_h, opts.panel_bg, "05", 4, is_kf and opts.keyframe_color or opts.accent_color, 1)
        draw_text(ass, tip_x + tip_w / 2, tip_y + tip_h / 2, truncate_ellipsis_px(tip_text, tip_w - 8, tip_fs), tip_fs, is_kf and opts.keyframe_color or opts.text_color, 5, true, "00")
    end

    ----------------------------------------------------------------------------
    -- Zone 4: Action Bar Zone (Fixed 2 rows x cols, non-stretching btn_w)
    ----------------------------------------------------------------------------
    local actions_x = L.panel_x + L.btn_gap
    local actions_y = L.ctrl_y
    local actions_w = L.cols * L.btn_w + (L.cols - 1) * L.btn_gap
    push_layout_box("zone", "zone_actions", actions_x, actions_y, actions_w, L.h_actions, nil)

    local cur_spd = sec and sec.speed or 1.0
    local is_excluded = sec and sec.excluded or false
    local audio_tr = get_selected_audio_track()
    local audio_lbl = tier == "mini" and "Aud -" or (tier == "compact" and "Aud -" or "Audio: None")
    if audio_tr then
        if tier == "mini" then
            audio_lbl = string.format("#%d", audio_tr.id)
        elseif tier == "compact" then
            audio_lbl = string.format("Aud #%d", audio_tr.id)
        else
            audio_lbl = string.format("Audio: #%d", audio_tr.id)
        end
    end

    local spd_str = format_speed(cur_spd)
    local spd_typed = (state.speed_input_buf ~= "" and state.speed_input_buf or "_") .. "x"
    local spd_lbl = state.speed_input_active
        and ("Spd: " .. spd_typed)
        or (tier == "mini" and spd_str or (tier == "compact" and ("Spd " .. spd_str) or ("Speed: " .. spd_str)))

    local export_lbl
    if tier == "mini" then
        export_lbl = (#kept == 0) and "NoCut" or "Export"
    elseif tier == "compact" then
        export_lbl = (#kept == 0) and "NoCut" or ("Export · " .. export_mode_short)
    else
        export_lbl = (#kept == 0) and "No Cuts" or ("Export · " .. export_mode_full)
    end

    local export_item
    if state.export_running then
        export_item = {
            id       = "cancel_export",
            label    = tier == "mini" and "Cancel" or "Cancel Export",
            variant  = "danger",
            bold     = true,
            fill_row = true,
            on_click = cancel_export,
        }
    else
        export_item = {
            id       = "export",
            label    = export_lbl,
            variant  = "primary",
            disabled = (#kept == 0),
            bold     = true,
            fill_row = true,
            on_click = run_export,
        }
    end

    local cut_btn_lbl
    if state.ripple_mode and #state.sections > 1 then
        cut_btn_lbl = tier == "full" and "RippleDel" or (tier == "compact" and "RipDel" or "Del")
    else
        cut_btn_lbl = tier == "full" and (is_excluded and "Restore" or "Cut/Drop") or (is_excluded and "Keep" or "Cut")
    end

    -- Two-row single-page action bar (Row 1 = 13 actions, Row 2 = 12 actions w/ Export spanning cols 12..13)
    local all_actions = {
        -- Row 1: Navigation, Ordering, Marking & Splitting (13)
        { id = "play",          label = state.paused and "Play" or "Pause", on_click = function() mp.command("cycle pause") end },
        { id = "step_back",     label = "-1f",                              on_click = function() mp.command("frame-back-step") end },
        { id = "step_fwd",      label = "+1f",                              on_click = function() mp.command("frame-step") end },
        { id = "prev_sec",      label = tier == "mini" and "<Sec" or "< Sec", disabled = state.active_section <= 1, on_click = function() select_section(state.active_section - 1, true) end },
        { id = "next_sec",      label = tier == "mini" and "Sec>" or "Sec >", disabled = state.active_section >= #state.sections, on_click = function() select_section(state.active_section + 1, true) end },
        { id = "move_left",     label = tier == "mini" and "<Mv" or "< Mv",   disabled = #state.sections <= 1 or state.active_section <= 1, on_click = function() shift_active_section(-1) end },
        { id = "move_right",    label = tier == "mini" and "Mv>" or "Mv >",   disabled = #state.sections <= 1 or state.active_section >= #state.sections, on_click = function() shift_active_section(1) end },
        { id = "set_in",        label = tier == "mini" and "In[" or "In [",   on_click = function() set_active_boundary("start") end },
        { id = "set_out",       label = tier == "mini" and "Out]" or "Out ]", on_click = function() set_active_boundary("end") end },
        { id = "split",         label = tier == "full" and ("Split (" .. opts.split_key .. ")") or "Split", on_click = split_at_playhead },
        { id = "exclude",       label = cut_btn_lbl, active = is_excluded or state.ripple_mode, on_click = toggle_exclude_active },
        { id = "join_vid",      label = tier == "full" and ("+Vid (" .. opts.join_key .. ")") or "+Vid", active = multi_clips, on_click = pick_and_add_video },
        { id = "snap",          label = tier == "mini" and "KF" or "KF Snap", active = state.snap_keyframes, on_click = toggle_snap },
        -- Row 2: Speed, Audio, Modes, Utilities & Export (12)
        { id = "skip_cuts",     label = tier == "full" and "Skip Cuts" or (tier == "compact" and "SkipCut" or "Skip"), active = state.skip_excluded, on_click = toggle_skip_excluded },
        { id = "speed_input",   label = spd_lbl,                            active = state.speed_input_active, disabled = not sec, on_click = function() if state.speed_input_active then exit_speed_input(true) else enter_speed_input() end end },
        { id = "audio_cycle",   label = audio_lbl,                          disabled = #state.audio_tracks == 0, on_click = cycle_audio_track },
        { id = "mute",          label = state.mute_audio and "Muted" or "Mute", active = state.mute_audio, on_click = toggle_mute },
        { id = "loop",          label = "Loop",                             active = state.loop_active, on_click = toggle_loop },
        { id = "avoid_overlap", label = tier == "full" and "No Overlap" or (tier == "compact" and "NoOvlp" or "Ovlp"), active = state.avoid_overlap, on_click = toggle_avoid_overlap },
        { id = "preview_out",   label = tier == "full" and ("ffplay (" .. opts.preview_export_key .. ")") or "ffplay", disabled = not state.last_export_path, on_click = preview_last_export },
        { id = "reset",         label = tier == "mini" and "Rst" or "Reset", on_click = function() push_undo_snapshot(); init_sections(); sync_preview_speed(); schedule_render() end },
        { id = "theme",         label = tier == "full" and ("Theme (" .. opts.theme_key .. ")") or (tier == "compact" and "Theme" or "Thm"), on_click = cycle_theme },
        { id = "help",          label = tier == "full" and ("Help (" .. opts.help_key .. ")") or (tier == "compact" and "Help" or "?"), active = state.help_open, on_click = toggle_help },
        { id = "close",         label = "Close",                            on_click = function() mp.commandv("script-binding", "trimmer-toggle") end },
        export_item,
    }

    local btn_fs = tier == "full" and 11 or (tier == "compact" and 10 or 9)
    local rows = {}
    local cur_row = {}
    local cur_col = 1
    for _, item in ipairs(all_actions) do
        local span = item.fill_row and math.max(1, L.cols - cur_col + 1) or math.max(1, item.span or 1)
        if cur_col + span - 1 > L.cols and #cur_row > 0 then
            table.insert(rows, cur_row)
            cur_row = {}
            cur_col = 1
            span = item.fill_row and L.cols or math.min(L.cols, span)
        end
        table.insert(cur_row, item)
        cur_col = cur_col + span
        if cur_col > L.cols then
            table.insert(rows, cur_row)
            cur_row = {}
            cur_col = 1
        end
    end
    if #cur_row > 0 then
        table.insert(rows, cur_row)
    end
    for r, row_items in ipairs(rows) do
        local ry = actions_y + L.btn_gap + (r - 1) * (L.btn_h + L.btn_gap)
        layout_button_grid_row(ass, row_items, actions_x, ry, L.btn_w, L.btn_h, L.btn_gap, L.cols, btn_fs)
    end

    ----------------------------------------------------------------------------
    -- Zone 5: Status Badge Zone (bottom-right, height = btn_h, own row when visible)
    ----------------------------------------------------------------------------
    if L.has_status and state.export_status then
        local headline, accent = get_status_badge_payload()
        local bh = L.status_h
        local bw = math.min(math.max(200, math.floor(L.panel_w * 0.42)), L.panel_w - L.btn_gap * 2)
        local bx = L.panel_x + L.panel_w - L.btn_gap - bw
        local by = L.status_y
        local st_fs = math.max(9, font_sz - 4)
        push_layout_box("zone", "zone_status", bx, by, bw, bh, nil)
        draw_rect(ass, bx, by, bw, bh, opts.panel_bg, "00", 4, accent, 1)
        draw_text(
            ass,
            bx + bw - 8,
            by + bh / 2,
            truncate_ellipsis_px(headline, math.max(24, bw - 16), st_fs),
            st_fs,
            accent,
            6,
            true,
            "10",
            { bx, by, bx + bw, by + bh }
        )
    end

    -- Verify zero unintended bounding-box overlaps when debug_layout=yes
    verify_layout_invariants(state.layout_boxes, L)

    if state.help_open then
        draw_help_page(ass)
    else
        state.help_bounds = nil
    end

    if state.osd_picker_open then
        draw_osd_picker(ass)
    else
        state.osd_picker_bounds = nil
    end

    main_overlay.data = ass.text
    main_overlay:update()
end

schedule_render = function()
    if not state.active then return end
    if render_scheduled then return end
    render_scheduled = true
    mp.add_timeout(0.016, render_ui)
end

--------------------------------------------------------------------------------
-- 12. Mouse Dragging & Click Hit-Testing
--------------------------------------------------------------------------------
local function find_handle_hit(mx, my)
    local L = LAYOUT
    if my < L.timeline_y or my > (L.timeline_y + L.timeline_h) then
        return nil
    end

    local slots, total_tl_dur = get_timeline_slots()
    if #slots == 0 or total_tl_dur <= 0 then return nil end
    local vs, ve = get_view_window(total_tl_dur)

    -- Prioritize active section handles first so overlapping edges favor selection
    local order = {}
    if slots[state.active_section] then
        table.insert(order, state.active_section)
    end
    for i = 1, #slots do
        if i ~= state.active_section then
            table.insert(order, i)
        end
    end

    for _, i in ipairs(order) do
        local sl = slots[i]
        if sl.slot_end > vs - 0.0001 and sl.slot_start < ve + 0.0001 then
            local s = sl.sec
            local sx = time_to_x(sl.slot_start, total_tl_dur, true)
            local ex = time_to_x(sl.slot_end, total_tl_dur, true)
            local sw = ex - sx
            local hit_w = math.min(L.handle_hit_w, math.max(3, sw * 0.35))
            local dist_s = math.abs(mx - sx)
            local dist_e = math.abs(mx - ex)

            if sx >= (L.track_x - hit_w) and sx <= (L.track_x + L.track_w + hit_w) and dist_s <= hit_w and dist_s <= dist_e then
                local prev = state.sections[i - 1]
                local linked = (not state.ripple_mode) and (prev and (prev.src_idx or 1) == (s.src_idx or 1) and math.abs(prev.end_time - s.start_time) < 0.0005) and (i - 1) or nil
                return { kind = "start", sec_idx = i, linked_idx = linked, orig_start = s.start_time, orig_end = s.end_time, slot_start = sl.slot_start, slot_end = sl.slot_end, total_dur = total_tl_dur }
            end
            if ex >= (L.track_x - hit_w) and ex <= (L.track_x + L.track_w + hit_w) and dist_e <= hit_w then
                local nxt = state.sections[i + 1]
                local linked = (not state.ripple_mode) and (nxt and (nxt.src_idx or 1) == (s.src_idx or 1) and math.abs(nxt.start_time - s.end_time) < 0.0005) and (i + 1) or nil
                return { kind = "end", sec_idx = i, linked_idx = linked, orig_start = s.start_time, orig_end = s.end_time, slot_start = sl.slot_start, slot_end = sl.slot_end, total_dur = total_tl_dur }
            end
        end
    end
    return nil
end

local function flush_pending_seek()
    if state.seek_flush_timer then
        state.seek_flush_timer:kill()
        state.seek_flush_timer = nil
    end
    if state.pending_seek_t ~= nil and state.duration > 0 then
        local target = clamp(state.pending_seek_t, 0, math.max(0, state.duration - 0.001))
        state.pending_seek_t = nil
        state.last_seek_wall = mp.get_time()
        mp.commandv("seek", string.format("%.6f", target), "absolute+exact")
    end
end

local function scrub_seek_to(t, force_exact, target_src_idx)
    state.manual_seek_lock_until = 0
    local s_idx = target_src_idx or state.current_src_idx or 1
    local src_obj = state.sources[s_idx]
    local dur = (src_obj and src_obj.duration > 0) and src_obj.duration or state.duration
    if dur <= 0 then return end

    local target = clamp(t, 0, math.max(0, dur - 0.001))
    if s_idx ~= (state.current_src_idx or 1) then
        if force_exact then
            switch_mpv_to_source(s_idx, target, state.paused)
        end
        return
    end

    state.time_pos = target
    local now = mp.get_time()
    if force_exact or (now - state.last_seek_wall) >= 0.035 then
        if state.seek_flush_timer then
            state.seek_flush_timer:kill()
            state.seek_flush_timer = nil
        end
        state.pending_seek_t = nil
        state.last_seek_wall = now
        mp.commandv("seek", string.format("%.6f", target), "absolute+exact")
    else
        state.pending_seek_t = target
        if not state.seek_flush_timer then
            state.seek_flush_timer = mp.add_timeout(0.04, flush_pending_seek)
        end
    end
end

local function stop_drag_poll()
    if state.drag_poll_timer then
        state.drag_poll_timer:kill()
        state.drag_poll_timer = nil
    end
    state.last_drag_mx = -1
    state.last_drag_my = -1
end

local function compute_drop_slot_index(mx)
    local slots, total_tl_dur = get_timeline_slots()
    if #slots == 0 or total_tl_dur <= 0 then return 1 end
    for _, sl in ipairs(slots) do
        local sx = time_to_x(sl.slot_start, total_tl_dur, true)
        local ex = time_to_x(sl.slot_end, total_tl_dur, true)
        local mid = (sx + ex) / 2
        if mx < mid then
            return sl.sec_idx
        end
    end
    return #slots
end

local function apply_drag(mx, my)
    local drag = state.dragging
    if not drag then return end

    state.last_drag_mx = mx
    if my then state.last_drag_my = my end

    if drag.kind == "move_panel" then
        local dx = mx - (drag.start_mx or mx)
        local dy = (my or drag.start_my or 0) - (drag.start_my or 0)
        state.osd_offset_x = (drag.orig_ox or 0) + dx
        state.osd_offset_y = (drag.orig_oy or 0) + dy
        compute_layout()
        sync_video_margin(false)
        schedule_render()
        return
    end

    local min_d = opts.min_section_duration
    local total_tl_dur = drag.total_dur or get_timeline_duration()
    if total_tl_dur <= 0 then return end

    if drag.kind == "drag_pending" then
        if math.abs(mx - (drag.start_mx or mx)) >= 7 then
            local slots = get_timeline_slots()
            local sl = slots[drag.sec_idx]
            local gw = sl and (time_to_x(sl.slot_end, total_tl_dur, true) - time_to_x(sl.slot_start, total_tl_dur, true)) or 80
            state.dragging = {
                kind          = "reorder",
                sec_idx       = drag.sec_idx,
                drop_idx      = compute_drop_slot_index(mx),
                ghost_w       = gw,
                total_dur     = total_tl_dur,
                pre_undo_snap = drag.pre_undo_snap,
                pre_sig       = drag.pre_sig,
            }
            schedule_render()
        end
        return
    elseif drag.kind == "reorder" then
        drag.drop_idx = compute_drop_slot_index(mx)
        schedule_render()
        return
    end

    if drag.kind == "scrub" then
        local tl_t = x_to_time(mx, total_tl_dur)
        local s_idx, sec, src_t = timeline_to_source(tl_t)
        if s_idx and sec then
            state.active_section = s_idx
            scrub_seek_to(src_t, false, sec.src_idx or 1)
            drag.last_src_idx = sec.src_idx or 1
            drag.last_src_t = src_t
        else
            scrub_seek_to(tl_t, false)
        end
    elseif drag.kind == "start" then
        local sec = state.sections[drag.sec_idx]
        if not sec then return end
        local sec_src = get_section_source(sec)
        local tl_t = x_to_time(mx, total_tl_dur)
        local slot_start = drag.slot_start or 0
        local orig_start = drag.orig_start or sec.start_time
        local raw_src_t = orig_start + (tl_t - slot_start)
        local t, did_snap = find_nearest_keyframe(raw_src_t, sec_src and sec_src.keyframes)
        if did_snap and (not drag.linked_idx) and raw_src_t > orig_start + min_d and t <= orig_start + min_d then
            t = raw_src_t
        end
        local prev = state.sections[drag.sec_idx - 1]
        local lo = 0
        if drag.linked_idx and prev then
            lo = prev.excluded and prev.start_time or (prev.start_time + min_d)
        end
        local hi = sec.end_time - min_d
        local clamped = clamp(t, lo, hi)
        if state.ripple_mode then
            sec.start_time = clamped
        elseif (not drag.linked_idx) and (not sec.excluded) and clamped > orig_start + min_d then
            local cut_sec = make_section(orig_start, clamped, sec.speed, true, sec.src_idx)
            sec.start_time = clamped
            table.insert(state.sections, drag.sec_idx, cut_sec)
            local delta = clamped - orig_start
            drag.linked_idx = drag.sec_idx
            drag.sec_idx = drag.sec_idx + 1
            state.active_section = drag.sec_idx
            drag.orig_start = clamped
            drag.slot_start = slot_start + delta
        else
            sec.start_time = clamped
            if drag.linked_idx and prev then
                prev.end_time = clamped
            end
        end
        scrub_seek_to(clamped, false, sec.src_idx or 1)
        sync_ab_loop()
    elseif drag.kind == "end" then
        local sec = state.sections[drag.sec_idx]
        if not sec then return end
        local sec_src = get_section_source(sec)
        local max_dur = (sec_src and sec_src.duration > 0) and sec_src.duration or state.duration
        local tl_t = x_to_time(mx, total_tl_dur)
        local slot_end = drag.slot_end or total_tl_dur
        local orig_end = drag.orig_end or sec.end_time
        local raw_src_t = orig_end + (tl_t - slot_end)
        local t, did_snap = find_nearest_keyframe(raw_src_t, sec_src and sec_src.keyframes)
        if did_snap and (not drag.linked_idx) and raw_src_t < orig_end - min_d and t >= orig_end - min_d then
            t = raw_src_t
        end
        local nxt = state.sections[drag.sec_idx + 1]
        local lo = sec.start_time + min_d
        local hi = max_dur
        if drag.linked_idx and nxt then
            hi = nxt.excluded and nxt.end_time or (nxt.end_time - min_d)
        end
        local clamped = clamp(t, lo, hi)
        if state.ripple_mode then
            sec.end_time = clamped
        elseif (not drag.linked_idx) and (not sec.excluded) and clamped < orig_end - min_d then
            local cut_sec = make_section(clamped, orig_end, sec.speed, true, sec.src_idx)
            sec.end_time = clamped
            table.insert(state.sections, drag.sec_idx + 1, cut_sec)
            local delta = clamped - orig_end
            drag.linked_idx = drag.sec_idx + 1
            drag.orig_end = clamped
            drag.slot_end = slot_end + delta
        else
            sec.end_time = clamped
            if drag.linked_idx and nxt then
                nxt.start_time = clamped
            end
        end
        scrub_seek_to(clamped, false, sec.src_idx or 1)
        sync_ab_loop()
    end

    schedule_render()
end

local function start_drag_poll()
    stop_drag_poll()
    -- Polling fallback guarantees smooth dragging even if a platform coalesces MOUSE_MOVE during MBTN_LEFT hold
    state.drag_poll_timer = mp.add_periodic_timer(0.025, function()
        if not state.active or not state.dragging then
            stop_drag_poll()
            return
        end
        local mx, my = get_mouse_osd()
        if mx >= 0 then
            state.mouse_x, state.mouse_y = mx, my
            if math.abs(mx - (state.last_drag_mx or -1)) > 0.25 or math.abs(my - (state.last_drag_my or -1)) > 0.25 then
                apply_drag(mx, my)
            end
        end
    end)
end

local function on_mouse_move()
    if not state.active then return end
    state.mouse_x, state.mouse_y = get_mouse_osd()
    if state.dragging then
        apply_drag(state.mouse_x, state.mouse_y)
    else
        schedule_render()
    end
end

local function on_wheel_scrub(delta_sec)
    if not state.active or state.duration <= 0 then return end
    local target = clamp(state.time_pos + delta_sec, 0, math.max(0, state.duration - 0.001))
    scrub_seek_to(target, true)
    ensure_playhead_in_view(source_to_timeline(target, state.active_section), get_timeline_duration())
    sync_preview_speed(target)
    schedule_render()
end

local function step_ms(delta_ms)
    if not state.active or state.duration <= 0 then return end
    local max_dur = math.max(0, state.duration - 0.001)
    local target = clamp(math.floor(((state.time_pos or 0) + delta_ms / 1000) * 1000 + 0.5) / 1000, 0, max_dur)
    if not state.paused then
        mp.set_property_bool("pause", true)
        state.paused = true
    end
    state.time_pos = target
    state.manual_seek_lock_until = mp.get_time() + 0.45
    mp.commandv("seek", string.format("%.6f", target), "absolute+exact")
    ensure_playhead_in_view(source_to_timeline(target, state.active_section), get_timeline_duration())
    sync_preview_speed(target)
    schedule_render()
end

local function on_mouse_left(event)
    if not state.active then return end
    state.mouse_x, state.mouse_y = get_mouse_osd()

    if event.event == "up" then
        if state.dragging then
            local finished = state.dragging
            stop_drag_poll()
            state.dragging = nil

            if finished.kind == "move_panel" then
                sync_video_margin(false)
                schedule_render()
                return
            elseif finished.kind == "drag_pending" then
                -- Plain click on section body: select section and seek to clicked frame
                state.active_section = finished.sec_idx
                scrub_seek_to(finished.clicked_src_t or state.time_pos, true, finished.clicked_src_idx)
                sync_ab_loop()
            elseif finished.kind == "reorder" then
                if finished.drop_idx and finished.drop_idx ~= finished.sec_idx then
                    move_section(finished.sec_idx, finished.drop_idx, true)
                    if finished.pre_undo_snap and finished.pre_sig and sections_signature(state.sections) ~= finished.pre_sig then
                        push_undo_snapshot(finished.pre_undo_snap)
                    end
                    mp.osd_message(string.format("Arranged Section #%d -> Pos #%d", finished.sec_idx, finished.drop_idx), 1.1)
                end
            elseif finished.kind == "scrub" then
                if finished.last_src_idx and finished.last_src_idx ~= (state.current_src_idx or 1) then
                    switch_mpv_to_source(finished.last_src_idx, finished.last_src_t or 0, state.paused)
                else
                    scrub_seek_to(state.time_pos, true)
                end
            else
                if (finished.kind == "start" or finished.kind == "end") and finished.linked_idx then
                    local stub = state.sections[finished.linked_idx]
                    if stub and stub.excluded and (stub.end_time - stub.start_time) < opts.min_section_duration then
                        table.remove(state.sections, finished.linked_idx)
                        if state.active_section > finished.linked_idx then
                            state.active_section = math.max(1, state.active_section - 1)
                        end
                    end
                end
                if finished.pre_undo_snap and finished.pre_sig and sections_signature(state.sections) ~= finished.pre_sig then
                    push_undo_snapshot(finished.pre_undo_snap)
                end
                flush_pending_seek()
            end

            sync_preview_speed(state.time_pos)
            schedule_render()
        end
        return
    end

    if event.event ~= "down" then return end

    local mx, my = state.mouse_x, state.mouse_y
    local L = LAYOUT

    -- 1. Check UI buttons first (also covers Help modal buttons when open)
    for i = #state.hitboxes, 1, -1 do
        local hb = state.hitboxes[i]
        if point_in_rect(mx, my, hb.x, hb.y, hb.w, hb.h) then
            if state.speed_input_active and hb.id ~= "speed_input" then
                exit_speed_input(true)
            end
            if hb.on_click then hb.on_click() end
            return
        end
    end

    if state.speed_input_active then
        exit_speed_input(true)
    end

    -- When Help modal or In-OSD Picker is open, clicking outside closes it and blocks clicks underneath
    if state.help_open then
        local b = state.help_bounds
        if b and not point_in_rect(mx, my, b.x, b.y, b.w, b.h) then
            close_help()
        end
        return
    end
    if state.osd_picker_open then
        local b = state.osd_picker_bounds
        if b and not point_in_rect(mx, my, b.x, b.y, b.w, b.h) then
            close_osd_picker()
        end
        return
    end

    -- 1B. Check Header drag handle (free-drag OSD panel across screen)
    if point_in_rect(mx, my, L.panel_x, L.row_info_y, L.panel_w, L.info_h) then
        state.dragging = {
            kind     = "move_panel",
            start_mx = mx,
            start_my = my,
            orig_ox  = state.osd_offset_x or 0,
            orig_oy  = state.osd_offset_y or 0,
        }
        start_drag_poll()
        return
    end

    local total_tl_dur = get_timeline_duration()

    -- 2. Check Playhead Cap grab (highest priority above timeline so playhead is always grabbable)
    if total_tl_dur > 0 then
        local tl_pos = source_to_timeline(state.time_pos, state.active_section)
        local vs, ve = get_view_window(total_tl_dur)
        if tl_pos >= vs - 0.001 and tl_pos <= ve + 0.001 then
            local px = time_to_x(tl_pos, total_tl_dur)
            if math.abs(mx - px) <= 12 and my >= (L.ruler_y - 10) and my <= (L.timeline_y + 2) then
                state.dragging = { kind = "scrub", total_dur = total_tl_dur }
                apply_drag(mx, my)
                start_drag_poll()
                return
            end
        end
    end

    -- 3. Check ruler scrub strip (expanded slightly left/right for effortless scrubbing to 0% or 100%)
    if point_in_rect(mx, my, L.track_x - 8, L.ruler_y - 8, L.track_w + 16, L.ruler_h + 10) then
        state.dragging = { kind = "scrub", total_dur = total_tl_dur }
        apply_drag(mx, my)
        start_drag_poll()
        return
    end

    -- 4. Check draggable section boundary handles inside timeline track
    local handle = find_handle_hit(mx, my)
    if handle then
        handle.pre_undo_snap = snapshot_sections()
        handle.pre_sig = sections_signature(state.sections)
        state.active_section = handle.sec_idx
        state.dragging = handle
        apply_drag(mx, my)
        start_drag_poll()
        return
    end

    -- 5. Click/drag section body -> click seeks & selects; horizontal drag rearranges section order!
    if point_in_rect(mx, my, L.track_x - 4, L.timeline_y, L.track_w + 8, L.timeline_h + 4) then
        local tl_t = x_to_time(mx, total_tl_dur)
        local idx, hit_sec, src_t = timeline_to_source(tl_t)
        if idx and hit_sec then
            state.active_section = idx
            sync_ab_loop()
            state.dragging = {
                kind            = "drag_pending",
                sec_idx         = idx,
                start_mx        = mx,
                start_my        = my,
                clicked_src_t   = src_t,
                clicked_src_idx = hit_sec.src_idx or 1,
                total_dur       = total_tl_dur,
                pre_undo_snap   = snapshot_sections(),
                pre_sig         = sections_signature(state.sections),
            }
            start_drag_poll()
            schedule_render()
            return
        end
    end
end

--------------------------------------------------------------------------------
-- 13. Forced Keybinding Lifecycle (Only Active While Editor Is Open)
--------------------------------------------------------------------------------
local function bind_forced(key, name, fn, flags)
    if not key or key == "" then return end
    mp.add_forced_key_binding(key, name, fn, flags)
    table.insert(forced_bindings, name)
end

local function guard_help(fn)
    return function()
        if state.help_open or state.osd_picker_open then return end
        fn()
    end
end

local function enable_forced_bindings()
    forced_bindings = {}
    bind_forced("MBTN_LEFT",             "trimmer-mbtn-left",     on_mouse_left, { complex = true })
    bind_forced("MBTN_LEFT_DBL",         "trimmer-mbtn-left-dbl", function() end)
    bind_forced("MOUSE_MOVE",            "trimmer-mouse-move",    on_mouse_move)
    bind_forced("WHEEL_UP",              "trimmer-wheel-up",      function()
        if state.osd_picker_open then move_osd_picker_cursor(-1); return end
        if state.help_open then return end
        on_wheel_scrub(opts.wheel_seek_step)
    end)
    bind_forced("WHEEL_DOWN",            "trimmer-wheel-down",    function()
        if state.osd_picker_open then move_osd_picker_cursor(1); return end
        if state.help_open then return end
        on_wheel_scrub(-opts.wheel_seek_step)
    end)
    bind_forced("Shift+WHEEL_UP",        "trimmer-wheel-fstep",   guard_help(function() state.manual_seek_lock_until = 0; mp.command("frame-step") end))
    bind_forced("Shift+WHEEL_DOWN",      "trimmer-wheel-bstep",   guard_help(function() state.manual_seek_lock_until = 0; mp.command("frame-back-step") end))
    bind_forced("Ctrl+WHEEL_UP",         "trimmer-wheel-ms-up",   guard_help(function() step_ms(1) end))
    bind_forced("Ctrl+WHEEL_DOWN",       "trimmer-wheel-ms-dn",   guard_help(function() step_ms(-1) end))
    bind_forced("Alt+WHEEL_UP",          "trimmer-zoom-wheel-in", guard_help(function() zoom_timeline(1.5, state.mouse_x) end))
    bind_forced("Alt+WHEEL_DOWN",        "trimmer-zoom-wheel-ot", guard_help(function() zoom_timeline(1 / 1.5, state.mouse_x) end))
    bind_forced("=",                     "trimmer-zoom-in-eq",    guard_help(function() zoom_timeline(1.5) end), { repeatable = true })
    bind_forced("+",                     "trimmer-zoom-in-plus",  guard_help(function() zoom_timeline(1.5) end), { repeatable = true })
    bind_forced("KP_ADD",                "trimmer-zoom-in-kp",    guard_help(function() zoom_timeline(1.5) end), { repeatable = true })
    bind_forced("-",                     "trimmer-zoom-out",      guard_help(function() zoom_timeline(1 / 1.5) end), { repeatable = true })
    bind_forced("KP_SUBTRACT",           "trimmer-zoom-out-kp",   guard_help(function() zoom_timeline(1 / 1.5) end), { repeatable = true })
    bind_forced("0",                     "trimmer-zoom-reset",    guard_help(function()
        if state.speed_input_active then append_speed_char("0"); return end
        reset_timeline_zoom()
    end))
    bind_forced("Ctrl+z",                "trimmer-undo",          guard_help(undo_history))
    bind_forced("Ctrl+y",                "trimmer-redo",          guard_help(redo_history))
    bind_forced("Ctrl+Shift+z",          "trimmer-redo-alt",      guard_help(redo_history))
    bind_forced(opts.split_key,          "trimmer-split",         guard_help(split_at_playhead))
    bind_forced(opts.set_start_key,      "trimmer-set-start",     guard_help(function() set_active_boundary("start") end))
    bind_forced(opts.set_end_key,        "trimmer-set-end",       guard_help(function() set_active_boundary("end") end))
    bind_forced(opts.delete_key,         "trimmer-delete",        guard_help(toggle_exclude_active))
    bind_forced("Shift+" .. opts.delete_key, "trimmer-ripple-del", guard_help(ripple_delete_active))
    bind_forced(opts.join_key,           "trimmer-join-video",    guard_help(pick_and_add_video))
    bind_forced(opts.move_left_key,      "trimmer-move-left",     guard_help(function() shift_active_section(-1) end))
    bind_forced(opts.move_right_key,     "trimmer-move-right",    guard_help(function() shift_active_section(1) end))
    bind_forced(opts.play_pause_key,     "trimmer-play-pause",    guard_help(function() state.manual_seek_lock_until = 0; mp.command("cycle pause") end))
    bind_forced(opts.step_back_key,      "trimmer-step-back",     guard_help(function() state.manual_seek_lock_until = 0; mp.command("frame-back-step") end), { repeatable = true })
    bind_forced(opts.step_fwd_key,       "trimmer-step-fwd",      guard_help(function() state.manual_seek_lock_until = 0; mp.command("frame-step") end), { repeatable = true })
    bind_forced("Shift+" .. opts.step_back_key, "trimmer-step-ms-back",  guard_help(function() step_ms(-1) end), { repeatable = true })
    bind_forced("Shift+" .. opts.step_fwd_key,  "trimmer-step-ms-fwd",   guard_help(function() step_ms(1) end), { repeatable = true })
    bind_forced("Ctrl+" .. opts.step_back_key,  "trimmer-step-10ms-back",guard_help(function() step_ms(-10) end), { repeatable = true })
    bind_forced("Ctrl+" .. opts.step_fwd_key,   "trimmer-step-10ms-fwd", guard_help(function() step_ms(10) end), { repeatable = true })
    bind_forced(opts.prev_section_key,   "trimmer-prev-sec",      function()
        if state.osd_picker_open then move_osd_picker_cursor(-1); return end
        if state.help_open then return end
        select_section(state.active_section - 1, true)
    end, { repeatable = true })
    bind_forced(opts.next_section_key,   "trimmer-next-sec",      function()
        if state.osd_picker_open then move_osd_picker_cursor(1); return end
        if state.help_open then return end
        select_section(state.active_section + 1, true)
    end, { repeatable = true })
    bind_forced(opts.snap_key,           "trimmer-snap",          guard_help(toggle_snap))
    bind_forced(opts.loop_key,           "trimmer-loop",          guard_help(toggle_loop))
    bind_forced(opts.mute_key,           "trimmer-mute",          guard_help(toggle_mute))
    bind_forced(opts.audio_cycle_key,    "trimmer-audio",         guard_help(cycle_audio_track))
    bind_forced(opts.ripple_key,         "trimmer-ripple-mode",   guard_help(toggle_ripple_mode))
    bind_forced(opts.export_mode_key,    "trimmer-export-mode",   guard_help(cycle_export_mode))
    bind_forced(opts.osd_pos_key,        "trimmer-osd-pos",       guard_help(toggle_osd_position))
    bind_forced(opts.size_preset_key,    "trimmer-size-preset",   guard_help(cycle_target_size_preset))
    bind_forced(opts.subtitle_key,       "trimmer-subtitle-mode", guard_help(cycle_subtitle_mode))
    bind_forced(opts.save_conf_key,      "trimmer-save-conf",     guard_help(save_conf_to_disk))
    bind_forced(opts.export_key,         "trimmer-export",        function()
        if state.speed_input_active then
            exit_speed_input(true)
            return
        end
        if state.osd_picker_open then
            activate_osd_picker_entry(state.osd_picker_entries[state.osd_picker_cursor])
            return
        end
        if state.help_open then return end
        run_export()
    end)
    bind_forced(opts.speed_key,          "trimmer-speed-input",   guard_help(function()
        if state.speed_input_active then
            exit_speed_input(false)
        else
            enter_speed_input()
        end
    end))
    bind_forced("BS",                    "trimmer-picker-up",     function()
        if state.osd_picker_open then
            local p = parent_dir(state.osd_picker_dir)
            if p then load_osd_picker_dir(p); schedule_render() end
        end
    end)
    bind_forced(opts.preview_export_key, "trimmer-preview-out",   guard_help(preview_last_export))
    bind_forced(opts.help_key,           "trimmer-help",          function() close_osd_picker(); toggle_help() end)
    bind_forced(opts.theme_key,          "trimmer-theme",         cycle_theme)
    bind_forced(opts.avoid_overlap_key,  "trimmer-avoid-overlap", guard_help(toggle_avoid_overlap))
    bind_forced("?",                     "trimmer-help-qmark",    function() close_osd_picker(); toggle_help() end)
    bind_forced("F1",                    "trimmer-help-f1",       function() close_osd_picker(); toggle_help() end)
    bind_forced("1",                     "trimmer-help-tab1",     function() if state.help_open then set_help_tab(1) end end)
    bind_forced("2",                     "trimmer-help-tab2",     function() if state.help_open then set_help_tab(2) end end)
    bind_forced("TAB",                   "trimmer-help-tabnext",  function()
        if state.help_open then
            set_help_tab(state.help_tab == 1 and 2 or 1)
        end
    end)
    bind_forced("ESC",                   "trimmer-close-esc",     function()
        if state.speed_input_active then
            exit_speed_input(false)
        elseif state.osd_picker_open then
            close_osd_picker()
        elseif state.help_open then
            close_help()
        else
            mp.commandv("script-binding", "trimmer-toggle")
        end
    end)
end

local function disable_forced_bindings()
    remove_speed_bindings()
    for _, name in ipairs(forced_bindings) do
        mp.remove_key_binding(name)
    end
    forced_bindings = {}
end

local function toggle_editor()
    state.active = not state.active

    if state.active then
        state.pre_editor_speed    = mp.get_property_number("speed", 1.0)
        state.pre_window_dragging = mp.get_property_bool("window-dragging", true)
        state.duration = mp.get_property_number("duration", 0) or 0
        state.time_pos = mp.get_property_number("time-pos", 0) or 0
        state.paused   = mp.get_property_bool("pause", false)
        refresh_audio_tracks()

        if #state.sections == 0 and state.duration > 0 then
            init_sections()
        end

        -- Prevent built-in mpv OSC and window-dragging from hijacking MBTN_LEFT / MOUSE_MOVE over the timeline
        mp.set_property_bool("window-dragging", false)
        mp.commandv("script-message", "osc-visibility", "never", "no-osd")

        enable_forced_bindings()
        sync_ab_loop()
        sync_preview_speed()
        render_ui()
    else
        stop_drag_poll()
        flush_pending_seek()
        state.dragging           = nil
        state.speed_input_active = false
        state.speed_input_buf    = ""
        state.help_open          = false
        state.help_bounds        = nil
        state.osd_picker_open    = false
        state.osd_picker_bounds  = nil
        disable_forced_bindings()
        main_overlay:remove()
        sync_video_margin(true)
        mp.set_property("ab-loop-a", "no")
        mp.set_property("ab-loop-b", "no")
        mp.set_property_number("speed", state.pre_editor_speed or 1.0)
        mp.set_property_bool("window-dragging", state.pre_window_dragging ~= false)
        mp.commandv("script-message", "osc-visibility", "auto", "no-osd")
    end
end

--------------------------------------------------------------------------------
-- 14. Property Observers & Clean Reset on file-loaded
--------------------------------------------------------------------------------
mp.observe_property("time-pos", "number", function(_, val)
    if val == nil then return end
    -- Never let lagging decoder timestamps snap the playhead backward mid-drag or during manual ms nudges
    if state.dragging then return end
    if state.paused and state.manual_seek_lock_until and mp.get_time() < state.manual_seek_lock_until then
        return
    end
    state.time_pos = val
    if state.active then
        if (state.tl_zoom or 1.0) > 1.01 then
            ensure_playhead_in_view(source_to_timeline(val, state.active_section), get_timeline_duration())
        end
        sync_preview_speed(val)
        schedule_render()
    end
end)

mp.observe_property("pause", "bool", function(_, val)
    state.paused = val or false
    if not state.paused then
        state.manual_seek_lock_until = 0
    end
    if state.active then
        schedule_render()
    end
end)

mp.observe_property("duration", "number", function(_, val)
    if val and val > 0 and state.duration <= 0 then
        state.duration = val
        if #state.sections == 0 then
            init_sections()
        end
        if state.active then
            schedule_render()
        end
    end
end)

mp.observe_property("aid", "number", function(_, val)
    if val then
        state.selected_aid = val
        if state.active then schedule_render() end
    end
end)

mp.observe_property("mute", "bool", function(_, val)
    state.mute_audio = val or false
    if state.active then schedule_render() end
end)

mp.observe_property("track-list", "native", function(_, val)
    if val then
        refresh_audio_tracks()
        if state.active then schedule_render() end
    end
end)

mp.observe_property("osd-dimensions", "native", function()
    if state.active then
        render_ui()
    end
    if state.export_status then
        render_status_badge()
    end
end)

local function handle_file_loaded()
    local resolved = resolve_media_path()
    if not resolved or resolved == "" then return end

    if state.internal_switch then
        state.internal_switch  = false
        state.filepath         = resolved
        state.initialized_path = resolved
        state.duration         = mp.get_property_number("duration", 0) or state.duration
        local cur_src = state.sources[state.current_src_idx or 1]
        if cur_src then
            if state.duration > 0 then cur_src.duration = state.duration end
            state.keyframes = cur_src.keyframes or {}
            state.kf_probing = cur_src.kf_probing or false
        end
        refresh_audio_tracks()
        if state.pending_switch_pos ~= nil then
            local target = clamp(state.pending_switch_pos, 0, math.max(0, state.duration - 0.001))
            state.pending_switch_pos = nil
            state.time_pos = target
            mp.commandv("seek", string.format("%.6f", target), "absolute+exact")
        end
        if state.pending_switch_paused ~= nil then
            mp.set_property_bool("pause", state.pending_switch_paused)
            state.pending_switch_paused = nil
        end
        if state.active then
            sync_ab_loop()
            sync_preview_speed(state.time_pos)
            render_ui()
        end
        return
    end

    abort_keyframe_probe()

    local _, base, ext = split_path(resolved)
    local fname = ext ~= "" and (base .. "." .. ext) or base

    state.filepath         = resolved
    state.initialized_path = resolved
    state.duration         = mp.get_property_number("duration", 0) or 0
    state.time_pos         = mp.get_property_number("time-pos", 0) or 0
    state.paused           = mp.get_property_bool("pause", false)
    state.mute_audio       = mp.get_property_bool("mute", false)
    state.loop_active      = false
    state.current_src_idx  = 1
    stop_drag_poll()
    state.dragging           = nil
    state.speed_input_active = false
    state.speed_input_buf    = ""
    remove_speed_bindings()
    state.pending_seek_t     = nil
    if state.seek_flush_timer then
        state.seek_flush_timer:kill()
        state.seek_flush_timer = nil
    end
    state.keyframes        = {}
    state.last_skip_time   = 0
    state.last_export_path = nil
    state.tl_zoom          = 1.0
    state.tl_view_start    = 0
    state.undo_stack       = {}
    state.redo_stack       = {}

    state.sources = {
        {
            id              = 1,
            path            = resolved,
            filename        = fname,
            duration        = state.duration,
            width           = mp.get_property_number("width", 1920) or 1920,
            height          = mp.get_property_number("height", 1080) or 1080,
            fps             = mp.get_property_number("container-fps", 30) or 30,
            has_video       = true,
            has_audio       = true,
            video_ff_index  = nil,
            video_rel_index = 0,
            audio_tracks    = {},
            sub_tracks      = {},
            keyframes       = {},
            kf_probing      = false,
            kf_cmd          = nil,
            meta_cmd        = nil,
        }
    }

    refresh_audio_tracks()
    init_sections()
    probe_keyframes(state.filepath, 1)

    if state.active then
        sync_preview_speed(0)
        render_ui()
    end
end

mp.register_event("file-loaded", handle_file_loaded)

-- Handle cold-start launches (e.g. double-clicking a video file in Windows Explorer)
-- where file-loaded may fire before or right as the script finishes initializing.
mp.add_timeout(0.05, function()
    local current = resolve_media_path()
    if current and current ~= "" and state.initialized_path ~= current then
        handle_file_loaded()
    end
end)

mp.register_event("shutdown", function()
    stop_drag_poll()
    sync_video_margin(true)
    if state.seek_flush_timer then
        state.seek_flush_timer:kill()
        state.seek_flush_timer = nil
    end
    abort_keyframe_probe()
    if state.picker_cmd then
        mp.abort_async_command(state.picker_cmd)
    end
    if state.export_cmd then
        mp.abort_async_command(state.export_cmd)
    end
end)

-- Optionally suppress mpv's built-in left mouse double-click fullscreen (press 'f' instead)
if opts.disable_dblclick_fullscreen then
    mp.add_forced_key_binding("MBTN_LEFT_DBL", "trimmer-no-dblclick-fullscreen", function() end)
end

-- Register single entry toggle keybind (forced so mpv defaults never shadow it)
if opts.toggle_key and opts.toggle_key ~= "" then
    mp.add_forced_key_binding(opts.toggle_key, "trimmer-toggle", toggle_editor)
end
