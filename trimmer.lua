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

  Installation:
    Copy this file into:
      Linux/macOS: ~/.config/mpv/scripts/trimmer.lua
      Windows:     %APPDATA%\mpv\scripts\trimmer.lua
    Optional config: ~/.config/mpv/script-opts/trimmer.conf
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

    -- Output & FFmpeg encoding
    output_dir        = "",             -- Empty = same directory as source file
    output_suffix     = "_trimmed",
    output_format     = "",             -- Empty = preserve source extension (fallback: mp4)
    ffmpeg_path       = "ffmpeg",
    ffprobe_path      = "ffprobe",
    video_encoder     = "libx264",      -- e.g. libx264, libx265, h264_vaapi, hevc_vaapi
    video_crf         = 18,
    video_preset      = "medium",
    vaapi_device      = "/dev/dri/renderD128",
    vaapi_qp          = 20,
    audio_encoder     = "aac",
    audio_bitrate     = "192k",

    -- Visual theme (ASS BGR hex: BBGGRR)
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
-- 2. Constants & Layout Geometry (Normalized 1280x720 OSD Space)
--------------------------------------------------------------------------------
local OSD_W = 1280
local OSD_H = 720

local LAYOUT = {
    panel_x      = 40,
    panel_y      = 472,
    panel_w      = 1200,
    panel_h      = 230,

    track_x      = 60,
    track_w      = 1160,
    ruler_y      = 516,
    ruler_h      = 18,
    timeline_y   = 536,
    timeline_h   = 50,

    row_info_y   = 484,
    row_ctrl_y   = 600,
    row_ctrl_h   = 38,
    row_speed_y  = 648,
    row_speed_h  = 38,

    handle_hit_w = 9,
}

--------------------------------------------------------------------------------
-- 3. Runtime State
--------------------------------------------------------------------------------
local main_overlay   = mp.create_osd_overlay("ass-events")
main_overlay.res_x   = OSD_W
main_overlay.res_y   = OSD_H

local status_overlay = mp.create_osd_overlay("ass-events")
status_overlay.res_x = OSD_W
status_overlay.res_y = OSD_H

local state = {
    active             = false,
    duration           = 0,
    time_pos           = 0,
    paused             = false,
    filepath           = nil,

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
    export_status      = nil,       -- "running" | "success" | "error" | nil
    export_message     = "",
    export_clear_timer = nil,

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

local function format_speed(spd)
    if math.abs(spd - math.floor(spd * 10 + 0.5) / 10) < 0.005 then
        return string.format("%.1fx", spd)
    end
    return string.format("%.2fx", spd)
end

local function truncate_text(str, max_len)
    if not str then return "" end
    if #str <= max_len then return str end
    return "..." .. string.sub(str, #str - max_len + 4)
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
    local ww = mp.get_property_number("osd-width", OSD_W)
    local wh = mp.get_property_number("osd-height", OSD_H)
    if not mx or not my or not ww or not wh or ww <= 0 or wh <= 0 then
        return -1, -1
    end
    return (mx / ww) * OSD_W, (my / wh) * OSD_H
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
    local out_dir = (opts.output_dir ~= "" and opts.output_dir) or src_dir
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
    if not filepath or filepath == "" or filepath:match("^%a+://") then
        return
    end

    state.kf_probing = true
    local args = {
        opts.ffprobe_path,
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
            opts.ffmpeg_path,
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
    local args = { opts.ffmpeg_path, "-y" }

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
        mp.osd_message("No active media file to export", 2)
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
            state.export_status  = "success"
            state.export_message = string.format("Export Complete (%s · %.1fs)", mode_label, elapsed)
            msg.info("Export succeeded: " .. out_path)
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
    ass:new_event()
    ass:pos(0, 0)
    local bw = border_w or 0
    local bc = border_color or opts.panel_border
    local ba = bw > 0 and "00" or "FF"
    ass:append(string.format(
        "{\\an7\\bord%d\\shad0\\1c&H%s&\\1a&H%s&\\3c&H%s&\\3a&H%s&}",
        bw, fill or opts.panel_bg, alpha or "00", bc, ba
    ))
    ass:draw_start()
    if radius and radius > 0 then
        ass:round_rect_cw(x, y, x + w, y + h, radius)
    else
        ass:rect_cw(x, y, x + w, y + h)
    end
    ass:draw_stop()
end

local function draw_text(ass, x, y, text, size, color, align, bold, alpha)
    ass:new_event()
    ass:pos(x, y)
    ass:append(string.format(
        "{\\an%d\\fn%s\\fs%d\\b%d\\bord0\\shad0\\1c&H%s&\\1a&H%s&}%s",
        align or 7,
        opts.font_name,
        size or 16,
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

    draw_rect(ass, x, y, w, h, fill, "08", 5, border_col, 1)
    draw_text(ass, x + w / 2, y + h / 2, label, cfg.font_size or 14, text_col, 5, cfg.bold or cfg.active or cfg.variant == "primary")

    if not cfg.disabled and cfg.on_click then
        register_hitbox(id, x, y, w, h, cfg.on_click)
    end
end

local function draw_excluded_hatch(ass, x, y, w, h)
    if w < 10 then return end
    ass:new_event()
    ass:pos(0, 0)
    ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H90&}", opts.text_muted))
    ass:draw_start()
    local step = 14
    for sx = x + 6, x + w - 4, step do
        local x1 = sx
        local x2 = math.min(sx + 2, x + w)
        local bx1 = math.max(x, sx - 12)
        local bx2 = math.min(x + w, bx1 + 2)
        ass:move_to(x1, y + 2)
        ass:line_to(x2, y + 2)
        ass:line_to(bx2, y + h - 2)
        ass:line_to(bx1, y + h - 2)
    end
    ass:draw_stop()
end

--------------------------------------------------------------------------------
-- 10. Persistent OSD Export Status Badge Renderer
--------------------------------------------------------------------------------
render_status_badge = function()
    if not state.export_status then
        status_overlay:remove()
        return
    end

    local ass = assdraw.ass_new()
    local bx, by, bw, bh = 776, 24, 464, 68

    local accent = opts.accent_color
    if state.export_status == "success" then
        accent = opts.btn_success
    elseif state.export_status == "error" then
        accent = opts.btn_danger
    end

    draw_rect(ass, bx, by, bw, bh, opts.panel_bg, "12", 7, accent, 1.5)

    local headline = state.export_message
    if state.export_status == "running" then
        local elapsed = mp.get_time() - state.export_start_wall
        headline = string.format("Exporting (%s) · %.1fs", state.export_mode, elapsed)
    end

    draw_text(ass, bx + 16, by + 13, headline, 16, accent, 7, true)
    draw_text(ass, bx + 16, by + 39, truncate_text(state.export_out_path, 52), 13, opts.text_muted, 7, false)

    status_overlay.data = ass.text
    status_overlay:update()
end

--------------------------------------------------------------------------------
-- 11. Main Editor OSD Renderer (1280x720)
--------------------------------------------------------------------------------
local function render_ui()
    render_scheduled = false
    if not state.active then
        main_overlay:remove()
        return
    end

    state.hitboxes = {}
    local ass = assdraw.ass_new()
    local L = LAYOUT

    -- Outer dock panel
    draw_rect(ass, L.panel_x, L.panel_y, L.panel_w, L.panel_h, opts.panel_bg, opts.panel_alpha, 8, opts.panel_border, 1.2)

    ----------------------------------------------------------------------------
    -- Row 1: Active Section Inspector & Export Summary
    ----------------------------------------------------------------------------
    local sec = get_active_section()
    local kept = get_kept_sections()
    local export_mode_str = (#kept == 0 and "Nothing to Export") or (can_use_fast_copy(kept) and "Lossless Copy" or "Filtergraph")

    if sec then
        local orig_dur = math.max(0, sec.end_time - sec.start_time)
        local adj_dur  = orig_dur / sec.speed
        local status_lbl = sec.excluded and "DROPPED" or "KEPT"
        local info_left = string.format(
            "Section %d/%d [%s]   Start %s   End %s   Orig %s   Adj %s   Speed %s",
            state.active_section,
            #state.sections,
            status_lbl,
            format_time(sec.start_time),
            format_time(sec.end_time),
            format_time(orig_dur),
            format_time(adj_dur),
            format_speed(sec.speed)
        )
        draw_text(ass, L.track_x, L.row_info_y, info_left, 15, opts.text_color, 7, true)
    else
        draw_text(ass, L.track_x, L.row_info_y, "No media loaded", 15, opts.text_muted, 7, false)
    end

    local kf_info = state.kf_probing and "Probing KF..." or string.format("%d KF", #state.keyframes)
    local info_right = string.format(
        "%s  ·  %d/%d Kept  ·  Out %s  ·  %s",
        kf_info,
        #kept,
        #state.sections,
        format_time(get_total_export_duration()),
        export_mode_str
    )
    draw_text(ass, L.track_x + L.track_w, L.row_info_y, info_right, 14, opts.text_muted, 9, false)

    ----------------------------------------------------------------------------
    -- Row 2: Time Ruler & Scrub Strip
    ----------------------------------------------------------------------------
    draw_rect(ass, L.track_x, L.ruler_y, L.track_w, L.ruler_h, opts.track_bg, "20", 3)

    if state.duration > 0 then
        local ticks = 8
        for i = 0, ticks do
            local frac = i / ticks
            local tx = L.track_x + frac * L.track_w
            local ts = frac * state.duration
            draw_rect(ass, tx, L.ruler_y + L.ruler_h - 5, 1, 5, opts.text_muted, "60", 0)
            local align = (i == 0 and 7) or (i == ticks and 9) or 8
            draw_text(ass, tx, L.ruler_y + 1, format_time(ts), 11, opts.text_muted, align, false)
        end
    end

    ----------------------------------------------------------------------------
    -- Row 3: Multi-Section Timeline Track
    ----------------------------------------------------------------------------
    draw_rect(ass, L.track_x, L.timeline_y, L.track_w, L.timeline_h, opts.track_bg, "10", 4, opts.panel_border, 1)

    -- Render each section block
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

        -- Draggable left/right boundary grips on active section (or subtle on others)
        local grip_col = is_active and opts.seg_active_border or opts.text_muted
        local grip_alpha = is_active and "00" or "88"
        if sw >= 14 then
            draw_rect(ass, sx + 2, L.timeline_y + 12, 3, L.timeline_h - 24, grip_col, grip_alpha, 1)
            draw_rect(ass, ex - 5, L.timeline_y + 12, 3, L.timeline_h - 24, grip_col, grip_alpha, 1)
        end

        -- Speed / status badge inside segment block
        local badge_label = s.excluded and "CUT" or format_speed(s.speed)
        if sw >= 74 then
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2 - 7,
                string.format("#%d  %s", i, badge_label),
                14,
                s.excluded and opts.text_muted or opts.text_color,
                5,
                true
            )
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2 + 10,
                format_time((s.end_time - s.start_time) / s.speed),
                11,
                opts.text_color,
                5,
                false,
                "40"
            )
        elseif sw >= 34 then
            draw_text(
                ass,
                sx + sw / 2,
                L.timeline_y + L.timeline_h / 2,
                badge_label,
                13,
                s.excluded and opts.text_muted or opts.text_color,
                5,
                true
            )
        end
    end

    -- Keyframe tick marks overlaid along timeline (thinned cleanly to avoid draw spam)
    if #state.keyframes > 0 and state.duration > 0 then
        local last_kf_x = -999
        ass:new_event()
        ass:pos(0, 0)
        ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H65&}", opts.keyframe_color))
        ass:draw_start()
        for _, kf in ipairs(state.keyframes) do
            local kx = time_to_x(kf)
            if (kx - last_kf_x) >= 3.0 then
                ass:rect_cw(kx - 0.6, L.timeline_y + 1, kx + 0.6, L.timeline_y + 10)
                ass:rect_cw(kx - 0.6, L.timeline_y + L.timeline_h - 10, kx + 0.6, L.timeline_y + L.timeline_h - 1)
                last_kf_x = kx
            end
        end
        ass:draw_stop()
    end

    -- Playhead line + cap
    if state.duration > 0 then
        local px = time_to_x(state.time_pos)
        draw_rect(ass, px - 1, L.ruler_y, 2, (L.timeline_y + L.timeline_h) - L.ruler_y + 4, opts.playhead_color, "00", 0)
        -- Playhead triangle marker at top
        ass:new_event()
        ass:pos(0, 0)
        ass:append(string.format("{\\an7\\bord0\\shad0\\1c&H%s&\\1a&H00&}", opts.playhead_color))
        ass:draw_start()
        ass:move_to(px - 6, L.ruler_y - 2)
        ass:line_to(px + 6, L.ruler_y - 2)
        ass:line_to(px, L.ruler_y + 7)
        ass:draw_stop()
    end

    -- Hover Timestamp & Keyframe Tooltip
    if state.duration > 0 and point_in_rect(state.mouse_x, state.mouse_y, L.track_x, L.ruler_y, L.track_w, L.ruler_h + L.timeline_h + 4) then
        local raw_t = x_to_time(state.mouse_x)
        local disp_t, is_kf = find_nearest_keyframe(raw_t)
        local h_idx = find_section_at_time(disp_t)
        local tip_text = format_time(disp_t, true)
        if is_kf then tip_text = tip_text .. " [KF]" end
        if h_idx then tip_text = tip_text .. string.format(" · #%d", h_idx) end

        local tip_w = is_kf and 164 or 132
        local tip_h = 24
        local tip_x = clamp(state.mouse_x - tip_w / 2, L.track_x, L.track_x + L.track_w - tip_w)
        local tip_y = L.ruler_y - tip_h - 6

        -- Subtle vertical hover crosshair
        draw_rect(ass, state.mouse_x, L.ruler_y, 1, L.ruler_h + L.timeline_h, opts.text_color, "88", 0)
        draw_rect(ass, tip_x, tip_y, tip_w, tip_h, opts.panel_bg, "05", 4, is_kf and opts.keyframe_color or opts.accent_color, 1)
        draw_text(ass, tip_x + tip_w / 2, tip_y + tip_h / 2, tip_text, 13, is_kf and opts.keyframe_color or opts.text_color, 5, true)
    end

    ----------------------------------------------------------------------------
    -- Row 4: Transport, Precision Frame Step & Section Controls
    ----------------------------------------------------------------------------
    local cy = L.row_ctrl_y
    local ch = L.row_ctrl_h

    draw_button(ass, "play", 60, cy, 84, ch, state.paused and "Play" or "Pause", {
        on_click = function() mp.command("cycle pause") end,
    })
    draw_button(ass, "step_back", 150, cy, 44, ch, "-1f", {
        on_click = function() mp.command("frame-back-step") end,
    })
    draw_button(ass, "step_fwd", 200, cy, 44, ch, "+1f", {
        on_click = function() mp.command("frame-step") end,
    })
    draw_button(ass, "prev_sec", 256, cy, 62, ch, "< Sec", {
        disabled = state.active_section <= 1,
        on_click = function() select_section(state.active_section - 1, true) end,
    })
    draw_button(ass, "next_sec", 324, cy, 62, ch, "Sec >", {
        disabled = state.active_section >= #state.sections,
        on_click = function() select_section(state.active_section + 1, true) end,
    })
    draw_button(ass, "loop", 398, cy, 96, ch, state.loop_active and "Loop: ON" or "Loop: OFF", {
        active   = state.loop_active,
        on_click = toggle_loop,
    })

    draw_button(ass, "split", 510, cy, 92, ch, "Split (s)", {
        on_click = split_at_playhead,
    })
    draw_button(ass, "set_in", 608, cy, 64, ch, "In [", {
        on_click = function() set_active_boundary("start") end,
    })
    draw_button(ass, "set_out", 678, cy, 70, ch, "Out ]", {
        on_click = function() set_active_boundary("end") end,
    })

    local is_excluded = sec and sec.excluded or false
    draw_button(ass, "exclude", 754, cy, 98, ch, is_excluded and "Restore" or "Cut/Drop", {
        variant  = is_excluded and nil or "danger",
        active   = is_excluded,
        active_color = opts.btn_success,
        on_click = toggle_exclude_active,
    })

    draw_button(ass, "snap", 868, cy, 118, ch, state.snap_keyframes and "Snap KF: ON" or "Snap KF: OFF", {
        active   = state.snap_keyframes,
        on_click = toggle_snap,
    })
    draw_button(ass, "skip_cuts", 992, cy, 126, ch, state.skip_excluded and "Skip Cuts: ON" or "Skip Cuts: OFF", {
        active   = state.skip_excluded,
        on_click = toggle_skip_excluded,
    })
    draw_button(ass, "reset", 1126, cy, 94, ch, "Reset All", {
        on_click = function()
            init_sections()
            sync_preview_speed()
            schedule_render()
        end,
    })

    ----------------------------------------------------------------------------
    -- Row 5: Per-Section Speed Controls, Audio Track Cycler & Smart Export
    ----------------------------------------------------------------------------
    local sy = L.row_speed_y
    local sh = L.row_speed_h
    local cur_spd = sec and sec.speed or 1.0

    draw_text(ass, 60, sy + sh / 2, "Speed:", 14, opts.text_muted, 4, true)
    draw_button(ass, "spd_minus", 116, sy, 34, sh, "-", {
        disabled = not sec or cur_spd <= opts.min_speed,
        on_click = function() step_active_section_speed(-opts.speed_step) end,
    })
    draw_button(ass, "spd_plus", 156, sy, 34, sh, "+", {
        disabled = not sec or cur_spd >= opts.max_speed,
        on_click = function() step_active_section_speed(opts.speed_step) end,
    })

    local px = 200
    for i, preset in ipairs(state.speed_presets) do
        if i <= 5 then
            local is_cur = sec and math.abs(cur_spd - preset) < 0.005
            draw_button(ass, "spd_p_" .. i, px, sy, 52, sh, format_speed(preset), {
                active   = is_cur,
                on_click = function() set_active_section_speed(preset) end,
            })
            px = px + 58
        end
    end

    -- Audio track cycler
    local audio_tr = get_selected_audio_track()
    local audio_lbl = "Audio: None"
    if audio_tr then
        local tag = audio_tr.lang ~= "" and audio_tr.lang or (audio_tr.title ~= "" and truncate_text(audio_tr.title, 8) or "trk")
        audio_lbl = string.format("Audio: #%d (%s)", audio_tr.id, tag)
    end
    draw_button(ass, "audio_cycle", 540, sy, 176, sh, audio_lbl, {
        disabled = #state.audio_tracks == 0,
        on_click = cycle_audio_track,
    })

    draw_button(ass, "mute", 724, sy, 106, sh, state.mute_audio and "Mute: ON" or "Mute: OFF", {
        active       = state.mute_audio,
        active_color = opts.btn_danger,
        active_text  = opts.text_color,
        on_click     = toggle_mute,
    })

    if state.export_running then
        draw_button(ass, "cancel_export", 842, sy, 264, sh, "Cancel Export...", {
            variant  = "danger",
            bold     = true,
            on_click = cancel_export,
        })
    else
        local exp_label = (#kept == 0) and "No Kept Sections" or ("Export · " .. export_mode_str)
        draw_button(ass, "export", 842, sy, 264, sh, exp_label, {
            variant  = "primary",
            disabled = (#kept == 0),
            on_click = run_export,
        })
    end

    draw_button(ass, "close", 1114, sy, 106, sh, "Close (t)", {
        on_click = function() mp.commandv("script-binding", "trimmer-toggle") end,
    })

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

        if math.abs(mx - sx) <= L.handle_hit_w then
            local prev = state.sections[i - 1]
            local linked = (prev and math.abs(prev.end_time - s.start_time) < 0.02) and (i - 1) or nil
            return { kind = "start", sec_idx = i, linked_idx = linked }
        end
        if math.abs(mx - ex) <= L.handle_hit_w then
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
    bind_forced(opts.audio_cycle_key, "trimmer-audio",      cycle_audio_track)
    bind_forced(opts.export_key,      "trimmer-export",     run_export)
    bind_forced("ESC",                "trimmer-close-esc",  function() mp.commandv("script-binding", "trimmer-toggle") end)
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

mp.register_event("file-loaded", function()
    abort_keyframe_probe()

    state.filepath       = mp.get_property("path")
    state.duration       = mp.get_property_number("duration", 0) or 0
    state.time_pos       = mp.get_property_number("time-pos", 0) or 0
    state.paused         = mp.get_property_bool("pause", false)
    state.mute_audio     = mp.get_property_bool("mute", false)
    state.loop_active    = false
    state.dragging       = nil
    state.keyframes      = {}
    state.last_skip_time = 0

    refresh_audio_tracks()
    init_sections()
    probe_keyframes(state.filepath)

    if state.active then
        sync_preview_speed(0)
        render_ui()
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
