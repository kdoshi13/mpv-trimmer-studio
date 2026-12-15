--[[
  trimmer.lua - Visual Multi-Segment Video Editor & Trimmer for mpv

  Features:
  - Normalized 1280x720 OSD UI built purely with mp.assdraw & mp.create_osd_overlay
  - Non-intrusive forced keybinds active only while editor is toggled open (default: `t`)
  - Multi-section timeline: split at playhead (`s`), draggable boundaries, exclude/drop (`DEL`)
  - Async ffprobe keyframe extraction, timeline tick marks, snap-to-keyframe & hover tooltip
  - Per-section speed controls with real-time mpv speed sync & optional cut skipping during preview
  - Precision transport bar: play/pause, frame-back-step, frame-step, prev/next section, A-B loop
  - Smart async FFmpeg export engine: auto-selects Lossless Copy (-c copy) vs. full
    -filter_complex pipeline (trim/setpts + atrim/asetpts + chained atempo + concat)
  - Audio track cycler (aid), mute (-an) toggle, and persistent OSD export status badge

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
    toggle_key        = "t",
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

    -- Speed controls
    speed_step        = 0.25,
    min_speed         = 0.25,
    max_speed         = 8.0,
    speed_presets     = "0.5,1.0,1.5,2.0,4.0",

    -- Behavior
    snap_to_keyframes        = true,
    snap_threshold_sec       = 0.75,
    skip_excluded_in_preview = true,
    min_section_duration     = 0.05,
    auto_resolve_portable_bins = true,  -- Auto-find ffmpeg/ffprobe/ffplay next to mpv
    preview_after_export     = false,   -- Auto-open exported file in ffplay on success

    -- Output & FFmpeg encoding
    output_dir        = "",             -- Empty = same directory as source video (supports ~~exe_dir/exports)
    output_suffix     = "_trimmed",
    output_format     = "",             -- Empty = preserve source extension (fallback: mp4)
    ffmpeg_path       = "ffmpeg",
    ffprobe_path      = "ffprobe",
    ffplay_path       = "ffplay",
    video_encoder     = "libx264",      -- e.g. libx264, libx265, h264_vaapi, hevc_vaapi
    video_crf         = 18,
    video_preset      = "medium",
    vaapi_device      = "/dev/dri/renderD128",
    vaapi_qp          = 20,
    audio_encoder     = "aac",
    audio_bitrate     = "192k",

    -- Visual theme (ASS BGR hex: BBGGRR)
    ui_scale           = 1.0,           -- Overall UI scale multiplier (0.5 - 2.5)
    font_name          = "sans-serif",
    panel_bg           = "18130E",      -- Deep slate
    panel_alpha        = "18",          -- Hex alpha (00 = opaque, FF = transparent)
    panel_border       = "3A3128",
    track_bg           = "221B15",
    text_color         = "F5F3F0",
    text_muted         = "A89E94",
    accent_color       = "3C9AE5",      -- Warm amber (#E59A3C in BGR)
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
    btn_success        = "4AA316",      -- Emerald (#16A34A)
}

options.read_options(opts, "trimmer")

--------------------------------------------------------------------------------
-- 2. Constants & Responsive Layout Geometry (Normalized 1280x720 Reference)
--------------------------------------------------------------------------------
local REF_W = 1280
local REF_H = 720

local LAYOUT = {
    tier         = "full",
    tight_h      = false,
    panel_x      = 30,
    panel_y      = 498,
    panel_w      = 1220,
    panel_h      = 206,

    track_x      = 48,
    track_w      = 1184,
    row_info_y   = 510,
    info_h       = 22,
    ruler_y      = 536,
    ruler_h      = 18,
    timeline_y   = 556,
    timeline_h   = 48,

    ctrl_y       = 612,
    btn_h        = 36,
    row_gap      = 8,
    btn_gap      = 6,
    btn_rows     = 2,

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
    time_pos           = 0,
    paused             = false,
    filepath           = nil,

    -- Dynamic aspect-correct virtual OSD dimensions (1:1 square pixels)
    canvas_w           = REF_W,
    canvas_h           = REF_H,
    osd_w              = REF_W,
    osd_h              = REF_H,
    ui_scale           = 1.0,

    -- Multi-section data
    sections           = {},
    next_section_id    = 1,
    active_section     = 1,

    -- Keyframes (populated asynchronously via ffprobe)
    keyframes          = {},
    kf_probing         = false,
    kf_cmd             = nil,
    snap_keyframes     = opts.snap_to_keyframes,

    -- Preview behavior
    skip_excluded      = opts.skip_excluded_in_preview,
    loop_active        = false,
    pre_editor_speed   = 1.0,
    last_skip_time     = 0,

    -- Audio & Export
    audio_tracks       = {},
    selected_aid       = nil,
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

    -- Pointer / Interaction
    mouse_x            = -1,
    mouse_y            = -1,
    dragging           = nil,       -- nil | { kind = "scrub"|"start"|"end", sec_idx = n, linked_idx = n|nil }
    hitboxes           = {},
    speed_presets      = {},
}

local forced_bindings = {}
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
    ffmpeg  = opts.ffmpeg_path,
    ffprobe = opts.ffprobe_path,
    ffplay  = opts.ffplay_path,
    portable_count = 0,
}

local function init_portable_binaries()
    local f_path, f_local = resolve_portable_binary(opts.ffmpeg_path, "ffmpeg")
    local p_path, p_local = resolve_portable_binary(opts.ffprobe_path, "ffprobe")
    local y_path, y_local = resolve_portable_binary(opts.ffplay_path, "ffplay")

    resolved_bins.ffmpeg  = f_path
    resolved_bins.ffprobe = p_path
    resolved_bins.ffplay  = y_path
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

local function parse_speed_presets(str)
    local list = {}
    for token in string.gmatch(str or "0.5,1.0,1.5,2.0,4.0", "[^,%s]+") do
        local num = tonumber(token)
        if num and num >= opts.min_speed and num <= opts.max_speed then
            table.insert(list, num)
        end
    end
    if #list == 0 then
        list = { 0.5, 1.0, 1.5, 2.0, 4.0 }
    end
    return list
end

state.speed_presets = parse_speed_presets(opts.speed_presets)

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

local function truncate_text(str, max_len)
    if not str then return "" end
    if max_len < 5 then max_len = 5 end
    if #str <= max_len then return str end
    return "..." .. string.sub(str, #str - max_len + 4)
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
    local hidpi      = clamp(mp.get_property_number("display-hidpi-scale", 1.0) or 1.0, 1.0, 3.0)
    local ref_scale  = math.min(ow / REF_W, oh / REF_H) * user_scale

    -- Keep text and buttons crisp & clickable on small windows (including 125%/150%/200% HiDPI)
    -- instead of shrinking to unreadable text, while guaranteeing the dock fits inside tiny windows.
    local scale = math.max(ref_scale, 0.90 * hidpi * user_scale)
    local max_scale_w = ow / 330
    local max_scale_h = oh / 215
    local fit_limit = math.min(max_scale_w, max_scale_h)
    scale = math.min(scale, math.max(0.35, fit_limit))

    local cw = math.max(240, math.floor(ow / scale + 0.5))
    local ch = math.max(190, math.floor(oh / scale + 0.5))
    return cw, ch, ow, oh, scale
end

local function compute_layout()
    local cw, ch, ow, oh, scale = compute_canvas()
    state.canvas_w = cw
    state.canvas_h = ch
    state.osd_w    = ow
    state.osd_h    = oh
    state.ui_scale = scale

    local margin_x = cw < 560 and 8 or (cw < 960 and 12 or 24)
    local margin_y = ch < 320 and 6 or (ch < 500 and 10 or 16)
    local max_panel_w = 1220
    local panel_w = math.min(cw - margin_x * 2, max_panel_w)
    if panel_w < 240 then panel_w = math.max(200, cw - 8) end
    local panel_x = math.floor((cw - panel_w) / 2)

    local tier = "full"
    if panel_w < 580 then
        tier = "mini"
    elseif panel_w < 960 then
        tier = "compact"
    end

    local pad_x   = tier == "mini" and 8 or (tier == "compact" and 12 or 18)
    local tight_h = (ch < 330)
    local pad_y   = tight_h and 7 or (tier == "mini" and 9 or 12)

    local info_h     = tight_h and 17 or (tier == "mini" and 19 or 22)
    local ruler_h    = tight_h and 13 or (tier == "full" and 18 or 15)
    local timeline_h = tight_h and 32 or (tier == "full" and 48 or (tier == "compact" and 40 or 36))
    local btn_h      = tight_h and 26 or (tier == "full" and 36 or (tier == "compact" and 32 or 30))
    local row_gap    = tight_h and 4 or (tier == "full" and 8 or 6)
    local btn_gap    = tier == "mini" and 4 or (tier == "compact" and 5 or 6)
    local btn_rows   = (tier == "mini") and 3 or 2

    local panel_h = pad_y * 2
        + info_h + 4
        + ruler_h + 2
        + timeline_h + row_gap
        + btn_rows * btn_h + (btn_rows - 1) * row_gap
    local panel_y = math.max(margin_y, ch - panel_h - margin_y)

    local track_x    = panel_x + pad_x
    local track_w    = math.max(120, panel_w - pad_x * 2)
    local row_info_y = panel_y + pad_y
    local ruler_y    = row_info_y + info_h + 4
    local timeline_y = ruler_y + ruler_h + 2
    local ctrl_y     = timeline_y + timeline_h + row_gap

    LAYOUT = {
        tier         = tier,
        tight_h      = tight_h,
        panel_x      = panel_x,
        panel_y      = panel_y,
        panel_w      = panel_w,
        panel_h      = panel_h,
        track_x      = track_x,
        track_w      = track_w,
        row_info_y   = row_info_y,
        info_h       = info_h,
        ruler_y      = ruler_y,
        ruler_h      = ruler_h,
        timeline_y   = timeline_y,
        timeline_h   = timeline_h,
        ctrl_y       = ctrl_y,
        btn_h        = btn_h,
        row_gap      = row_gap,
        btn_gap      = btn_gap,
        btn_rows     = btn_rows,
        handle_hit_w = tier == "mini" and 8 or 9,
    }
    return LAYOUT
end

local function time_to_x(t)
    if state.duration <= 0 then return LAYOUT.track_x end
    local ratio = clamp(t / state.duration, 0, 1)
    return LAYOUT.track_x + ratio * LAYOUT.track_w
end

local function x_to_time(x)
    if state.duration <= 0 then return 0 end
    local ratio = clamp((x - LAYOUT.track_x) / LAYOUT.track_w, 0, 1)
    return ratio * state.duration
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

local function find_nearest_keyframe(t)
    if not state.snap_keyframes or #state.keyframes == 0 then
        return t, false
    end
    -- Binary search for nearest keyframe
    local lo, hi = 1, #state.keyframes
    while lo < hi do
        local mid = math.floor((lo + hi) / 2)
        if state.keyframes[mid] < t then
            lo = mid + 1
        else
            hi = mid
        end
    end
    local best_kf = state.keyframes[lo]
    local best_diff = math.abs(best_kf - t)
    if lo > 1 then
        local prev_kf = state.keyframes[lo - 1]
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

local function build_unique_output_path()
    local src = state.filepath or "video.mp4"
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
    local ext = (opts.output_format ~= "" and opts.output_format) or src_ext
    ext = ext:gsub("^%.", "")

    local candidate = utils.join_path(out_dir, base .. opts.output_suffix .. "." .. ext)
    local counter = 1
    while utils.file_info(candidate) ~= nil do
        candidate = utils.join_path(out_dir, string.format("%s%s_%d.%s", base, opts.output_suffix, counter, ext))
        counter = counter + 1
    end
    return candidate
end

--------------------------------------------------------------------------------
-- 5. Section Model & Audio Track Management
--------------------------------------------------------------------------------
local function make_section(start_t, end_t, speed, excluded)
    local id = state.next_section_id
    state.next_section_id = state.next_section_id + 1
    return {
        id         = id,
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

local function find_section_at_time(t)
    for i, sec in ipairs(state.sections) do
        if t >= sec.start_time - 0.001 and t <= sec.end_time + 0.001 then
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
    if sec then
        mp.set_property_number("ab-loop-a", sec.start_time)
        mp.set_property_number("ab-loop-b", sec.end_time)
    end
end

local function refresh_audio_tracks()
    local tracks = mp.get_property_native("track-list") or {}
    local audio_list = {}
    local audio_rel_idx = 0
    local current_aid = mp.get_property_number("aid", nil)

    for _, tr in ipairs(tracks) do
        if tr.type == "audio" then
            table.insert(audio_list, {
                id       = tr.id,
                ff_a_idx = audio_rel_idx,
                lang     = tr.lang or "",
                title    = tr.title or "",
                selected = tr.selected or false,
            })
            if tr.selected then
                current_aid = tr.id
            end
            audio_rel_idx = audio_rel_idx + 1
        end
    end

    state.audio_tracks = audio_list
    if current_aid then
        state.selected_aid = current_aid
    elseif #audio_list > 0 then
        state.selected_aid = audio_list[1].id
    else
        state.selected_aid = nil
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

local function init_sections()
    state.sections = {}
    state.next_section_id = 1
    state.active_section = 1
    if state.duration > 0 then
        table.insert(state.sections, make_section(0, state.duration, 1.0, false))
    end
    sync_ab_loop()
end

--------------------------------------------------------------------------------
-- 6. Section Actions (Split, Exclude, Speed, Boundaries, Audio, Loop)
--------------------------------------------------------------------------------
local schedule_render -- forward declaration

local function sync_preview_speed(t)
    if not state.active or #state.sections == 0 then return end
    local pos = t or state.time_pos
    local _, sec = find_section_at_time(pos)

    if sec and not sec.excluded then
        local cur_speed = mp.get_property_number("speed", 1.0)
        if math.abs(cur_speed - sec.speed) > 0.005 then
            mp.set_property_number("speed", sec.speed)
        end
    elseif state.skip_excluded and not state.paused and not state.dragging then
        -- Jump over excluded sections or gaps during live playback
        local now = mp.get_time()
        if (now - state.last_skip_time) < 0.15 then return end

        local next_kept = nil
        for _, candidate in ipairs(state.sections) do
            if not candidate.excluded and candidate.start_time > pos + 0.02 then
                next_kept = candidate
                break
            end
        end

        if next_kept then
            state.last_skip_time = now
            mp.set_property_number("speed", next_kept.speed)
            mp.set_property_number("time-pos", next_kept.start_time)
        else
            -- Reached end of all kept sections
            local kept = get_kept_sections()
            if #kept > 0 and pos >= kept[#kept].end_time - 0.02 then
                state.last_skip_time = now
                mp.set_property_bool("pause", true)
            end
        end
    end
end

local function split_at_playhead()
    if state.duration <= 0 or #state.sections == 0 then return end
    local t = state.time_pos
    local snapped, did_snap = find_nearest_keyframe(t)
    if did_snap then t = snapped end

    local idx, sec = find_section_at_time(t)
    if not idx or not sec then
        mp.osd_message("Playhead is outside any section", 1.5)
        return
    end

    local min_d = opts.min_section_duration
    if (t - sec.start_time) < min_d or (sec.end_time - t) < min_d then
        mp.osd_message("Too close to section boundary to split", 1.5)
        return
    end

    local right_sec = make_section(t, sec.end_time, sec.speed, sec.excluded)
    sec.end_time = t
    table.insert(state.sections, idx + 1, right_sec)
    state.active_section = idx + 1

    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function toggle_exclude_active()
    local sec = get_active_section()
    if not sec then return end
    sec.excluded = not sec.excluded
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function set_active_section_speed(new_speed)
    local sec = get_active_section()
    if not sec then return end
    new_speed = clamp(math.floor(new_speed * 100 + 0.5) / 100, opts.min_speed, opts.max_speed)
    sec.speed = new_speed
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function step_active_section_speed(delta)
    local sec = get_active_section()
    if not sec then return end
    set_active_section_speed(sec.speed + delta)
end

local function set_active_boundary(edge)
    local sec = get_active_section()
    if not sec then return end
    local idx = state.active_section
    local t = state.time_pos
    local snapped, did_snap = find_nearest_keyframe(t)
    if did_snap then t = snapped end
    local min_d = opts.min_section_duration

    if edge == "start" then
        local prev = state.sections[idx - 1]
        local lo = prev and (prev.start_time + min_d) or 0
        local hi = sec.end_time - min_d
        local clamped = clamp(t, lo, hi)
        if prev and clamped < prev.end_time then
            prev.end_time = clamped
        end
        sec.start_time = clamped
    elseif edge == "end" then
        local nxt = state.sections[idx + 1]
        local lo = sec.start_time + min_d
        local hi = nxt and (nxt.end_time - min_d) or state.duration
        local clamped = clamp(t, lo, hi)
        if nxt and clamped > nxt.start_time then
            nxt.start_time = clamped
        end
        sec.end_time = clamped
    end

    sync_ab_loop()
    sync_preview_speed(state.time_pos)
    schedule_render()
end

local function select_section(idx, seek_to_start)
    if #state.sections == 0 then return end
    state.active_section = clamp(idx, 1, #state.sections)
    local sec = state.sections[state.active_section]
    if seek_to_start and sec then
        mp.set_property_number("time-pos", sec.start_time)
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

--------------------------------------------------------------------------------
-- 7. Async Keyframe Extraction (ffprobe)
--------------------------------------------------------------------------------
local function abort_keyframe_probe()
    if state.kf_cmd then
        mp.abort_async_command(state.kf_cmd)
        state.kf_cmd = nil
    end
    state.kf_probing = false
end

local function probe_keyframes(filepath)
    abort_keyframe_probe()
    state.keyframes = {}
    if not filepath or filepath == "" or is_uri(filepath) then
        return
    end

    state.kf_probing = true
    local args = {
        resolved_bins.ffprobe,
        "-v", "error",
        "-select_streams", "v",
        "-skip_frame", "nokey",
        "-show_entries", "frame=pkt_pts_time",
        "-of", "csv=p=0",
        filepath,
    }

    state.kf_cmd = mp.command_native_async({
        name           = "subprocess",
        playback_only  = false,
        capture_stdout = true,
        capture_stderr = true,
        args           = args,
    }, function(success, result, err)
        state.kf_cmd = nil
        state.kf_probing = false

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
        state.keyframes = kfs
        msg.info(string.format("Loaded %d keyframes for snapping", #kfs))
        schedule_render()
    end)
end

--------------------------------------------------------------------------------
-- 8. Smart FFmpeg Export Engine (Lossless Copy vs. Filtergraph Pipeline)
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

local function can_use_fast_copy(kept)
    if #kept ~= 1 then return false end
    return math.abs(kept[1].speed - 1.0) < 0.0005
end

local function build_export_command(kept, out_path)
    local src = state.filepath
    local has_audio = (not state.mute_audio) and (#state.audio_tracks > 0)
    local audio_tr = get_selected_audio_track()
    local audio_idx = audio_tr and audio_tr.ff_a_idx or 0

    -- Fast path: single kept section at 1.0x speed -> lossless stream copy
    if can_use_fast_copy(kept) then
        local sec = kept[1]
        local args = {
            resolved_bins.ffmpeg,
            "-y",
            "-ss", string.format("%.6f", sec.start_time),
            "-to", string.format("%.6f", sec.end_time),
            "-i", src,
            "-map", "0:v:0",
        }
        if has_audio then
            table.insert(args, "-map")
            table.insert(args, string.format("0:a:%d?", audio_idx))
        else
            table.insert(args, "-an")
        end
        table.insert(args, "-c")
        table.insert(args, "copy")
        table.insert(args, "-avoid_negative_ts")
        table.insert(args, "make_zero")
        table.insert(args, out_path)
        return args, "Lossless Copy"
    end

    -- Filtergraph path: multi-section stitch or custom speed segments
    local chains = {}
    local concat_inputs = {}

    for i, sec in ipairs(kept) do
        local idx = i - 1
        local v_chain = string.format(
            "[0:v:0]trim=start=%.6f:end=%.6f,setpts=(PTS-STARTPTS)/%.6f[v%d]",
            sec.start_time, sec.end_time, sec.speed, idx
        )
        table.insert(chains, v_chain)

        if has_audio then
            local atempo = build_atempo_chain(sec.speed)
            local a_chain = string.format(
                "[0:a:%d]atrim=start=%.6f:end=%.6f,asetpts=PTS-STARTPTS%s[a%d]",
                audio_idx, sec.start_time, sec.end_time, atempo, idx
            )
            table.insert(chains, a_chain)
            table.insert(concat_inputs, string.format("[v%d][a%d]", idx, idx))
        else
            table.insert(concat_inputs, string.format("[v%d]", idx))
        end
    end

    local is_vaapi = opts.video_encoder:match("_vaapi$") ~= nil
    local v_out_label = "[outv]"
    local concat_line
    if has_audio then
        concat_line = string.format(
            "%sconcat=n=%d:v=1:a=1[outv][outa]",
            table.concat(concat_inputs, ""), #kept
        )
    else
        concat_line = string.format(
            "%sconcat=n=%d:v=1:a=0[outv]",
            table.concat(concat_inputs, ""), #kept
        )
    end
    table.insert(chains, concat_line)

    if is_vaapi then
        table.insert(chains, "[outv]format=nv12,hwupload[outv_hw]")
        v_out_label = "[outv_hw]"
    end

    local filter_complex = table.concat(chains, ";")
    local args = { resolved_bins.ffmpeg, "-y" }

    if is_vaapi then
        table.insert(args, "-vaapi_device")
        table.insert(args, opts.vaapi_device)
    end

    table.insert(args, "-i")
    table.insert(args, src)
    table.insert(args, "-filter_complex")
    table.insert(args, filter_complex)
    table.insert(args, "-map")
    table.insert(args, v_out_label)

    if has_audio then
        table.insert(args, "-map")
        table.insert(args, "[outa]")
    else
        table.insert(args, "-an")
    end

    table.insert(args, "-c:v")
    table.insert(args, opts.video_encoder)

    if is_vaapi then
        table.insert(args, "-qp")
        table.insert(args, tostring(opts.vaapi_qp))
    else
        table.insert(args, "-crf")
        table.insert(args, tostring(opts.video_crf))
        table.insert(args, "-preset")
        table.insert(args, opts.video_preset)
        table.insert(args, "-pix_fmt")
        table.insert(args, "yuv420p")
    end

    if has_audio then
        table.insert(args, "-c:a")
        table.insert(args, opts.audio_encoder)
        table.insert(args, "-b:a")
        table.insert(args, opts.audio_bitrate)
    end

    table.insert(args, "-movflags")
    table.insert(args, "+faststart")
    table.insert(args, out_path)

    return args, "Filtergraph"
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

    local out_path = build_unique_output_path()
    local args, mode_label = build_export_command(kept, out_path)

    state.export_running    = true
    state.export_start_wall = mp.get_time()
    state.export_mode       = mode_label
    state.export_out_path   = out_path
    state.export_status     = "running"
    state.export_message    = string.format("Exporting (%s)...", mode_label)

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
        export_ticker:stop()
        state.export_cmd = nil
        state.export_running = false

        local elapsed = mp.get_time() - state.export_start_wall
        if success and result and result.status == 0 then
            state.last_export_path = out_path
            state.export_status    = "success"
            state.export_message   = string.format("Export Complete (%s · %.1fs)", mode_label, elapsed)
            msg.info("Export succeeded: " .. out_path)
            if opts.preview_after_export then
                preview_last_export()
            end
            state.export_clear_timer = mp.add_timeout(8, clear_export_status)
        else
            state.export_status  = "error"
            local detail = err or (result and result.stderr and result.stderr:match("[^\r\n]+$")) or "ffmpeg failed"
            state.export_message = "Export Failed: " .. truncate_text(detail, 46)
            msg.error("FFmpeg export failed:\n" .. tostring(result and result.stderr or err))
            state.export_clear_timer = mp.add_timeout(10, clear_export_status)
        end

        render_status_badge()
        schedule_render()
    end)
end

--------------------------------------------------------------------------------
-- 9. Modular ASS Drawing & Hit-Box Helpers
--------------------------------------------------------------------------------
local function draw_rect(ass, x, y, w, h, fill, alpha, radius, border_color, border_w)
    if w <= 0 or h <= 0 then return end
    ass:new_event()
    ass:pos(0, 0)
    local bw = border_w or 0
    local bc = border_color or opts.panel_border
    local ba = bw > 0 and "00" or "FF"
    ass:append(string.format(
        "{\\an7\\bord%.1f\\shad0\\1c&H%s&\\1a&H%s&\\3c&H%s&\\3a&H%s&}",
        bw, fill or opts.panel_bg, alpha or "00", bc, ba
    ))
    ass:draw_start()
    local r = radius and math.min(radius, math.floor(w / 2), math.floor(h / 2)) or 0
    if r >= 1 then
        ass:round_rect_cw(x, y, x + w, y + h, r)
    else
        ass:rect_cw(x, y, x + w, y + h)
    end
    ass:draw_stop()
end

local function draw_text(ass, x, y, text, size, color, align, bold, alpha)
    ass:new_event()
    ass:pos(x, y)
    local fs = math.max(9, math.floor((size or 14) + 0.5))
    ass:append(string.format(
        "{\\an%d\\fn%s\\fs%d\\b%d\\bord0\\shad0\\1c&H%s&\\1a&H%s&}%s",
        align or 7,
        opts.font_name,
        fs,
        bold and 1 or 0,
        color or opts.text_color,
        alpha or "00",
        ass_escape(text)
    ))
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
    local fill = opts.btn_bg
    local text_col = opts.text_color
    local border_col = opts.panel_border

    if cfg.disabled then
        fill = opts.track_bg
        text_col = opts.text_muted
    elseif cfg.active then
        fill = cfg.active_color or opts.btn_active
        border_col = fill
        text_col = cfg.active_text or "120E0B"
    elseif cfg.variant == "primary" then
        fill = hovered and "54AEF2" or opts.accent_color
        border_col = fill
        text_col = "120E0B"
    elseif cfg.variant == "danger" then
        fill = hovered and "5A54E6" or opts.btn_danger
        border_col = fill
    elseif hovered then
        fill = opts.btn_hover
        border_col = opts.text_muted
    end

    draw_rect(ass, x, y, w, h, fill, "08", 4, border_col, 1)
    draw_text(ass, x + w / 2, y + h / 2, label, cfg.font_size or 13, text_col, 5, cfg.bold or cfg.active or cfg.variant == "primary")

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
            active_color = item.active_color,
            active_text  = item.active_text,
            disabled     = item.disabled,
            variant      = item.variant,
            bold         = item.bold,
            font_size    = item.font_size or font_size,
            on_click     = item.on_click,
        })
        cur_x = cur_x + w + gap
    end
end

local function draw_excluded_hatch(ass, x, y, w, h)
    if w < 8 or h < 8 then return end
    ass:new_event()
    ass:pos(0, 0)
    ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H90&}", opts.text_muted))
    ass:draw_start()
    local step = 12
    local slant = math.min(12, h - 4)
    for sx = x + 6, x + w - 4, step do
        local x1 = sx
        local x2 = math.min(sx + 2, x + w)
        local bx1 = math.max(x, sx - slant)
        local bx2 = math.min(x + w, bx1 + 2)
        ass:move_to(x1, y + 2)
        ass:line_to(x2, y + 2)
        ass:line_to(bx2, y + h - 2)
        ass:line_to(bx1, y + h - 2)
    end
    ass:draw_stop()
end

--------------------------------------------------------------------------------
-- 10. Persistent OSD Export Status Badge Renderer (Responsive)
--------------------------------------------------------------------------------
render_status_badge = function()
    if not state.export_status then
        status_overlay:remove()
        return
    end

    local cw, ch = compute_canvas()
    status_overlay.res_x = cw
    status_overlay.res_y = ch

    local ass = assdraw.ass_new()
    local margin = cw < 560 and 8 or 16
    local bw = math.min(460, math.max(220, cw - margin * 2))
    local bh = ch < 320 and 50 or 62
    local bx = cw - bw - margin
    local by = margin

    local accent = opts.accent_color
    if state.export_status == "success" then
        accent = opts.btn_success
    elseif state.export_status == "error" then
        accent = opts.btn_danger
    end

    draw_rect(ass, bx, by, bw, bh, opts.panel_bg, "12", 6, accent, 1.5)

    local headline = state.export_message
    if state.export_status == "running" then
        local elapsed = mp.get_time() - state.export_start_wall
        headline = string.format("Exporting (%s) · %.1fs", state.export_mode, elapsed)
    end

    local head_fs = bw < 300 and 12 or (bw < 380 and 13 or 15)
    local path_fs = bw < 300 and 10 or 12
    local max_chars = math.max(18, math.floor((bw - 28) / (path_fs * 0.62)))

    draw_text(ass, bx + 12, by + (bh < 56 and 8 or 11), truncate_text(headline, max_chars), head_fs, accent, 7, true)
    draw_text(ass, bx + 12, by + (bh < 56 and 28 or 35), truncate_text(state.export_out_path, max_chars), path_fs, opts.text_muted, 7, false)

    status_overlay.data = ass.text
    status_overlay:update()
end

--------------------------------------------------------------------------------
-- 11. Main Editor OSD Renderer (Aspect-Correct Responsive Tiers)
--------------------------------------------------------------------------------
local function render_ui()
    render_scheduled = false
    if not state.active then
        main_overlay:remove()
        return
    end

    local L = compute_layout()
    main_overlay.res_x = state.canvas_w
    main_overlay.res_y = state.canvas_h

    state.hitboxes = {}
    local ass = assdraw.ass_new()
    local tier = L.tier

    -- Outer dock panel
    draw_rect(ass, L.panel_x, L.panel_y, L.panel_w, L.panel_h, opts.panel_bg, opts.panel_alpha, 8, opts.panel_border, 1.2)

    ----------------------------------------------------------------------------
    -- Row 1: Active Section Inspector & Export Summary
    ----------------------------------------------------------------------------
    local sec = get_active_section()
    local kept = get_kept_sections()
    local fast_copy = can_use_fast_copy(kept)
    local export_mode_full  = (#kept == 0 and "Nothing to Export") or (fast_copy and "Lossless Copy" or "Filtergraph")
    local export_mode_short = (#kept == 0 and "None") or (fast_copy and "Copy" or "Filter")

    local info_fs = tier == "full" and 14 or (tier == "compact" and 12 or 11)
    local info_y  = L.row_info_y + math.floor(L.info_h / 2)

    if sec then
        local orig_dur   = math.max(0, sec.end_time - sec.start_time)
        local adj_dur    = orig_dur / sec.speed
        local status_lbl = sec.excluded and "CUT" or "KEPT"
        local info_left
        if tier == "full" then
            info_left = string.format(
                "Section %d/%d [%s]   Start %s   End %s   Orig %s   Adj %s   %s",
                state.active_section,
                #state.sections,
                sec.excluded and "DROPPED" or "KEPT",
                format_time(sec.start_time),
                format_time(sec.end_time),
                format_time(orig_dur),
                format_time(adj_dur),
                format_speed(sec.speed)
            )
        elseif tier == "compact" then
            info_left = string.format(
                "#%d/%d [%s] %s-%s · %s (%s)",
                state.active_section,
                #state.sections,
                status_lbl,
                format_time(sec.start_time),
                format_time(sec.end_time),
                format_speed(sec.speed),
                format_time_short(adj_dur)
            )
        else
            if L.track_w < 380 then
                info_left = string.format(
                    "#%d/%d %s %s-%s %s",
                    state.active_section,
                    #state.sections,
                    status_lbl,
                    format_time_short(sec.start_time),
                    format_time_short(sec.end_time),
                    format_speed(sec.speed)
                )
            else
                info_left = string.format(
                    "#%d/%d [%s] %s-%s · %s",
                    state.active_section,
                    #state.sections,
                    status_lbl,
                    format_time_short(sec.start_time),
                    format_time_short(sec.end_time),
                    format_speed(sec.speed)
                )
            end
        end
        draw_text(ass, L.track_x, info_y, info_left, info_fs, opts.text_color, 4, true)
    else
        draw_text(ass, L.track_x, info_y, "No media loaded", info_fs, opts.text_muted, 4, false)
    end

    local kf_info = state.kf_probing and "KF..." or string.format("%d KF", #state.keyframes)
    local info_right
    if tier == "full" then
        info_right = string.format(
            "%s  ·  %d/%d Kept  ·  Out %s  ·  %s",
            kf_info, #kept, #state.sections, format_time(get_total_export_duration()), export_mode_full
        )
    elseif tier == "compact" then
        info_right = string.format(
            "%d/%d Kept · Out %s · %s",
            #kept, #state.sections, format_time(get_total_export_duration()), export_mode_short
        )
    elseif L.track_w < 380 then
        info_right = string.format("Out %s", format_time_short(get_total_export_duration()))
    else
        info_right = string.format(
            "Out %s · %s",
            format_time_short(get_total_export_duration()), export_mode_short
        )
    end
    draw_text(ass, L.track_x + L.track_w, info_y, info_right, math.max(10, info_fs - 1), opts.text_muted, 6, false)

    ----------------------------------------------------------------------------
    -- Row 2: Time Ruler & Scrub Strip
    ----------------------------------------------------------------------------
    draw_rect(ass, L.track_x, L.ruler_y, L.track_w, L.ruler_h, opts.track_bg, "20", 3)

    if state.duration > 0 then
        local ticks = tier == "full" and 8 or (tier == "compact" and 4 or 2)
        local ruler_fs = L.tight_h and 10 or (tier == "full" and 11 or 10)
        for i = 0, ticks do
            local frac = i / ticks
            local tx = L.track_x + frac * L.track_w
            local ts = frac * state.duration
            draw_rect(ass, tx, L.ruler_y + L.ruler_h - 4, 1, 4, opts.text_muted, "60", 0)
            local align = (i == 0 and 7) or (i == ticks and 9) or 8
            local lbl = (tier == "mini") and format_time_short(ts) or format_time(ts)
            draw_text(ass, tx, L.ruler_y + 1, lbl, ruler_fs, opts.text_muted, align, false)
        end
    end

    ----------------------------------------------------------------------------
    -- Row 3: Multi-Section Timeline Track
    ----------------------------------------------------------------------------
    draw_rect(ass, L.track_x, L.timeline_y, L.track_w, L.timeline_h, opts.track_bg, "10", 4, opts.panel_border, 1)

    for i, s in ipairs(state.sections) do
        local sx = time_to_x(s.start_time)
        local ex = time_to_x(s.end_time)
        local sw = math.max(4, ex - sx)
        local is_active = (i == state.active_section)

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
        draw_rect(ass, sx, L.timeline_y + 2, sw, L.timeline_h - 4, fill, s.excluded and "30" or "18", 3, border_col, border_w)

        if s.excluded then
            draw_excluded_hatch(ass, sx, L.timeline_y + 2, sw, L.timeline_h - 4)
        end

        -- Draggable left/right boundary grips
        local grip_col = is_active and opts.seg_active_border or opts.text_muted
        local grip_alpha = is_active and "00" or "88"
        if sw >= 14 and L.timeline_h >= 24 then
            local grip_pad = math.max(6, math.floor(L.timeline_h * 0.24))
            draw_rect(ass, sx + 2, L.timeline_y + grip_pad, 3, L.timeline_h - grip_pad * 2, grip_col, grip_alpha, 1)
            draw_rect(ass, ex - 5, L.timeline_y + grip_pad, 3, L.timeline_h - grip_pad * 2, grip_col, grip_alpha, 1)
        end

        -- Speed / status badge inside segment block
        local badge_label = s.excluded and "CUT" or format_speed(s.speed)
        if sw >= 74 and L.timeline_h >= 40 then
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2 - 7,
                string.format("#%d  %s", i, badge_label),
                tier == "full" and 13 or 12,
                s.excluded and opts.text_muted or opts.text_color,
                5,
                true
            )
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2 + 9,
                format_time((s.end_time - s.start_time) / s.speed),
                10,
                opts.text_color,
                5,
                false,
                "40"
            )
        elseif sw >= 30 then
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2,
                badge_label,
                tier == "mini" and 11 or 12,
                s.excluded and opts.text_muted or opts.text_color,
                5,
                true
            )
        end
    end

    -- Keyframe tick marks overlaid along timeline
    if #state.keyframes > 0 and state.duration > 0 then
        local last_kf_x = -999
        local tick_h = math.min(9, math.floor(L.timeline_h * 0.22))
        ass:new_event()
        ass:pos(0, 0)
        ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H65&}", opts.keyframe_color))
        ass:draw_start()
        for _, kf in ipairs(state.keyframes) do
            local kx = time_to_x(kf)
            if (kx - last_kf_x) >= 3.0 then
                ass:rect_cw(kx - 0.6, L.timeline_y + 1, kx + 0.6, L.timeline_y + 1 + tick_h)
                ass:rect_cw(kx - 0.6, L.timeline_y + L.timeline_h - 1 - tick_h, kx + 0.6, L.timeline_y + L.timeline_h - 1)
                last_kf_x = kx
            end
        end
        ass:draw_stop()
    end

    -- Playhead line + cap
    if state.duration > 0 then
        local px = time_to_x(state.time_pos)
        draw_rect(ass, px - 1, L.ruler_y, 2, (L.timeline_y + L.timeline_h) - L.ruler_y + 3, opts.playhead_color, "00", 0)
        ass:new_event()
        ass:pos(0, 0)
        ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H00&}", opts.playhead_color))
        ass:draw_start()
        ass:move_to(px - 5, L.ruler_y - 2)
        ass:line_to(px + 5, L.ruler_y - 2)
        ass:line_to(px, L.ruler_y + 6)
        ass:draw_stop()
    end

    -- Hover Timestamp & Keyframe Tooltip (floats cleanly above dock, never collides with info text)
    if state.duration > 0 and point_in_rect(state.mouse_x, state.mouse_y, L.track_x, L.ruler_y, L.track_w, L.ruler_h + L.timeline_h + 4) then
        local raw_t = x_to_time(state.mouse_x)
        local disp_t, is_kf = find_nearest_keyframe(raw_t)
        local h_idx = find_section_at_time(disp_t)
        local tip_text = format_time(disp_t, true)
        if is_kf then tip_text = tip_text .. " [KF]" end
        if h_idx then tip_text = tip_text .. string.format(" · #%d", h_idx) end

        local tip_fs = tier == "mini" and 11 or 12
        local tip_w  = math.min(L.track_w, math.max(116, math.floor(#tip_text * tip_fs * 0.64 + 18)))
        local tip_h  = tier == "mini" and 20 or 23
        local tip_x  = clamp(state.mouse_x - tip_w / 2, L.track_x, L.track_x + L.track_w - tip_w)
        local tip_y  = math.max(4, L.panel_y - tip_h - 5)

        draw_rect(ass, state.mouse_x, L.ruler_y, 1, L.ruler_h + L.timeline_h, opts.text_color, "88", 0)
        draw_rect(ass, tip_x, tip_y, tip_w, tip_h, opts.panel_bg, "05", 4, is_kf and opts.keyframe_color or opts.accent_color, 1)
        draw_text(ass, tip_x + tip_w / 2, tip_y + tip_h / 2, tip_text, tip_fs, is_kf and opts.keyframe_color or opts.text_color, 5, true)
    end

    ----------------------------------------------------------------------------
    -- Control & Speed Rows (Proportional Flex Layout — Zero Overlap at Any Width)
    ----------------------------------------------------------------------------
    local cur_spd = sec and sec.speed or 1.0
    local is_excluded = sec and sec.excluded or false
    local audio_tr = get_selected_audio_track()
    local audio_lbl_full = "Audio: None"
    local audio_lbl_short = "Aud:-"
    if audio_tr then
        local tag = audio_tr.lang ~= "" and audio_tr.lang or (audio_tr.title ~= "" and truncate_text(audio_tr.title, 7) or "trk")
        audio_lbl_full  = string.format("Audio: #%d (%s)", audio_tr.id, tag)
        audio_lbl_short = string.format("A:#%d", audio_tr.id)
    end

    local btn_fs = tier == "full" and 13 or (tier == "compact" and 12 or 11)
    local row1_y = L.ctrl_y
    local row2_y = row1_y + L.btn_h + L.row_gap
    local row3_y = row2_y + L.btn_h + L.row_gap

    local function make_export_btn(label_ready, weight)
        if state.export_running then
            return {
                id       = "cancel_export",
                label    = tier == "mini" and "Cancel" or "Cancel Export...",
                weight   = weight,
                variant  = "danger",
                bold     = true,
                on_click = cancel_export,
            }
        end
        return {
            id       = "export",
            label    = (#kept == 0) and "No Cuts" or label_ready,
            weight   = weight,
            variant  = "primary",
            disabled = (#kept == 0),
            on_click = run_export,
        }
    end

    if tier == "full" or tier == "compact" then
        local full = (tier == "full")
        local row_ctrl = {
            { id = "play",      label = state.paused and "Play" or "Pause", weight = full and 1.25 or 1.2, on_click = function() mp.command("cycle pause") end },
            { id = "step_back", label = "-1f",                              weight = 0.72,                 on_click = function() mp.command("frame-back-step") end },
            { id = "step_fwd",  label = "+1f",                              weight = 0.72,                 on_click = function() mp.command("frame-step") end },
            { id = "prev_sec",  label = full and "< Sec" or "<",            weight = full and 0.95 or 0.7, disabled = state.active_section <= 1, on_click = function() select_section(state.active_section - 1, true) end },
            { id = "next_sec",  label = full and "Sec >" or ">",            weight = full and 0.95 or 0.7, disabled = state.active_section >= #state.sections, on_click = function() select_section(state.active_section + 1, true) end },
            { id = "loop",      label = full and (state.loop_active and "Loop: ON" or "Loop: OFF") or "Loop", weight = full and 1.4 or 1.1, active = state.loop_active, on_click = toggle_loop },
            { id = "split",     label = full and "Split (s)" or "Split",    weight = full and 1.35 or 1.15, on_click = split_at_playhead },
            { id = "set_in",    label = full and "In [" or "[",             weight = full and 0.95 or 0.65, on_click = function() set_active_boundary("start") end },
            { id = "set_out",   label = full and "Out ]" or "]",            weight = full and 1.0 or 0.65,  on_click = function() set_active_boundary("end") end },
            { id = "exclude",   label = is_excluded and (full and "Restore" or "Keep") or (full and "Cut/Drop" or "Cut"), weight = full and 1.4 or 1.05, variant = is_excluded and nil or "danger", active = is_excluded, active_color = opts.btn_success, on_click = toggle_exclude_active },
            { id = "snap",      label = full and (state.snap_keyframes and "Snap KF: ON" or "Snap KF: OFF") or "KF", weight = full and 1.65 or 0.85, active = state.snap_keyframes, on_click = toggle_snap },
            { id = "skip_cuts", label = full and (state.skip_excluded and "Skip Cuts: ON" or "Skip Cuts: OFF") or "Skip", weight = full and 1.75 or 1.05, active = state.skip_excluded, on_click = toggle_skip_excluded },
            { id = "reset",     label = full and "Reset" or "Rst",          weight = full and 1.1 or 0.85, on_click = function() init_sections(); sync_preview_speed(); schedule_render() end },
        }
        layout_button_row(ass, row_ctrl, L.track_x, row1_y, L.track_w, L.btn_h, L.btn_gap, btn_fs)

        local row_speed = {
            { id = "spd_minus", label = "-", weight = 0.6, disabled = not sec or cur_spd <= opts.min_speed, on_click = function() step_active_section_speed(-opts.speed_step) end },
            { id = "spd_plus",  label = "+", weight = 0.6, disabled = not sec or cur_spd >= opts.max_speed, on_click = function() step_active_section_speed(opts.speed_step) end },
        }
        for i, preset in ipairs(state.speed_presets) do
            if i <= 5 then
                local is_cur = sec and math.abs(cur_spd - preset) < 0.005
                table.insert(row_speed, {
                    id       = "spd_p_" .. i,
                    label    = format_speed(preset),
                    weight   = 0.9,
                    active   = is_cur,
                    on_click = function() set_active_section_speed(preset) end,
                })
            end
        end
        table.insert(row_speed, {
            id       = "audio_cycle",
            label    = full and audio_lbl_full or audio_lbl_short,
            weight   = full and 2.3 or 1.15,
            disabled = #state.audio_tracks == 0,
            on_click = cycle_audio_track,
        })
        table.insert(row_speed, {
            id           = "mute",
            label        = full and (state.mute_audio and "Mute: ON" or "Mute: OFF") or "Mute",
            weight       = full and 1.45 or 1.1,
            active       = state.mute_audio,
            active_color = opts.btn_danger,
            active_text  = opts.text_color,
            on_click     = toggle_mute,
        })
        table.insert(row_speed, make_export_btn(full and ("Export · " .. export_mode_short) or "Export", full and 2.45 or 1.85))
        table.insert(row_speed, {
            id       = "preview_out",
            label    = full and "ffplay (p)" or "ffplay",
            weight   = full and 1.3 or 1.2,
            disabled = not state.last_export_path,
            on_click = preview_last_export,
        })
        table.insert(row_speed, {
            id       = "close",
            label    = full and "Close (t)" or "Close",
            weight   = full and 1.3 or 1.1,
            on_click = function() mp.commandv("script-binding", "trimmer-toggle") end,
        })
        layout_button_row(ass, row_speed, L.track_x, row2_y, L.track_w, L.btn_h, L.btn_gap, btn_fs)
    else
        -- Mini / Portrait tier: 3 uncluttered rows so buttons stay wide & readable even at 320px width
        local row_a = {
            { id = "play",      label = state.paused and "Play" or "Pause", weight = 1.4, on_click = function() mp.command("cycle pause") end },
            { id = "step_back", label = "-1f",                              weight = 0.9, on_click = function() mp.command("frame-back-step") end },
            { id = "step_fwd",  label = "+1f",                              weight = 0.9, on_click = function() mp.command("frame-step") end },
            { id = "prev_sec",  label = "<",                                weight = 0.8, disabled = state.active_section <= 1, on_click = function() select_section(state.active_section - 1, true) end },
            { id = "next_sec",  label = ">",                                weight = 0.8, disabled = state.active_section >= #state.sections, on_click = function() select_section(state.active_section + 1, true) end },
            { id = "split",     label = "Split",                            weight = 1.3, on_click = split_at_playhead },
            { id = "set_in",    label = "[",                                weight = 0.75, on_click = function() set_active_boundary("start") end },
            { id = "set_out",   label = "]",                                weight = 0.75, on_click = function() set_active_boundary("end") end },
        }
        layout_button_row(ass, row_a, L.track_x, row1_y, L.track_w, L.btn_h, L.btn_gap, btn_fs)

        local row_b = {
            { id = "exclude",   label = is_excluded and "Keep" or "Cut", weight = 1.15, variant = is_excluded and nil or "danger", active = is_excluded, active_color = opts.btn_success, on_click = toggle_exclude_active },
            { id = "loop",      label = "Loop",                          weight = 1.05, active = state.loop_active, on_click = toggle_loop },
            { id = "snap",      label = "KF",                            weight = 0.85, active = state.snap_keyframes, on_click = toggle_snap },
            { id = "skip_cuts", label = "Skip",                          weight = 1.0,  active = state.skip_excluded, on_click = toggle_skip_excluded },
            { id = "spd_minus", label = "-",                             weight = 0.7,  disabled = not sec or cur_spd <= opts.min_speed, on_click = function() step_active_section_speed(-opts.speed_step) end },
            { id = "spd_plus",  label = "+",                             weight = 0.7,  disabled = not sec or cur_spd >= opts.max_speed, on_click = function() step_active_section_speed(opts.speed_step) end },
        }
        -- Show 3 core speed presets in mini tier to keep button targets wide
        local mini_presets = { 0.5, 1.0, 2.0 }
        for i, preset in ipairs(mini_presets) do
            local is_cur = sec and math.abs(cur_spd - preset) < 0.005
            table.insert(row_b, {
                id       = "spd_m_" .. i,
                label    = format_speed(preset),
                weight   = 0.95,
                active   = is_cur,
                on_click = function() set_active_section_speed(preset) end,
            })
        end
        layout_button_row(ass, row_b, L.track_x, row2_y, L.track_w, L.btn_h, L.btn_gap, btn_fs)

        local row_c = {
            { id = "audio_cycle", label = audio_lbl_short, weight = 1.1, disabled = #state.audio_tracks == 0, on_click = cycle_audio_track },
            { id = "mute",        label = "Mute",          weight = 1.05, active = state.mute_audio, active_color = opts.btn_danger, active_text = opts.text_color, on_click = toggle_mute },
            { id = "reset",       label = "Rst",           weight = 0.85, on_click = function() init_sections(); sync_preview_speed(); schedule_render() end },
            make_export_btn("Export (" .. export_mode_short .. ")", 2.4),
            { id = "preview_out", label = "ffplay",        weight = 1.15, disabled = not state.last_export_path, on_click = preview_last_export },
            { id = "close",       label = "Close",         weight = 1.05, on_click = function() mp.commandv("script-binding", "trimmer-toggle") end },
        }
        layout_button_row(ass, row_c, L.track_x, row3_y, L.track_w, L.btn_h, L.btn_gap, btn_fs)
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

    -- Prioritize active section handles first so overlapping edges favor selection
    local order = {}
    if state.sections[state.active_section] then
        table.insert(order, state.active_section)
    end
    for i = 1, #state.sections do
        if i ~= state.active_section then
            table.insert(order, i)
        end
    end

    for _, i in ipairs(order) do
        local s = state.sections[i]
        local sx = time_to_x(s.start_time)
        local ex = time_to_x(s.end_time)
        local sw = ex - sx
        local hit_w = math.min(L.handle_hit_w, math.max(3, sw * 0.35))
        local dist_s = math.abs(mx - sx)
        local dist_e = math.abs(mx - ex)

        if dist_s <= hit_w and dist_s <= dist_e then
            local prev = state.sections[i - 1]
            local linked = (prev and math.abs(prev.end_time - s.start_time) < 0.02) and (i - 1) or nil
            return { kind = "start", sec_idx = i, linked_idx = linked }
        end
        if dist_e <= hit_w then
            local nxt = state.sections[i + 1]
            local linked = (nxt and math.abs(nxt.start_time - s.end_time) < 0.02) and (i + 1) or nil
            return { kind = "end", sec_idx = i, linked_idx = linked }
        end
    end
    return nil
end

local function apply_drag(mx)
    local drag = state.dragging
    if not drag or state.duration <= 0 then return end

    local raw_t = x_to_time(mx)
    local t, _ = find_nearest_keyframe(raw_t)
    local min_d = opts.min_section_duration

    if drag.kind == "scrub" then
        mp.set_property_number("time-pos", t)
        state.time_pos = t
    elseif drag.kind == "start" then
        local sec = state.sections[drag.sec_idx]
        if not sec then return end
        local prev = state.sections[drag.sec_idx - 1]
        local lo = 0
        if drag.linked_idx and prev then
            lo = prev.start_time + min_d
        elseif prev then
            lo = prev.end_time
        end
        local hi = sec.end_time - min_d
        local clamped = clamp(t, lo, hi)
        sec.start_time = clamped
        if drag.linked_idx and prev then
            prev.end_time = clamped
        end
        mp.set_property_number("time-pos", clamped)
        sync_ab_loop()
    elseif drag.kind == "end" then
        local sec = state.sections[drag.sec_idx]
        if not sec then return end
        local nxt = state.sections[drag.sec_idx + 1]
        local lo = sec.start_time + min_d
        local hi = state.duration
        if drag.linked_idx and nxt then
            hi = nxt.end_time - min_d
        elseif nxt then
            hi = nxt.start_time
        end
        local clamped = clamp(t, lo, hi)
        sec.end_time = clamped
        if drag.linked_idx and nxt then
            nxt.start_time = clamped
        end
        mp.set_property_number("time-pos", clamped)
        sync_ab_loop()
    end

    schedule_render()
end

local function on_mouse_move()
    if not state.active then return end
    state.mouse_x, state.mouse_y = get_mouse_osd()
    if state.dragging then
        apply_drag(state.mouse_x)
    else
        schedule_render()
    end
end

local function on_mouse_left(event)
    if not state.active then return end
    state.mouse_x, state.mouse_y = get_mouse_osd()

    if event.event == "up" then
        if state.dragging then
            state.dragging = nil
            sync_preview_speed()
            schedule_render()
        end
        return
    end

    if event.event ~= "down" then return end

    local mx, my = state.mouse_x, state.mouse_y
    local L = LAYOUT

    -- 1. Check UI buttons first
    for i = #state.hitboxes, 1, -1 do
        local hb = state.hitboxes[i]
        if point_in_rect(mx, my, hb.x, hb.y, hb.w, hb.h) then
            if hb.on_click then hb.on_click() end
            return
        end
    end

    -- 2. Check draggable section boundary handles
    local handle = find_handle_hit(mx, my)
    if handle then
        state.active_section = handle.sec_idx
        state.dragging = handle
        apply_drag(mx)
        return
    end

    -- 3. Check ruler scrub strip
    if point_in_rect(mx, my, L.track_x, L.ruler_y - 4, L.track_w, L.ruler_h + 6) then
        state.dragging = { kind = "scrub" }
        apply_drag(mx)
        return
    end

    -- 4. Check section body click -> select section & seek
    if point_in_rect(mx, my, L.track_x, L.timeline_y, L.track_w, L.timeline_h) then
        local clicked_t = x_to_time(mx)
        local idx = find_section_at_time(clicked_t)
        if idx then
            state.active_section = idx
            sync_ab_loop()
        end
        local snapped_t = find_nearest_keyframe(clicked_t)
        mp.set_property_number("time-pos", snapped_t)
        sync_preview_speed(snapped_t)
        schedule_render()
        return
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

local function enable_forced_bindings()
    forced_bindings = {}
    bind_forced("MBTN_LEFT",          "trimmer-mbtn-left",  on_mouse_left, { complex = true })
    bind_forced("MOUSE_MOVE",         "trimmer-mouse-move", on_mouse_move)
    bind_forced(opts.split_key,       "trimmer-split",      split_at_playhead)
    bind_forced(opts.set_start_key,   "trimmer-set-start",  function() set_active_boundary("start") end)
    bind_forced(opts.set_end_key,     "trimmer-set-end",    function() set_active_boundary("end") end)
    bind_forced(opts.delete_key,      "trimmer-delete",     toggle_exclude_active)
    bind_forced(opts.play_pause_key,  "trimmer-play-pause", function() mp.command("cycle pause") end)
    bind_forced(opts.step_back_key,   "trimmer-step-back",  function() mp.command("frame-back-step") end, { repeatable = true })
    bind_forced(opts.step_fwd_key,    "trimmer-step-fwd",   function() mp.command("frame-step") end, { repeatable = true })
    bind_forced(opts.prev_section_key,"trimmer-prev-sec",   function() select_section(state.active_section - 1, true) end)
    bind_forced(opts.next_section_key,"trimmer-next-sec",   function() select_section(state.active_section + 1, true) end)
    bind_forced(opts.snap_key,        "trimmer-snap",       toggle_snap)
    bind_forced(opts.loop_key,        "trimmer-loop",       toggle_loop)
    bind_forced(opts.mute_key,        "trimmer-mute",       toggle_mute)
    bind_forced(opts.audio_cycle_key,    "trimmer-audio",        cycle_audio_track)
    bind_forced(opts.export_key,         "trimmer-export",       run_export)
    bind_forced(opts.preview_export_key, "trimmer-preview-out",  preview_last_export)
    bind_forced("ESC",                   "trimmer-close-esc",    function() mp.commandv("script-binding", "trimmer-toggle") end)
end

local function disable_forced_bindings()
    for _, name in ipairs(forced_bindings) do
        mp.remove_key_binding(name)
    end
    forced_bindings = {}
end

local function toggle_editor()
    state.active = not state.active

    if state.active then
        state.pre_editor_speed = mp.get_property_number("speed", 1.0)
        state.duration = mp.get_property_number("duration", 0) or 0
        state.time_pos = mp.get_property_number("time-pos", 0) or 0
        state.paused   = mp.get_property_bool("pause", false)
        refresh_audio_tracks()

        if #state.sections == 0 and state.duration > 0 then
            init_sections()
        end

        enable_forced_bindings()
        sync_ab_loop()
        sync_preview_speed()
        render_ui()
    else
        state.dragging = nil
        disable_forced_bindings()
        main_overlay:remove()
        mp.set_property("ab-loop-a", "no")
        mp.set_property("ab-loop-b", "no")
        mp.set_property_number("speed", state.pre_editor_speed or 1.0)
    end
end

--------------------------------------------------------------------------------
-- 14. Property Observers & Clean Reset on file-loaded
--------------------------------------------------------------------------------
mp.observe_property("time-pos", "number", function(_, val)
    if val == nil then return end
    state.time_pos = val
    if state.active then
        sync_preview_speed(val)
        schedule_render()
    end
end)

mp.observe_property("pause", "bool", function(_, val)
    state.paused = val or false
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

    abort_keyframe_probe()

    state.filepath         = resolved
    state.initialized_path = resolved
    state.duration         = mp.get_property_number("duration", 0) or 0
    state.time_pos         = mp.get_property_number("time-pos", 0) or 0
    state.paused           = mp.get_property_bool("pause", false)
    state.mute_audio       = mp.get_property_bool("mute", false)
    state.loop_active      = false
    state.dragging         = nil
    state.keyframes        = {}
    state.last_skip_time   = 0
    state.last_export_path = nil

    refresh_audio_tracks()
    init_sections()
    probe_keyframes(state.filepath)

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
    abort_keyframe_probe()
    if state.export_cmd then
        mp.abort_async_command(state.export_cmd)
    end
end)

-- Register single entry toggle keybind
mp.add_key_binding(opts.toggle_key, "trimmer-toggle", toggle_editor)
