import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Film, Plus, RotateCcw, Upload, X } from 'lucide-react';
import {
  AudioTrack,
  buildExportPlan,
  clamp,
  findNearestKeyframe,
  formatSpeed,
  formatTime,
  formatTimeShort,
  getTimelineSlots,
  Section,
  THEME_PRESETS,
  ThemePalette,
  TrimmerConfig,
  VideoSource,
} from '../lib/trimmerEngine';

interface MpvSimulatorProps {
  config: TrimmerConfig;
  onCycleTheme: () => void;
}

const DEFAULT_DURATION = 60.0;
const FRAME_STEP = 1 / 30;
const MIN_SEC_DUR = 0.05;

const DEMO_AUDIO_TRACKS: AudioTrack[] = [
  { id: 1, ffIndex: 0, lang: 'eng', title: 'Main Stereo' },
  { id: 2, ffIndex: 1, lang: 'jpn', title: 'Commentary' },
  { id: 3, ffIndex: 2, lang: 'und', title: 'Ambient Mix' },
];

const DEMO_EXTRA_CLIPS = [
  { filename: 'broll_drone_cut.mp4', duration: 24.0, width: 1280, height: 720, fps: 60 },
  { filename: 'outro_title_card.mov', duration: 15.0, width: 1920, height: 1080, fps: 30 },
  { filename: 'webcam_reaction.webm', duration: 18.0, width: 1280, height: 720, fps: 30 },
];

const DEMO_FORMAT_SAMPLES = [
  'studio_capture_4k.mkv',
  'camera_clip.mp4',
  'web_stream.webm',
  'iphone_prores.mov',
  'legacy_divx.avi',
  'flash_stream.flv',
  'windows_media.wmv',
  'broadcast_cut.ts',
  'dvd_rip.vob',
  'ogg_theora.ogv',
  'mobile_video.3gp',
  'master_edit.mxf',
  'real_archive.rmvb',
  'tv_recording.wtv',
  'raw_bitstream.h264',
  'animated_loop.gif',
  'animated_clip.webp',
];

interface WindowPreset {
  id: string;
  label: string;
  w: number;
  h: number;
}

const WINDOW_PRESETS: WindowPreset[] = [
  { id: 'hd', label: '1280×720', w: 1280, h: 720 },
  { id: 'small169', label: '640×360', w: 640, h: 360 },
  { id: 'tiny', label: '480×270', w: 480, h: 270 },
  { id: 'sd43', label: '640×480', w: 640, h: 480 },
  { id: 'portrait', label: '400×680', w: 400, h: 680 },
];

function generateDemoKeyframes(duration: number): number[] {
  const kfs: number[] = [];
  for (let t = 0; t <= duration; t += 2.5) {
    kfs.push(Math.round(t * 1000) / 1000);
  }
  return kfs;
}

type DragState =
  | null
  | { kind: 'scrub' }
  | {
      kind: 'start';
      secIdx: number;
      linkedIdx: number | null;
      origStart: number;
      origEnd: number;
      slotStart: number;
      slotEnd: number;
      totalDur: number;
    }
  | {
      kind: 'end';
      secIdx: number;
      linkedIdx: number | null;
      origStart: number;
      origEnd: number;
      slotStart: number;
      slotEnd: number;
      totalDur: number;
    }
  | {
      kind: 'dragPending';
      secIdx: number;
      startX: number;
      ghostW: number;
    }
  | {
      kind: 'reorder';
      secIdx: number;
      dropIdx: number;
      ghostW: number;
    };

interface ExportBadgeState {
  status: 'running' | 'success' | 'error';
  mode: string;
  outPath: string;
  elapsed: number;
  message: string;
}

interface FlexButtonItem {
  id: string;
  label: string;
  weight?: number;
  active?: boolean;
  disabled?: boolean;
  variant?: 'default' | 'primary' | 'danger' | 'success';
  onClick: () => void;
}

interface ResponsiveLayout {
  canvasW: number;
  canvasH: number;
  tier: 'full' | 'compact' | 'mini';
  tightH: boolean;
  panelX: number;
  panelY: number;
  panelW: number;
  panelH: number;
  trackX: number;
  trackW: number;
  rowInfoY: number;
  infoH: number;
  rulerY: number;
  rulerH: number;
  timelineY: number;
  timelineH: number;
  ctrlY: number;
  btnH: number;
  rowGap: number;
  btnGap: number;
  btnRows: number;
  handleHitW: number;
}

function computeResponsiveLayout(
  ow: number,
  oh: number,
  userScaleRaw: number
): ResponsiveLayout {
  const userScale = clamp(userScaleRaw || 1.0, 0.5, 2.5);
  const refScale = Math.min(ow / 1280, oh / 720) * userScale;
  let scale = Math.max(refScale, 0.9 * userScale);
  const fitLimit = Math.min(ow / 330, oh / 215);
  scale = Math.min(scale, Math.max(0.35, fitLimit));

  const cw = Math.max(240, Math.round(ow / scale));
  const ch = Math.max(190, Math.round(oh / scale));

  const marginX = cw < 560 ? 8 : cw < 960 ? 12 : 24;
  const marginY = ch < 320 ? 6 : ch < 500 ? 10 : 16;
  let panelW = Math.min(cw - marginX * 2, 1220);
  if (panelW < 240) panelW = Math.max(200, cw - 8);
  const panelX = Math.floor((cw - panelW) / 2);

  const tier: 'full' | 'compact' | 'mini' =
    panelW < 580 ? 'mini' : panelW < 960 ? 'compact' : 'full';

  const padX = tier === 'mini' ? 8 : tier === 'compact' ? 12 : 18;
  const tightH = ch < 330;
  const padY = tightH ? 7 : tier === 'mini' ? 9 : 12;

  const infoH = tightH ? 17 : tier === 'mini' ? 19 : 22;
  const rulerH = tightH ? 13 : tier === 'full' ? 18 : 15;
  const timelineH = tightH ? 32 : tier === 'full' ? 48 : tier === 'compact' ? 40 : 36;
  const btnH = tightH ? 26 : tier === 'full' ? 36 : tier === 'compact' ? 32 : 30;
  const rowGap = tightH ? 4 : tier === 'full' ? 8 : 6;
  const btnGap = tier === 'mini' ? 4 : tier === 'compact' ? 5 : 6;
  const btnRows = tier === 'mini' ? 3 : 2;

  const panelH =
    padY * 2 +
    infoH +
    4 +
    rulerH +
    2 +
    timelineH +
    rowGap +
    btnRows * btnH +
    (btnRows - 1) * rowGap;
  const panelY = Math.max(marginY, ch - panelH - marginY);

  const trackX = panelX + padX;
  const trackW = Math.max(120, panelW - padX * 2);
  const rowInfoY = panelY + padY;
  const rulerY = rowInfoY + infoH + 4;
  const timelineY = rulerY + rulerH + 2;
  const ctrlY = timelineY + timelineH + rowGap;

  return {
    canvasW: cw,
    canvasH: ch,
    tier,
    tightH,
    panelX,
    panelY,
    panelW,
    panelH,
    trackX,
    trackW,
    rowInfoY,
    infoH,
    rulerY,
    rulerH,
    timelineY,
    timelineH,
    ctrlY,
    btnH,
    rowGap,
    btnGap,
    btnRows,
    handleHitW: tier === 'mini' ? 8 : 9,
  };
}

function layoutFlexRow(
  items: FlexButtonItem[],
  startX: number,
  totalW: number,
  gap: number
): Array<FlexButtonItem & { x: number; w: number }> {
  const count = items.length;
  if (count === 0) return [];
  const totalWeight = items.reduce((sum, it) => sum + (it.weight ?? 1), 0);
  const availW = Math.max(count * 12, totalW - gap * (count - 1));
  let curX = startX;
  return items.map((it, idx) => {
    const w =
      idx === count - 1
        ? Math.max(12, startX + totalW - curX)
        : Math.max(12, Math.round(availW * ((it.weight ?? 1) / totalWeight)));
    const placed = { ...it, x: curX, w };
    curX += w + gap;
    return placed;
  });
}

export function MpvSimulator({ config, onCycleTheme }: MpvSimulatorProps) {
  const palette = THEME_PRESETS[config.theme] ?? THEME_PRESETS.amber;
  const [winPresetId, setWinPresetId] = useState<string>('hd');
  const winPreset =
    WINDOW_PRESETS.find((p) => p.id === winPresetId) ?? WINDOW_PRESETS[0];

  const [editorActive, setEditorActive] = useState(true);
  const [sources, setSources] = useState<VideoSource[]>(() => [
    {
      id: 1,
      filename: 'studio_capture_4k.mkv',
      duration: DEFAULT_DURATION,
      width: 1920,
      height: 1080,
      fps: 30,
      url: null,
      keyframes: generateDemoKeyframes(DEFAULT_DURATION),
      audioTracks: DEMO_AUDIO_TRACKS,
    },
  ]);
  const [activeSrcIdx, setActiveSrcIdx] = useState(1);
  const [timePos, setTimePos] = useState(14.5);
  const [paused, setPaused] = useState(false);

  const [sections, setSections] = useState<Section[]>([
    { id: 1, srcIdx: 1, startTime: 0, endTime: 12.5, speed: 1.0, excluded: false },
    { id: 2, srcIdx: 1, startTime: 12.5, endTime: 25.0, speed: 2.0, excluded: false },
    { id: 3, srcIdx: 1, startTime: 25.0, endTime: 37.5, speed: 1.0, excluded: true },
    { id: 4, srcIdx: 1, startTime: 37.5, endTime: 60.0, speed: 0.5, excluded: false },
  ]);
  const nextIdRef = useRef(5);
  const [activeIdx, setActiveIdx] = useState(1);

  const [snapKeyframes, setSnapKeyframes] = useState(config.snapToKeyframes);
  const [skipExcluded, setSkipExcluded] = useState(config.skipExcludedInPreview);
  const [loopActive, setLoopActive] = useState(false);
  const [muteAudio, setMuteAudio] = useState(false);
  const [selectedAid, setSelectedAid] = useState<number>(1);

  const [hoverOsd, setHoverOsd] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<DragState>(null);
  const dragRef = useRef<DragState>(null);
  const sectionsRef = useRef<Section[]>(sections);
  sectionsRef.current = sections;
  const updateDragging = useCallback((next: DragState) => {
    dragRef.current = next;
    setDragging(next);
  }, []);
  const [exportBadge, setExportBadge] = useState<ExportBadgeState | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [liveMpvSpeed, setLiveMpvSpeed] = useState(1.0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<1 | 2>(1);
  const [speedEditing, setSpeedEditing] = useState(false);
  const [speedDraft, setSpeedDraft] = useState('1.0');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const combineInputRef = useRef<HTMLInputElement | null>(null);
  const speedInputRef = useRef<HTMLInputElement | null>(null);
  const pendingVideoSeekRef = useRef<number | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  const primarySource = sources[0];
  const currentSource = sources[activeSrcIdx - 1] ?? primarySource;
  const filename = primarySource.filename;
  const duration = currentSource.duration;
  const keyframes = currentSource.keyframes;
  const hasAnyLocalVideo = sources.some((s) => !!s.url);
  const multiClips = sources.length > 1;

  const L = useMemo(
    () => computeResponsiveLayout(winPreset.w, winPreset.h, config.uiScale),
    [winPreset.w, winPreset.h, config.uiScale]
  );

  const safeActiveIdx = clamp(activeIdx, 0, Math.max(0, sections.length - 1));
  const activeSection = sections[safeActiveIdx] ?? null;

  const { slots, totalDuration: totalTimelineDur } = useMemo(
    () => getTimelineSlots(sections),
    [sections]
  );
  const dispDur = totalTimelineDur > 0 ? totalTimelineDur : duration;

  const totalKeyframesCount = useMemo(
    () => sources.reduce((acc, s) => acc + s.keyframes.length, 0),
    [sources]
  );

  const exportPlan = useMemo(
    () =>
      buildExportPlan({
        sections,
        inputFile: filename,
        sources,
        activeSourceIdx: activeSrcIdx,
        muteAudio,
        audioTracks: DEMO_AUDIO_TRACKS,
        selectedAid,
        config,
      }),
    [sections, filename, sources, activeSrcIdx, muteAudio, selectedAid, config]
  );

  const timeToX = useCallback(
    (tlT: number, total = dispDur) => L.trackX + clamp(total > 0 ? tlT / total : 0, 0, 1) * L.trackW,
    [L.trackX, L.trackW, dispDur]
  );

  const xToTime = useCallback(
    (x: number, total = dispDur) => clamp((x - L.trackX) / L.trackW, 0, 1) * total,
    [L.trackX, L.trackW, dispDur]
  );

  const timelineToSource = useCallback(
    (tlT: number): { idx: number; sec: Section; srcIdx: number; srcTime: number } | null => {
      if (slots.length === 0) return null;
      for (const sl of slots) {
        if (tlT <= sl.slotEnd + 0.0005 || sl.idx === slots.length - 1) {
          const offset = clamp(tlT - sl.slotStart, 0, sl.dur);
          return {
            idx: sl.idx,
            sec: sl.sec,
            srcIdx: sl.srcIdx,
            srcTime: sl.sec.startTime + offset,
          };
        }
      }
      const last = slots[slots.length - 1];
      return {
        idx: last.idx,
        sec: last.sec,
        srcIdx: last.srcIdx,
        srcTime: last.sec.endTime,
      };
    },
    [slots]
  );

  const sourceToTimeline = useCallback(
    (srcT: number, prefIdx?: number): number => {
      if (slots.length === 0) return clamp(srcT, 0, duration);
      if (prefIdx !== undefined && slots[prefIdx]) {
        const sl = slots[prefIdx];
        if (
          sl.srcIdx === activeSrcIdx &&
          srcT >= sl.sec.startTime - 0.05 &&
          srcT <= sl.sec.endTime + 0.05
        ) {
          return sl.slotStart + clamp(srcT - sl.sec.startTime, 0, sl.dur);
        }
      }
      for (const sl of slots) {
        if (
          sl.srcIdx === activeSrcIdx &&
          srcT >= sl.sec.startTime - 0.01 &&
          srcT <= sl.sec.endTime + 0.01
        ) {
          return sl.slotStart + clamp(srcT - sl.sec.startTime, 0, sl.dur);
        }
      }
      const activeSl = slots[safeActiveIdx];
      return activeSl ? activeSl.slotStart : 0;
    },
    [slots, duration, activeSrcIdx, safeActiveIdx]
  );

  const findSectionAt = useCallback(
    (t: number, srcIdx = activeSrcIdx) => {
      const idx = sections.findIndex(
        (s) =>
          (s.srcIdx ?? 1) === srcIdx &&
          t >= s.startTime - 0.002 &&
          t <= s.endTime + 0.002
      );
      return idx >= 0 ? { idx, sec: sections[idx] } : null;
    },
    [sections, activeSrcIdx]
  );

  const seekTo = useCallback(
    (t: number, targetSrcIdx = activeSrcIdx) => {
      const srcObj = sources[targetSrcIdx - 1] ?? currentSource;
      const clamped = clamp(t, 0, srcObj.duration);
      if (targetSrcIdx !== activeSrcIdx) {
        pendingVideoSeekRef.current = clamped;
        setActiveSrcIdx(targetSrcIdx);
        setTimePos(clamped);
        return;
      }
      setTimePos(clamped);
      if (videoRef.current && currentSource.url) {
        videoRef.current.currentTime = clamped;
      }
    },
    [activeSrcIdx, sources, currentSource]
  );

  // Sync seek position whenever <video> element mounts for a newly switched source
  useEffect(() => {
    if (!currentSource.url || !videoRef.current) return;
    if (pendingVideoSeekRef.current !== null) {
      const target = pendingVideoSeekRef.current;
      pendingVideoSeekRef.current = null;
      const vid = videoRef.current;
      const apply = () => {
        vid.currentTime = target;
      };
      if (vid.readyState >= 1) apply();
      else vid.addEventListener('loadedmetadata', apply, { once: true });
    }
  }, [activeSrcIdx, currentSource.url]);

  // Playback loop (follows arranged section order across combined clips)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      const actSec = sections[safeActiveIdx];
      const actSameSrc = actSec && (actSec.srcIdx ?? 1) === activeSrcIdx;
      const hit =
        actSameSrc &&
        timePos >= actSec.startTime - 0.03 &&
        timePos <= actSec.endTime + 0.03
          ? { idx: safeActiveIdx, sec: actSec }
          : findSectionAt(timePos, activeSrcIdx);

      const targetSpeed = editorActive && hit && !hit.sec.excluded ? hit.sec.speed : 1.0;
      setLiveMpvSpeed(targetSpeed);

      if (videoRef.current && currentSource.url) {
        const vid = videoRef.current;
        if (Math.abs(vid.playbackRate - targetSpeed) > 0.01) {
          vid.playbackRate = clamp(targetSpeed, 0.25, 8.0);
        }
        vid.muted = muteAudio;
        if (paused && !vid.paused) vid.pause();
        if (!paused && vid.paused) {
          vid.play().catch(() => {});
        }
      }

      if (!paused && !dragging) {
        const curNext =
          videoRef.current && currentSource.url
            ? videoRef.current.currentTime
            : timePos + dt * targetSpeed;

        if (editorActive && loopActive && actSec) {
          if ((actSec.srcIdx ?? 1) !== activeSrcIdx) {
            seekTo(actSec.startTime, actSec.srcIdx ?? 1);
          } else if (curNext >= actSec.endTime || curNext < actSec.startTime - 0.05) {
            seekTo(actSec.startTime, activeSrcIdx);
          } else {
            setTimePos(curNext);
          }
        } else if (editorActive && actSec && (actSec.srcIdx ?? 1) === activeSrcIdx && curNext >= actSec.endTime - 0.02) {
          // Advance sequentially in arranged order
          let nextKeptIdx = -1;
          for (let i = safeActiveIdx + 1; i < sections.length; i++) {
            if (!sections[i].excluded) {
              nextKeptIdx = i;
              break;
            }
          }
          if (nextKeptIdx === -1) {
            nextKeptIdx = sections.findIndex((s) => !s.excluded);
          }
          if (nextKeptIdx >= 0) {
            const nxt = sections[nextKeptIdx];
            setActiveIdx(nextKeptIdx);
            seekTo(nxt.startTime, nxt.srcIdx ?? 1);
          } else {
            seekTo(0, 1);
          }
        } else if (editorActive && skipExcluded && (!hit || hit.sec.excluded)) {
          let nextKeptIdx = -1;
          for (let i = safeActiveIdx; i < sections.length; i++) {
            const s = sections[i];
            if (!s.excluded && ((s.srcIdx ?? 1) !== activeSrcIdx || s.startTime > curNext + 0.01)) {
              nextKeptIdx = i;
              break;
            }
          }
          if (nextKeptIdx === -1) {
            nextKeptIdx = sections.findIndex((s) => !s.excluded);
          }
          if (nextKeptIdx >= 0) {
            const nxt = sections[nextKeptIdx];
            setActiveIdx(nextKeptIdx);
            seekTo(nxt.startTime, nxt.srcIdx ?? 1);
          }
        } else if (curNext >= duration) {
          const first = sections[0];
          if (first) {
            setActiveIdx(0);
            seekTo(first.startTime, first.srcIdx ?? 1);
          } else {
            seekTo(0, 1);
          }
        } else {
          setTimePos(curNext);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    paused,
    dragging,
    duration,
    sections,
    safeActiveIdx,
    activeSrcIdx,
    editorActive,
    loopActive,
    skipExcluded,
    findSectionAt,
    timePos,
    currentSource.url,
    muteAudio,
    seekTo,
  ]);

  // Procedural backdrop canvas matched to active simulated window & active clip source
  useEffect(() => {
    if (currentSource.url) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const sceneIdx = (Math.floor(timePos / 12.5) + (activeSrcIdx - 1) * 2) % 5;

    const palettes = [
      ['#111827', '#1E293B', '#334155'],
      ['#18181B', '#27272A', '#3F3F46'],
      ['#0F172A', '#1E293B', '#1D3557'],
      ['#17151C', '#262130', '#382E46'],
      ['#131A1D', '#1E2A30', '#2B3E47'],
    ];
    const [bg0, bg1, accent] = palettes[sceneIdx];

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bg0);
    grad.addColorStop(0.55, bg1);
    grad.addColorStop(1, '#090C11');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Kinetic horizon glow
    const angle = timePos * 1.4 + (activeSrcIdx - 1) * 1.1;
    const cx = w * 0.5 + Math.cos(angle * 0.65) * (w * 0.16);
    const cy = h * 0.28 + Math.sin(angle * 0.9) * (h * 0.08);
    const orb = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.min(w, h) * 0.36);
    orb.addColorStop(0, (activeSrcIdx > 1 ? palette.osdSegFast : palette.osdAccent) + '44');
    orb.addColorStop(0.5, accent + '44');
    orb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, w, h);

    // Smooth horizontal sweep line (speed reference)
    const sweepX = ((timePos * w * 0.18) % (w - 40)) + 20;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.45)';
    ctx.fillRect(sweepX - 1.5, h * 0.08, 3, h * 0.34);

    // Clip watermark top-left when combining multiple sources
    if (multiClips) {
      const tagFs = clamp(Math.round(w * 0.012), 10, 14);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
      ctx.font = `600 ${tagFs}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(
        `CLIP V${activeSrcIdx} · ${currentSource.filename} (${currentSource.width}×${currentSource.height})`,
        18,
        24
      );
    }

    // Burn-in timecode scaled to window
    const tcSize = clamp(Math.round(Math.min(w, h) * 0.065), 18, 44);
    const subSize = clamp(Math.round(tcSize * 0.36), 10, 15);
    const centerY = h * 0.28;
    const frameNum = Math.floor(timePos * currentSource.fps);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.font = `600 ${tcSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(timePos, true), w / 2, centerY);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = `500 ${subSize}px "JetBrains Mono", monospace`;
    ctx.fillText(
      `V${activeSrcIdx} · SCENE 0${sceneIdx + 1} · F${String(frameNum).padStart(4, '0')} · ${formatSpeed(liveMpvSpeed)}`,
      w / 2,
      centerY + subSize * 1.9
    );

    if (!editorActive) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
      ctx.font = `500 ${Math.max(11, subSize)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(`Press "${config.toggleKey}" to open trimmer.lua OSD`, w / 2, h - 22);
    }
  }, [
    timePos,
    currentSource.url,
    currentSource.filename,
    currentSource.width,
    currentSource.height,
    currentSource.fps,
    activeSrcIdx,
    multiClips,
    liveMpvSpeed,
    editorActive,
    config.toggleKey,
    winPreset.w,
    winPreset.h,
    palette.osdAccent,
    palette.osdSegFast,
  ]);

  const resetSections = useCallback(
    (dur = primarySource.duration) => {
      setSources((prev) => {
        prev.slice(1).forEach((s) => {
          if (s.url) URL.revokeObjectURL(s.url);
        });
        return [prev[0]];
      });
      setSections([{ id: 1, srcIdx: 1, startTime: 0, endTime: dur, speed: 1.0, excluded: false }]);
      nextIdRef.current = 2;
      setActiveIdx(0);
      setActiveSrcIdx(1);
      setTimePos(0);
      setLoopActive(false);
    },
    [primarySource.duration]
  );

  const moveSection = useCallback((fromIdx: number, toIdx: number) => {
    setSections((prev) => {
      if (prev.length <= 1) return prev;
      const from = clamp(fromIdx, 0, prev.length - 1);
      const to = clamp(toIdx, 0, prev.length - 1);
      if (from === to) return prev;
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setActiveIdx((prev) => {
      const clampedTo = clamp(toIdx, 0, Math.max(0, sections.length - 1));
      return fromIdx === prev ? clampedTo : clampedTo;
    });
  }, [sections.length]);

  const shiftActiveSection = useCallback(
    (delta: number) => {
      if (sections.length <= 1) return;
      const nextIdx = clamp(safeActiveIdx + delta, 0, sections.length - 1);
      if (nextIdx !== safeActiveIdx) {
        moveSection(safeActiveIdx, nextIdx);
      }
    },
    [sections.length, safeActiveIdx, moveSection]
  );

  const addDemoClip = useCallback(() => {
    const sample = DEMO_EXTRA_CLIPS[(sources.length - 1) % DEMO_EXTRA_CLIPS.length];
    const newId = sources.length + 1;
    const newSource: VideoSource = {
      id: newId,
      filename: sample.filename,
      duration: sample.duration,
      width: sample.width,
      height: sample.height,
      fps: sample.fps,
      url: null,
      keyframes: generateDemoKeyframes(sample.duration),
      audioTracks: DEMO_AUDIO_TRACKS.slice(0, 1),
    };
    const newSec: Section = {
      id: nextIdRef.current++,
      srcIdx: newId,
      startTime: 0,
      endTime: sample.duration,
      speed: 1.0,
      excluded: false,
    };
    setSources((prev) => [...prev, newSource]);
    setSections((prev) => {
      const next = [...prev, newSec];
      setActiveIdx(next.length - 1);
      return next;
    });
    setActiveSrcIdx(newId);
    setTimePos(0);
    if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
    setExportBadge({
      status: 'success',
      mode: 'Combine',
      outPath: `Added V${newId}: ${sample.filename} (${sample.width}×${sample.height})`,
      elapsed: 0,
      message: `Combined Clip #${newId} appended to timeline`,
    });
    dismissTimerRef.current = window.setTimeout(() => setExportBadge(null), 3200);
  }, [sources.length]);

  const removeCombinedSource = useCallback((srcId: number) => {
    if (srcId <= 1) return;
    setSources((prev) => {
      const target = prev.find((s) => s.id === srcId);
      if (target?.url) URL.revokeObjectURL(target.url);
      const filtered = prev.filter((s) => s.id !== srcId);
      // Re-index ids sequentially (1..N)
      const idMap = new Map<number, number>();
      const reindexed = filtered.map((s, idx) => {
        const nextId = idx + 1;
        idMap.set(s.id, nextId);
        return { ...s, id: nextId };
      });
      setSections((prevSecs) => {
        const remaining = prevSecs
          .filter((sec) => (sec.srcIdx ?? 1) !== srcId)
          .map((sec) => ({ ...sec, srcIdx: idMap.get(sec.srcIdx ?? 1) ?? 1 }));
        setActiveIdx((cur) => clamp(cur, 0, Math.max(0, remaining.length - 1)));
        return remaining;
      });
      setActiveSrcIdx(1);
      setTimePos(0);
      return reindexed;
    });
  }, []);

  const splitAtPlayhead = useCallback(() => {
    const srcKfs = currentSource.keyframes;
    const snap = findNearestKeyframe(
      timePos,
      srcKfs,
      snapKeyframes,
      config.snapThresholdSec
    );
    const t = snap.time;
    const actSec = sections[safeActiveIdx];
    let idx = sections.findIndex(
      (s) =>
        (s.srcIdx ?? 1) === activeSrcIdx &&
        t >= s.startTime - 0.002 &&
        t <= s.endTime + 0.002
    );
    if (idx < 0 && actSec && (actSec.srcIdx ?? 1) === activeSrcIdx && t >= actSec.startTime && t <= actSec.endTime) {
      idx = safeActiveIdx;
    }
    if (idx < 0) return;
    const sec = sections[idx];
    if (t - sec.startTime < MIN_SEC_DUR || sec.endTime - t < MIN_SEC_DUR) return;

    const right: Section = {
      id: nextIdRef.current++,
      srcIdx: sec.srcIdx ?? activeSrcIdx,
      startTime: t,
      endTime: sec.endTime,
      speed: sec.speed,
      excluded: sec.excluded,
    };
    const next = [...sections];
    next[idx] = { ...sec, endTime: t };
    next.splice(idx + 1, 0, right);
    setSections(next);
    setActiveIdx(idx + 1);
  }, [timePos, currentSource.keyframes, snapKeyframes, config.snapThresholdSec, sections, safeActiveIdx, activeSrcIdx]);

  const toggleExcludeActive = useCallback(() => {
    setSections((prev) =>
      prev.map((s, i) => (i === safeActiveIdx ? { ...s, excluded: !s.excluded } : s))
    );
  }, [safeActiveIdx]);

  const setActiveSpeed = useCallback(
    (spd: number) => {
      const lo = Math.min(config.minSpeed, config.maxSpeed);
      const hi = Math.max(config.minSpeed, config.maxSpeed);
      const clamped = clamp(Math.round(spd * 100) / 100, lo, hi);
      setSections((prev) =>
        prev.map((s, i) => (i === safeActiveIdx ? { ...s, speed: clamped } : s))
      );
    },
    [safeActiveIdx, config.minSpeed, config.maxSpeed]
  );

  const openSpeedInput = useCallback(() => {
    if (!activeSection) return;
    setSpeedDraft(String(activeSection.speed));
    setSpeedEditing(true);
  }, [activeSection]);

  const commitSpeedInput = useCallback(() => {
    const parsed = parseFloat(speedDraft);
    if (Number.isFinite(parsed) && parsed > 0) {
      setActiveSpeed(parsed);
    }
    setSpeedEditing(false);
  }, [speedDraft, setActiveSpeed]);

  const cancelSpeedInput = useCallback(() => {
    setSpeedEditing(false);
  }, []);

  useEffect(() => {
    if (!editorActive || helpOpen || !activeSection) {
      setSpeedEditing(false);
    }
  }, [editorActive, helpOpen, activeSection]);

  useEffect(() => {
    setSpeedEditing(false);
  }, [safeActiveIdx]);

  useEffect(() => {
    if (!speedEditing) return;
    const raf = window.requestAnimationFrame(() => {
      speedInputRef.current?.focus();
      speedInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [speedEditing]);

  const setActiveBoundary = useCallback(
    (edge: 'start' | 'end') => {
      const secObj = sectionsRef.current[safeActiveIdx];
      if (!secObj) return;
      const srcIdx = secObj.srcIdx ?? 1;
      if (srcIdx !== activeSrcIdx) {
        seekTo(edge === 'start' ? secObj.startTime : secObj.endTime, srcIdx);
        return;
      }
      const srcObj = sources[srcIdx - 1] ?? currentSource;
      const snap = findNearestKeyframe(
        timePos,
        srcObj.keyframes,
        snapKeyframes,
        config.snapThresholdSec
      );
      const t = snap.time;
      let nextActiveIdx = safeActiveIdx;

      const cur = sectionsRef.current;
      const next = cur.map((s) => ({ ...s }));
      const sec = next[safeActiveIdx];
      if (!sec) return;

      if (edge === 'start') {
        const prevSec = next[safeActiveIdx - 1];
        const samePrev =
          prevSec &&
          (prevSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(prevSec.endTime - sec.startTime) < 0.02;

        if (samePrev && prevSec.excluded) {
          const val = clamp(t, prevSec.startTime, sec.endTime - MIN_SEC_DUR);
          if (val <= prevSec.startTime + MIN_SEC_DUR) {
            sec.startTime = prevSec.startTime;
            next.splice(safeActiveIdx - 1, 1);
            nextActiveIdx = Math.max(0, safeActiveIdx - 1);
          } else {
            prevSec.endTime = val;
            sec.startTime = val;
          }
        } else if (!sec.excluded && t > sec.startTime + MIN_SEC_DUR) {
          const val = clamp(t, sec.startTime + MIN_SEC_DUR, sec.endTime - MIN_SEC_DUR);
          if (val > sec.startTime + MIN_SEC_DUR && sec.endTime - val >= MIN_SEC_DUR) {
            const cutSec: Section = {
              id: nextIdRef.current++,
              srcIdx,
              startTime: sec.startTime,
              endTime: val,
              speed: sec.speed,
              excluded: true,
            };
            sec.startTime = val;
            next.splice(safeActiveIdx, 0, cutSec);
            nextActiveIdx = safeActiveIdx + 1;
          }
        } else if (samePrev) {
          const val = clamp(t, prevSec.startTime + MIN_SEC_DUR, sec.endTime - MIN_SEC_DUR);
          prevSec.endTime = val;
          sec.startTime = val;
        } else {
          sec.startTime = clamp(t, 0, sec.endTime - MIN_SEC_DUR);
        }
      } else {
        const nextSec = next[safeActiveIdx + 1];
        const sameNext =
          nextSec &&
          (nextSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(nextSec.startTime - sec.endTime) < 0.02;

        if (sameNext && nextSec.excluded) {
          const val = clamp(t, sec.startTime + MIN_SEC_DUR, nextSec.endTime);
          if (val >= nextSec.endTime - MIN_SEC_DUR) {
            sec.endTime = nextSec.endTime;
            next.splice(safeActiveIdx + 1, 1);
          } else {
            nextSec.startTime = val;
            sec.endTime = val;
          }
        } else if (!sec.excluded && t < sec.endTime - MIN_SEC_DUR) {
          const val = clamp(t, sec.startTime + MIN_SEC_DUR, sec.endTime - MIN_SEC_DUR);
          if (val < sec.endTime - MIN_SEC_DUR && val - sec.startTime >= MIN_SEC_DUR) {
            const cutSec: Section = {
              id: nextIdRef.current++,
              srcIdx,
              startTime: val,
              endTime: sec.endTime,
              speed: sec.speed,
              excluded: true,
            };
            sec.endTime = val;
            next.splice(safeActiveIdx + 1, 0, cutSec);
          }
        } else if (sameNext) {
          const val = clamp(t, sec.startTime + MIN_SEC_DUR, nextSec.endTime - MIN_SEC_DUR);
          nextSec.startTime = val;
          sec.endTime = val;
        } else {
          sec.endTime = clamp(t, sec.startTime + MIN_SEC_DUR, srcObj.duration);
        }
      }

      sectionsRef.current = next;
      setSections(next);
      if (nextActiveIdx !== safeActiveIdx) {
        setActiveIdx(nextActiveIdx);
      }
    },
    [safeActiveIdx, activeSrcIdx, sources, currentSource, timePos, snapKeyframes, config.snapThresholdSec, seekTo]
  );

  const cycleAudioTrack = useCallback(() => {
    const curIdx = DEMO_AUDIO_TRACKS.findIndex((t) => t.id === selectedAid);
    const nextTrack = DEMO_AUDIO_TRACKS[(curIdx + 1) % DEMO_AUDIO_TRACKS.length];
    setSelectedAid(nextTrack.id);
  }, [selectedAid]);

  const runSimulatedExport = useCallback(() => {
    if (exportPlan.keptCount === 0) return;
    if (exportTimerRef.current) window.clearInterval(exportTimerRef.current);
    if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);

    const startWall = performance.now();
    const totalSimMs = exportPlan.mode === 'Lossless Copy' ? 1100 : 2800;

    setExportBadge({
      status: 'running',
      mode: exportPlan.mode,
      outPath: exportPlan.outputPath,
      elapsed: 0,
      message: `Exporting (${exportPlan.mode})...`,
    });

    exportTimerRef.current = window.setInterval(() => {
      const elapsedSec = (performance.now() - startWall) / 1000;
      if (elapsedSec * 1000 >= totalSimMs) {
        if (exportTimerRef.current) window.clearInterval(exportTimerRef.current);
        setLastExportPath(exportPlan.outputPath);
        setExportBadge({
          status: 'success',
          mode: exportPlan.mode,
          outPath: exportPlan.outputPath,
          elapsed: elapsedSec,
          message: `Export Complete (${exportPlan.mode} · ${elapsedSec.toFixed(1)}s)`,
        });
        dismissTimerRef.current = window.setTimeout(() => setExportBadge(null), 6500);
      } else {
        setExportBadge({
          status: 'running',
          mode: exportPlan.mode,
          outPath: exportPlan.outputPath,
          elapsed: elapsedSec,
          message: `Exporting (${exportPlan.mode}) · ${elapsedSec.toFixed(1)}s`,
        });
      }
    }, 100);
  }, [exportPlan]);

  const cancelExport = useCallback(() => {
    if (exportTimerRef.current) window.clearInterval(exportTimerRef.current);
    setExportBadge({
      status: 'error',
      mode: exportPlan.mode,
      outPath: exportPlan.outputPath,
      elapsed: 0,
      message: 'Export cancelled',
    });
    dismissTimerRef.current = window.setTimeout(() => setExportBadge(null), 3500);
  }, [exportPlan]);

  const previewLastExport = useCallback(() => {
    if (!lastExportPath) return;
    if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
    setExportBadge({
      status: 'success',
      mode: 'ffplay',
      outPath: lastExportPath,
      elapsed: 0,
      message: 'Launched portable ffplay preview',
    });
    dismissTimerRef.current = window.setTimeout(() => setExportBadge(null), 3500);
  }, [lastExportPath]);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) window.clearInterval(exportTimerRef.current);
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      const parts = config.toggleKey.toLowerCase().split('+').map((s) => s.trim());
      const mainKey = parts[parts.length - 1] || 't';
      const needCtrl = parts.includes('ctrl');
      const needAlt = parts.includes('alt');
      const needShift = parts.includes('shift');
      if (
        e.key.toLowerCase() === mainKey &&
        e.ctrlKey === needCtrl &&
        e.altKey === needAlt &&
        (needShift ? e.shiftKey : true)
      ) {
        e.preventDefault();
        setEditorActive((v) => {
          if (v) setHelpOpen(false);
          return !v;
        });
        return;
      }

      if (!editorActive) return;

      if (e.key.toLowerCase() === config.themeKey.toLowerCase()) {
        e.preventDefault();
        onCycleTheme();
        return;
      }

      if (
        e.key.toLowerCase() === config.helpKey.toLowerCase() ||
        e.key === '?' ||
        e.key === 'F1'
      ) {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (helpOpen) {
          setHelpOpen(false);
        } else {
          setEditorActive(false);
        }
        return;
      }

      if (helpOpen) {
        if (e.key === '1') {
          e.preventDefault();
          setHelpTab(1);
        } else if (e.key === '2') {
          e.preventDefault();
          setHelpTab(2);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          setHelpTab((t) => (t === 1 ? 2 : 1));
        }
        return;
      }

      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        shiftActiveSection(-1);
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        shiftActiveSection(1);
        return;
      }

      if (e.key.toLowerCase() === config.joinKey.toLowerCase()) {
        e.preventDefault();
        if (hasAnyLocalVideo) {
          combineInputRef.current?.click();
        } else {
          addDemoClip();
        }
      } else if (e.key.toLowerCase() === config.speedKey.toLowerCase()) {
        e.preventDefault();
        openSpeedInput();
      } else if (e.key.toLowerCase() === config.splitKey.toLowerCase()) {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key === config.setStartKey) {
        e.preventDefault();
        setActiveBoundary('start');
      } else if (e.key === config.setEndKey) {
        e.preventDefault();
        setActiveBoundary('end');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        toggleExcludeActive();
      } else if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPaused(true);
        seekTo(timePos - FRAME_STEP);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPaused(true);
        seekTo(timePos + FRAME_STEP);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = clamp(safeActiveIdx - 1, 0, sections.length - 1);
        const s = sections[prevIdx];
        setActiveIdx(prevIdx);
        if (s) seekTo(s.startTime, s.srcIdx ?? 1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = clamp(safeActiveIdx + 1, 0, sections.length - 1);
        const s = sections[nextIdx];
        setActiveIdx(nextIdx);
        if (s) seekTo(s.startTime, s.srcIdx ?? 1);
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSnapKeyframes((v) => !v);
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLoopActive((v) => !v);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setMuteAudio((v) => !v);
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        cycleAudioTrack();
      } else if (e.key.toLowerCase() === config.previewExportKey.toLowerCase()) {
        e.preventDefault();
        previewLastExport();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editorActive,
    helpOpen,
    config.toggleKey,
    config.themeKey,
    config.helpKey,
    config.joinKey,
    config.splitKey,
    config.setStartKey,
    config.setEndKey,
    config.previewExportKey,
    onCycleTheme,
    hasAnyLocalVideo,
    addDemoClip,
    shiftActiveSection,
    splitAtPlayhead,
    setActiveBoundary,
    toggleExcludeActive,
    seekTo,
    timePos,
    safeActiveIdx,
    sections,
    cycleAudioTrack,
    previewLastExport,
  ]);

  const clientToOsd = useCallback(
    (clientX: number, clientY: number) => {
      const el = stageRef.current;
      if (!el) return { x: -1, y: -1 };
      const rect = el.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / rect.width) * L.canvasW,
        y: ((clientY - rect.top) / rect.height) * L.canvasH,
      };
    },
    [L.canvasW, L.canvasH]
  );

  const computeDropSlotIndex = useCallback(
    (osdX: number, draggedSecIdx: number): number => {
      if (slots.length <= 1) return draggedSecIdx;
      const targetTl = xToTime(osdX, dispDur);
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i];
        const mid = sl.slotStart + sl.dur / 2;
        if (targetTl < mid) {
          return i > draggedSecIdx ? i - 1 : i;
        }
      }
      return slots.length - 1;
    },
    [slots, xToTime, dispDur]
  );

  const applyDragAtOsdX = useCallback(
    (osdX: number, dragArg: DragState) => {
      const drag = dragRef.current ?? dragArg;
      if (!drag) return;

      if (drag.kind === 'scrub') {
        const rawTl = xToTime(osdX, dispDur);
        const mapped = timelineToSource(rawTl);
        if (mapped) {
          setActiveIdx(mapped.idx);
          seekTo(mapped.srcTime, mapped.srcIdx);
        }
        return;
      }

      if (drag.kind === 'dragPending') {
        if (Math.abs(osdX - drag.startX) >= 7 && sectionsRef.current.length > 1) {
          const dropIdx = computeDropSlotIndex(osdX, drag.secIdx);
          updateDragging({
            kind: 'reorder',
            secIdx: drag.secIdx,
            dropIdx,
            ghostW: drag.ghostW,
          });
        }
        return;
      }

      if (drag.kind === 'reorder') {
        const dropIdx = computeDropSlotIndex(osdX, drag.secIdx);
        updateDragging({
          kind: 'reorder',
          secIdx: drag.secIdx,
          dropIdx,
          ghostW: drag.ghostW,
        });
        return;
      }

      const targetTl = xToTime(osdX, drag.totalDur);
      const curSections = sectionsRef.current;
      const next = curSections.map((s) => ({ ...s }));
      const sec = next[drag.secIdx];
      if (!sec) return;
      const srcIdx = sec.srcIdx ?? 1;
      const srcObj = sources[srcIdx - 1] ?? currentSource;

      if (drag.kind === 'start') {
        const prevSec = next[drag.secIdx - 1];
        const isLinked = drag.linkedIdx !== null && prevSec;
        const base = drag.origStart + (targetTl - drag.slotStart);
        const { time: snapped } = findNearestKeyframe(
          base,
          srcObj.keyframes,
          snapKeyframes,
          config.snapThresholdSec
        );
        const lo = isLinked ? prevSec.startTime + MIN_SEC_DUR : 0;
        const hi = sec.endTime - MIN_SEC_DUR;
        const val = clamp(snapped, lo, hi);
        if (drag.linkedIdx === null && !sec.excluded && val > drag.origStart + MIN_SEC_DUR) {
          const cutSec: Section = {
            id: nextIdRef.current++,
            srcIdx,
            startTime: drag.origStart,
            endTime: val,
            speed: sec.speed,
            excluded: true,
          };
          sec.startTime = val;
          next.splice(drag.secIdx, 0, cutSec);
          const delta = val - drag.origStart;
          const nextDrag: DragState = {
            kind: 'start',
            secIdx: drag.secIdx + 1,
            linkedIdx: drag.secIdx,
            origStart: val,
            origEnd: drag.origEnd,
            slotStart: drag.slotStart + delta,
            slotEnd: drag.slotEnd,
            totalDur: drag.totalDur,
          };
          updateDragging(nextDrag);
          setActiveIdx(nextDrag.secIdx);
        } else {
          sec.startTime = val;
          if (isLinked) prevSec.endTime = val;
        }
        sectionsRef.current = next;
        setSections(next);
        seekTo(val, srcIdx);
      } else {
        const nextSec = next[drag.secIdx + 1];
        const isLinked = drag.linkedIdx !== null && nextSec;
        const base = drag.origEnd + (targetTl - drag.slotEnd);
        const { time: snapped } = findNearestKeyframe(
          base,
          srcObj.keyframes,
          snapKeyframes,
          config.snapThresholdSec
        );
        const lo = sec.startTime + MIN_SEC_DUR;
        const hi = isLinked ? nextSec.endTime - MIN_SEC_DUR : srcObj.duration;
        const val = clamp(snapped, lo, hi);
        if (drag.linkedIdx === null && !sec.excluded && val < drag.origEnd - MIN_SEC_DUR) {
          const cutSec: Section = {
            id: nextIdRef.current++,
            srcIdx,
            startTime: val,
            endTime: drag.origEnd,
            speed: sec.speed,
            excluded: true,
          };
          sec.endTime = val;
          next.splice(drag.secIdx + 1, 0, cutSec);
          const delta = val - drag.origEnd;
          updateDragging({
            kind: 'end',
            secIdx: drag.secIdx,
            linkedIdx: drag.secIdx + 1,
            origStart: drag.origStart,
            origEnd: val,
            slotStart: drag.slotStart,
            slotEnd: drag.slotEnd + delta,
            totalDur: drag.totalDur,
          });
        } else {
          sec.endTime = val;
          if (isLinked) nextSec.startTime = val;
        }
        sectionsRef.current = next;
        setSections(next);
        seekTo(val, srcIdx);
      }
    },
    [
      xToTime,
      dispDur,
      timelineToSource,
      seekTo,
      sources,
      currentSource,
      computeDropSlotIndex,
      updateDragging,
      snapKeyframes,
      config.snapThresholdSec,
    ]
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const osd = clientToOsd(e.clientX, e.clientY);
      setHoverOsd(osd);
      applyDragAtOsdX(osd.x, dragRef.current ?? dragging);
    };
    const onUp = (e: PointerEvent) => {
      const activeDrag = dragRef.current ?? dragging;
      const osd = clientToOsd(e.clientX, e.clientY);
      if (activeDrag.kind === 'dragPending') {
        const rawTl = xToTime(osd.x, dispDur);
        const mapped = timelineToSource(rawTl);
        if (mapped) {
          setActiveIdx(mapped.idx);
          seekTo(mapped.srcTime, mapped.srcIdx);
        }
      } else if (activeDrag.kind === 'reorder') {
        moveSection(activeDrag.secIdx, activeDrag.dropIdx);
      }
      updateDragging(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, clientToOsd, applyDragAtOsdX, xToTime, dispDur, timelineToSource, seekTo, moveSection, updateDragging]);

  const handleTrackPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (helpOpen) return;
    const osd = clientToOsd(e.clientX, e.clientY);

    // 1. Playhead cap grab (highest priority above timeline so playhead is always grabbable)
    if (dispDur > 0) {
      const tlPos = sourceToTimeline(timePos, safeActiveIdx);
      const px = timeToX(tlPos, dispDur);
      if (Math.abs(osd.x - px) <= 12 && osd.y >= L.rulerY - 10 && osd.y <= L.timelineY + 2) {
        const drag: DragState = { kind: 'scrub' };
        updateDragging(drag);
        applyDragAtOsdX(osd.x, drag);
        return;
      }
    }

    // 2. Ruler scrub strip
    if (
      osd.x >= L.trackX - 8 &&
      osd.x <= L.trackX + L.trackW + 8 &&
      osd.y >= L.rulerY - 8 &&
      osd.y <= L.timelineY
    ) {
      const drag: DragState = { kind: 'scrub' };
      updateDragging(drag);
      applyDragAtOsdX(osd.x, drag);
      return;
    }

    // 3. Section boundary handles
    if (osd.y >= L.timelineY && osd.y <= L.timelineY + L.timelineH && slots.length > 0) {
      const order = [safeActiveIdx, ...slots.map((sl) => sl.idx).filter((i) => i !== safeActiveIdx)];
      for (const i of order) {
        const sl = slots[i];
        if (!sl) continue;
        const s = sl.sec;
        const sx = timeToX(sl.slotStart, dispDur);
        const ex = timeToX(sl.slotEnd, dispDur);
        const sw = ex - sx;
        const hitW = Math.min(L.handleHitW, Math.max(3, sw * 0.35));
        const distS = Math.abs(osd.x - sx);
        const distE = Math.abs(osd.x - ex);
        if (distS <= hitW && distS <= distE) {
          const prev = sections[i - 1];
          const linkedIdx =
            prev &&
            (prev.srcIdx ?? 1) === (s.srcIdx ?? 1) &&
            Math.abs(prev.endTime - s.startTime) < 0.02
              ? i - 1
              : null;
          setActiveIdx(i);
          const drag: DragState = {
            kind: 'start',
            secIdx: i,
            linkedIdx,
            origStart: s.startTime,
            origEnd: s.endTime,
            slotStart: sl.slotStart,
            slotEnd: sl.slotEnd,
            totalDur: dispDur,
          };
          updateDragging(drag);
          applyDragAtOsdX(osd.x, drag);
          return;
        }
        if (distE <= hitW) {
          const nxt = sections[i + 1];
          const linkedIdx =
            nxt &&
            (nxt.srcIdx ?? 1) === (s.srcIdx ?? 1) &&
            Math.abs(nxt.startTime - s.endTime) < 0.02
              ? i + 1
              : null;
          setActiveIdx(i);
          const drag: DragState = {
            kind: 'end',
            secIdx: i,
            linkedIdx,
            origStart: s.startTime,
            origEnd: s.endTime,
            slotStart: sl.slotStart,
            slotEnd: sl.slotEnd,
            totalDur: dispDur,
          };
          updateDragging(drag);
          applyDragAtOsdX(osd.x, drag);
          return;
        }
      }
    }

    // 4. Section body -> click seeks & selects; horizontal drag rearranges section order
    if (
      osd.x >= L.trackX - 4 &&
      osd.x <= L.trackX + L.trackW + 4 &&
      osd.y >= L.timelineY &&
      osd.y <= L.timelineY + L.timelineH + 4
    ) {
      const rawTl = xToTime(osd.x, dispDur);
      const mapped = timelineToSource(rawTl);
      if (mapped) {
        const sl = slots[mapped.idx];
        const ghostW = sl ? timeToX(sl.slotEnd, dispDur) - timeToX(sl.slotStart, dispDur) : 70;
        setActiveIdx(mapped.idx);
        setDragging({
          kind: 'dragPending',
          secIdx: mapped.idx,
          startX: osd.x,
          ghostW,
        });
      }
    }
  };

  const handleTrackWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (helpOpen || duration <= 0) return;
    const osd = clientToOsd(e.clientX, e.clientY);
    if (osd.y < L.panelY) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const step = e.shiftKey ? FRAME_STEP : 1.0;
    seekTo(timePos + dir * step);
  };

  const handleLoadLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const url = URL.createObjectURL(file);
    sources.forEach((s) => {
      if (s.url) URL.revokeObjectURL(s.url);
    });
    const probeVid = document.createElement('video');
    probeVid.preload = 'metadata';
    probeVid.src = url;
    probeVid.onloadedmetadata = () => {
      const d = Number.isFinite(probeVid.duration) && probeVid.duration > 0 ? probeVid.duration : DEFAULT_DURATION;
      const w = probeVid.videoWidth || 1920;
      const h = probeVid.videoHeight || 1080;
      setSources([
        {
          id: 1,
          filename: file.name,
          duration: d,
          width: w,
          height: h,
          fps: 30,
          url,
          keyframes: generateDemoKeyframes(d),
          audioTracks: DEMO_AUDIO_TRACKS.slice(0, 1),
        },
      ]);
      setSections([{ id: 1, srcIdx: 1, startTime: 0, endTime: d, speed: 1.0, excluded: false }]);
      nextIdRef.current = 2;
      setActiveIdx(0);
      setActiveSrcIdx(1);
      setTimePos(0);
      setPaused(false);
    };
  };

  const handleCombineLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const url = URL.createObjectURL(file);
    const probeVid = document.createElement('video');
    probeVid.preload = 'metadata';
    probeVid.src = url;
    probeVid.onloadedmetadata = () => {
      const d = Number.isFinite(probeVid.duration) && probeVid.duration > 0 ? probeVid.duration : 15;
      const w = probeVid.videoWidth || 1280;
      const h = probeVid.videoHeight || 720;
      setSources((prev) => {
        const newId = prev.length + 1;
        const added: VideoSource = {
          id: newId,
          filename: file.name,
          duration: d,
          width: w,
          height: h,
          fps: 30,
          url,
          keyframes: generateDemoKeyframes(d),
          audioTracks: DEMO_AUDIO_TRACKS.slice(0, 1),
        };
        const newSec: Section = {
          id: nextIdRef.current++,
          srcIdx: newId,
          startTime: 0,
          endTime: d,
          speed: 1.0,
          excluded: false,
        };
        setSections((prevSecs) => {
          const next = [...prevSecs, newSec];
          setActiveIdx(next.length - 1);
          return next;
        });
        setActiveSrcIdx(newId);
        pendingVideoSeekRef.current = 0;
        setTimePos(0);
        return [...prev, added];
      });
    };
  };

  const handleCopyCmd = () => {
    navigator.clipboard.writeText(exportPlan.commandString);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const hoverInfo = useMemo(() => {
    if (!hoverOsd || dispDur <= 0) return null;
    if (
      hoverOsd.x < L.trackX ||
      hoverOsd.x > L.trackX + L.trackW ||
      hoverOsd.y < L.rulerY ||
      hoverOsd.y > L.timelineY + L.timelineH + 4
    ) {
      return null;
    }
    const rawTl = xToTime(hoverOsd.x, dispDur);
    const mapped = timelineToSource(rawTl);
    const sObj = mapped ? sources[(mapped.srcIdx ?? 1) - 1] ?? currentSource : currentSource;
    const snap = findNearestKeyframe(
      mapped ? mapped.srcTime : rawTl,
      sObj.keyframes,
      snapKeyframes,
      config.snapThresholdSec
    );
    return {
      x: hoverOsd.x,
      time: snap.time,
      snapped: snap.snapped,
      secNum: mapped ? mapped.idx + 1 : null,
      srcIdx: mapped ? mapped.srcIdx : 1,
    };
  }, [
    hoverOsd,
    dispDur,
    L.trackX,
    L.trackW,
    L.rulerY,
    L.timelineY,
    L.timelineH,
    xToTime,
    timelineToSource,
    sources,
    currentSource,
    snapKeyframes,
    config.snapThresholdSec,
  ]);

  const selectedAudioObj =
    DEMO_AUDIO_TRACKS.find((t) => t.id === selectedAid) ?? DEMO_AUDIO_TRACKS[0];

  // Build responsive flex button rows mirroring trimmer.lua exactly
  const exportModeShort =
    exportPlan.keptCount === 0
      ? 'None'
      : exportPlan.mode === 'Lossless Copy'
      ? 'Copy'
      : 'Filter';

  const makeExportBtn = (labelReady: string, weight: number): FlexButtonItem =>
    exportBadge?.status === 'running'
      ? {
          id: 'cancel_export',
          label: L.tier === 'mini' ? 'Cancel' : 'Cancel Export...',
          weight,
          variant: 'danger',
          onClick: cancelExport,
        }
      : {
          id: 'export',
          label: exportPlan.keptCount === 0 ? 'No Cuts' : labelReady,
          weight,
          variant: 'primary',
          disabled: exportPlan.keptCount === 0,
          onClick: runSimulatedExport,
        };

  const buttonRows = useMemo(() => {
    const full = L.tier === 'full';
    const isExcluded = activeSection?.excluded ?? false;
    const curSpd = activeSection?.speed ?? 1.0;

    if (L.tier === 'full' || L.tier === 'compact') {
      const row1: FlexButtonItem[] = [
        { id: 'play', label: paused ? 'Play' : 'Pause', weight: full ? 1.15 : 1.1, onClick: () => setPaused((p) => !p) },
        { id: 'step_back', label: '-1f', weight: 0.65, onClick: () => { setPaused(true); seekTo(timePos - FRAME_STEP); } },
        { id: 'step_fwd', label: '+1f', weight: 0.65, onClick: () => { setPaused(true); seekTo(timePos + FRAME_STEP); } },
        { id: 'prev_sec', label: full ? '< Sec' : '<', weight: full ? 0.85 : 0.65, disabled: safeActiveIdx <= 0, onClick: () => { const i = clamp(safeActiveIdx - 1, 0, sections.length - 1); const s = sections[i]; setActiveIdx(i); if (s) seekTo(s.startTime, s.srcIdx ?? 1); } },
        { id: 'next_sec', label: full ? 'Sec >' : '>', weight: full ? 0.85 : 0.65, disabled: safeActiveIdx >= sections.length - 1, onClick: () => { const i = clamp(safeActiveIdx + 1, 0, sections.length - 1); const s = sections[i]; setActiveIdx(i); if (s) seekTo(s.startTime, s.srcIdx ?? 1); } },
        { id: 'move_left', label: full ? '< Mv' : '<Mv', weight: 0.78, disabled: sections.length <= 1 || safeActiveIdx <= 0, onClick: () => shiftActiveSection(-1) },
        { id: 'move_right', label: full ? 'Mv >' : 'Mv>', weight: 0.78, disabled: sections.length <= 1 || safeActiveIdx >= sections.length - 1, onClick: () => shiftActiveSection(1) },
        { id: 'split', label: full ? `Split (${config.splitKey})` : 'Split', weight: full ? 1.2 : 1.05, onClick: splitAtPlayhead },
        { id: 'set_in', label: full ? `In ${config.setStartKey}` : config.setStartKey, weight: full ? 0.8 : 0.6, onClick: () => setActiveBoundary('start') },
        { id: 'set_out', label: full ? `Out ${config.setEndKey}` : config.setEndKey, weight: full ? 0.85 : 0.6, onClick: () => setActiveBoundary('end') },
        { id: 'exclude', label: isExcluded ? (full ? 'Restore' : 'Keep') : (full ? 'Cut/Drop' : 'Cut'), weight: full ? 1.25 : 0.95, variant: isExcluded ? 'success' : 'danger', onClick: toggleExcludeActive },
        { id: 'join_vid', label: full ? `+ Vid (${config.joinKey})` : '+Vid', weight: full ? 1.25 : 0.95, active: multiClips, onClick: () => (hasAnyLocalVideo ? combineInputRef.current?.click() : addDemoClip()) },
        { id: 'loop', label: full ? (loopActive ? 'Loop: ON' : 'Loop: OFF') : 'Loop', weight: full ? 1.25 : 0.95, active: loopActive, onClick: () => setLoopActive((v) => !v) },
        { id: 'snap', label: full ? (snapKeyframes ? 'Snap KF: ON' : 'Snap KF: OFF') : 'KF', weight: full ? 1.4 : 0.75, active: snapKeyframes, onClick: () => setSnapKeyframes((v) => !v) },
        { id: 'skip_cuts', label: full ? (skipExcluded ? 'Skip: ON' : 'Skip: OFF') : 'Skip', weight: full ? 1.3 : 0.85, active: skipExcluded, onClick: () => setSkipExcluded((v) => !v) },
        { id: 'reset', label: full ? 'Reset' : 'Rst', weight: full ? 0.95 : 0.75, onClick: () => resetSections(primarySource.duration) },
      ];

      const spdStr = formatSpeed(curSpd);
      const row2: FlexButtonItem[] = [
        {
          id: 'speed_input',
          label: full ? `Speed: ${spdStr} (${config.speedKey})` : `Spd: ${spdStr}`,
          weight: full ? 2.5 : 1.85,
          active: speedEditing,
          disabled: !activeSection,
          onClick: openSpeedInput,
        },
        { id: 'audio_cycle', label: full ? `Audio: #${selectedAudioObj.id} (${selectedAudioObj.lang})` : `A:#${selectedAudioObj.id}`, weight: full ? 2.3 : 1.15, onClick: cycleAudioTrack },
        { id: 'mute', label: full ? (muteAudio ? 'Mute: ON' : 'Mute: OFF') : 'Mute', weight: full ? 1.45 : 1.1, variant: muteAudio ? 'danger' : 'default', onClick: () => setMuteAudio((v) => !v) },
        makeExportBtn(full ? `Export · ${exportModeShort}` : 'Export', full ? 2.45 : 1.85),
        { id: 'preview_out', label: full ? `ffplay (${config.previewExportKey})` : 'ffplay', weight: full ? 1.25 : 1.1, disabled: !lastExportPath, onClick: previewLastExport },
        { id: 'theme', label: full ? `Theme (${config.themeKey})` : 'Clr', weight: full ? 1.25 : 0.7, onClick: onCycleTheme },
        { id: 'help', label: full ? `Help (${config.helpKey})` : '?', weight: full ? 1.05 : 0.65, active: helpOpen, onClick: () => setHelpOpen((v) => !v) },
        { id: 'close', label: full ? `Close (${config.toggleKey})` : 'Close', weight: full ? 1.35 : 1.0, onClick: () => { setHelpOpen(false); setEditorActive(false); } },
      ];

      return [
        { y: L.ctrlY, items: layoutFlexRow(row1, L.trackX, L.trackW, L.btnGap) },
        { y: L.ctrlY + L.btnH + L.rowGap, items: layoutFlexRow(row2, L.trackX, L.trackW, L.btnGap) },
      ];
    }

    const rowA: FlexButtonItem[] = [
      { id: 'play', label: paused ? 'Play' : 'Pause', weight: 1.3, onClick: () => setPaused((p) => !p) },
      { id: 'step_back', label: '-1f', weight: 0.8, onClick: () => { setPaused(true); seekTo(timePos - FRAME_STEP); } },
      { id: 'step_fwd', label: '+1f', weight: 0.8, onClick: () => { setPaused(true); seekTo(timePos + FRAME_STEP); } },
      { id: 'move_left', label: '<Mv', weight: 0.85, disabled: sections.length <= 1 || safeActiveIdx <= 0, onClick: () => shiftActiveSection(-1) },
      { id: 'move_right', label: 'Mv>', weight: 0.85, disabled: sections.length <= 1 || safeActiveIdx >= sections.length - 1, onClick: () => shiftActiveSection(1) },
      { id: 'split', label: 'Split', weight: 1.15, onClick: splitAtPlayhead },
      { id: 'set_in', label: config.setStartKey, weight: 0.65, onClick: () => setActiveBoundary('start') },
      { id: 'set_out', label: config.setEndKey, weight: 0.65, onClick: () => setActiveBoundary('end') },
    ];

    const rowB: FlexButtonItem[] = [
      { id: 'exclude', label: isExcluded ? 'Keep' : 'Cut', weight: 1.0, variant: isExcluded ? 'success' : 'danger', onClick: toggleExcludeActive },
      { id: 'join_vid', label: '+Vid', weight: 1.0, active: multiClips, onClick: () => (hasAnyLocalVideo ? combineInputRef.current?.click() : addDemoClip()) },
      { id: 'loop', label: 'Loop', weight: 0.9, active: loopActive, onClick: () => setLoopActive((v) => !v) },
      { id: 'snap', label: 'KF', weight: 0.75, active: snapKeyframes, onClick: () => setSnapKeyframes((v) => !v) },
      {
        id: 'speed_input',
        label: `Spd:${formatSpeed(curSpd)}`,
        weight: 1.65,
        active: speedEditing,
        disabled: !activeSection,
        onClick: openSpeedInput,
      },
    ];

    const rowC: FlexButtonItem[] = [
      { id: 'audio_cycle', label: `A:#${selectedAudioObj.id}`, weight: 1.0, onClick: cycleAudioTrack },
      { id: 'mute', label: 'Mute', weight: 0.95, variant: muteAudio ? 'danger' : 'default', onClick: () => setMuteAudio((v) => !v) },
      { id: 'reset', label: 'Rst', weight: 0.75, onClick: () => resetSections(primarySource.duration) },
      makeExportBtn(`Export (${exportModeShort})`, 2.15),
      { id: 'preview_out', label: 'ffplay', weight: 1.0, disabled: !lastExportPath, onClick: previewLastExport },
      { id: 'theme', label: 'Clr', weight: 0.7, onClick: onCycleTheme },
      { id: 'help', label: '?', weight: 0.6, active: helpOpen, onClick: () => setHelpOpen((v) => !v) },
      { id: 'close', label: 'Close', weight: 0.95, onClick: () => { setHelpOpen(false); setEditorActive(false); } },
    ];

    return [
      { y: L.ctrlY, items: layoutFlexRow(rowA, L.trackX, L.trackW, L.btnGap) },
      { y: L.ctrlY + L.btnH + L.rowGap, items: layoutFlexRow(rowB, L.trackX, L.trackW, L.btnGap) },
      { y: L.ctrlY + (L.btnH + L.rowGap) * 2, items: layoutFlexRow(rowC, L.trackX, L.trackW, L.btnGap) },
    ];
  }, [
    L,
    activeSection,
    paused,
    timePos,
    safeActiveIdx,
    sections,
    multiClips,
    hasAnyLocalVideo,
    addDemoClip,
    shiftActiveSection,
    loopActive,
    config,
    splitAtPlayhead,
    setActiveBoundary,
    toggleExcludeActive,
    snapKeyframes,
    skipExcluded,
    resetSections,
    primarySource.duration,
    speedEditing,
    openSpeedInput,
    selectedAudioObj,
    cycleAudioTrack,
    muteAudio,
    exportModeShort,
    exportPlan.keptCount,
    exportBadge?.status,
    cancelExport,
    runSimulatedExport,
    lastExportPath,
    previewLastExport,
    onCycleTheme,
    seekTo,
    helpOpen,
  ]);

  const speedBtnRect = useMemo(() => {
    for (const row of buttonRows) {
      const found = row.items.find((b) => b.id === 'speed_input');
      if (found) {
        return { x: found.x, y: row.y, w: found.w, h: L.btnH };
      }
    }
    return null;
  }, [buttonRows, L.btnH]);

  const infoFs = L.tier === 'full' ? 14 : L.tier === 'compact' ? 12 : 11;
  const btnFs = L.tier === 'full' ? 13 : L.tier === 'compact' ? 12 : 11;
  const infoY = L.rowInfoY + Math.floor(L.infoH / 2) + 4;

  const infoLeftText = useMemo(() => {
    if (!activeSection) return 'No media loaded';
    const orig = Math.max(0, activeSection.endTime - activeSection.startTime);
    const adj = orig / activeSection.speed;
    const clipTag = multiClips ? `Clip ${activeSection.srcIdx ?? 1} · ` : '';
    const clipTagShort = multiClips ? `V${activeSection.srcIdx ?? 1}·` : '';
    if (L.tier === 'full') {
      return `${clipTag}Section ${safeActiveIdx + 1}/${sections.length} [${
        activeSection.excluded ? 'DROPPED' : 'KEPT'
      }]   Start ${formatTime(activeSection.startTime)}   End ${formatTime(
        activeSection.endTime
      )}   Orig ${formatTime(orig)}   Adj ${formatTime(adj)}   ${formatSpeed(activeSection.speed)}`;
    }
    if (L.tier === 'compact') {
      return `${clipTagShort}#${safeActiveIdx + 1}/${sections.length} [${
        activeSection.excluded ? 'CUT' : 'KEPT'
      }] ${formatTime(activeSection.startTime)}-${formatTime(
        activeSection.endTime
      )} · ${formatSpeed(activeSection.speed)} (${formatTimeShort(adj)})`;
    }
    return L.trackW < 380
      ? `${clipTagShort}#${safeActiveIdx + 1}/${sections.length} ${
          activeSection.excluded ? 'CUT' : 'KEPT'
        } ${formatTimeShort(activeSection.startTime)}-${formatTimeShort(
          activeSection.endTime
        )} ${formatSpeed(activeSection.speed)}`
      : `${clipTagShort}#${safeActiveIdx + 1}/${sections.length} [${
          activeSection.excluded ? 'CUT' : 'KEPT'
        }] ${formatTimeShort(activeSection.startTime)}-${formatTimeShort(
          activeSection.endTime
        )} · ${formatSpeed(activeSection.speed)}`;
  }, [activeSection, L.tier, L.trackW, safeActiveIdx, sections.length, multiClips]);

  const infoRightText = useMemo(() => {
    const srcTag = multiClips ? `${sources.length} Clips · ` : '';
    if (L.tier === 'full') {
      return `${srcTag}${totalKeyframesCount} KF  ·  ${exportPlan.keptCount}/${sections.length} Kept  ·  Out ${formatTime(
        exportPlan.estimatedDuration
      )}  ·  ${exportPlan.mode}`;
    }
    if (L.tier === 'compact') {
      return `${srcTag}${exportPlan.keptCount}/${sections.length} Kept · Out ${formatTime(
        exportPlan.estimatedDuration
      )} · ${exportModeShort}`;
    }
    return L.trackW < 380
      ? `Out ${formatTimeShort(exportPlan.estimatedDuration)}`
      : `Out ${formatTimeShort(exportPlan.estimatedDuration)} · ${exportModeShort}`;
  }, [L.tier, L.trackW, totalKeyframesCount, exportPlan, sections.length, exportModeShort, multiClips, sources.length]);

  // Responsive badge geometry
  const badgeMargin = L.canvasW < 560 ? 8 : 16;
  const badgeW = Math.min(460, Math.max(220, L.canvasW - badgeMargin * 2));
  const badgeH = L.canvasH < 320 ? 50 : 62;
  const badgeX = L.canvasW - badgeW - badgeMargin;
  const badgeY = badgeMargin;

  return (
    <div className="space-y-6">
      {/* Workspace Utility Strip + Simulated mpv Window Size Switcher */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--studio-muted)]">
            {primarySource.url ? (
              <span className="font-medium text-[var(--studio-text-strong)]">{filename}</span>
            ) : (
              <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1">
                <span className="text-[11px] uppercase tracking-wider text-[var(--studio-muted)]">
                  Format
                </span>
                <select
                  aria-label="Sample input video format"
                  value={filename}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setSources((prev) =>
                      prev.map((s, idx) => (idx === 0 ? { ...s, filename: nextName } : s))
                    );
                  }}
                  className="bg-transparent font-mono text-xs font-semibold text-[var(--studio-text-strong)] focus:outline-none cursor-pointer"
                >
                  {DEMO_FORMAT_SAMPLES.map((sample) => (
                    <option
                      key={sample}
                      value={sample}
                      style={{
                        backgroundColor: palette.webSurface,
                        color: palette.webText,
                      }}
                    >
                      {sample}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-xs">
              OSD {winPreset.w}×{winPreset.h} ({L.tier} tier · {palette.label})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Interactive Window Size Tester */}
            <div className="flex items-center gap-1 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
              {WINDOW_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setWinPresetId(preset.id)}
                  className={`rounded px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    winPreset.id === preset.id
                      ? 'bg-[var(--studio-accent)] font-semibold text-[var(--studio-accent-fg)]'
                      : 'text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              onChange={handleLoadLocalVideo}
              className="hidden"
            />
            <input
              ref={combineInputRef}
              type="file"
              accept="video/*"
              onChange={handleCombineLocalVideo}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:bg-[var(--studio-surface-2)] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
              Load Video
            </button>
            <button
              type="button"
              onClick={() => combineInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-accent)] whitespace-nowrap shrink-0"
              title="Add a local second video file to combine onto the timeline"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--studio-accent)]" />
              + Video {sources.length + 1}
            </button>
            <button
              type="button"
              onClick={addDemoClip}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-accent)] whitespace-nowrap shrink-0"
              title="Append a sample clip right away to test multi-video combine and drag-reordering"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
              Demo Clip {sources.length + 1}
            </button>
            {(hasAnyLocalVideo || multiClips) && (
              <button
                type="button"
                onClick={() => {
                  sources.forEach((s) => {
                    if (s.url) URL.revokeObjectURL(s.url);
                  });
                  setSources([
                    {
                      id: 1,
                      filename: 'studio_capture_4k.mkv',
                      duration: DEFAULT_DURATION,
                      width: 1920,
                      height: 1080,
                      fps: 30,
                      url: null,
                      keyframes: generateDemoKeyframes(DEFAULT_DURATION),
                      audioTracks: DEMO_AUDIO_TRACKS,
                    },
                  ]);
                  setSections([
                    { id: 1, srcIdx: 1, startTime: 0, endTime: 12.5, speed: 1.0, excluded: false },
                    { id: 2, srcIdx: 1, startTime: 12.5, endTime: 25.0, speed: 2.0, excluded: false },
                    { id: 3, srcIdx: 1, startTime: 25.0, endTime: 37.5, speed: 1.0, excluded: true },
                    { id: 4, srcIdx: 1, startTime: 37.5, endTime: 60.0, speed: 0.5, excluded: false },
                  ]);
                  nextIdRef.current = 5;
                  setActiveIdx(1);
                  setActiveSrcIdx(1);
                  setTimePos(14.5);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-muted)] transition-colors hover:text-[var(--studio-text)] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditorActive((v) => !v)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                editorActive
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)]'
                  : 'border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-text)] hover:bg-[var(--studio-surface-2)]'
              }`}
            >
              {editorActive ? `Hide OSD (${config.toggleKey})` : `Open OSD (${config.toggleKey})`}
            </button>
          </div>
        </div>

        {/* Combined Clips Strip (only shown when 2+ clips are combined) */}
        {multiClips && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-xs">
            <span className="font-medium text-[var(--studio-muted)]">Combined Inputs:</span>
            {sources.map((src) => (
              <div
                key={src.id}
                className={`inline-flex items-center gap-2 rounded border px-2 py-1 font-mono ${
                  src.id === activeSrcIdx
                    ? 'border-[var(--studio-accent)] bg-[var(--studio-surface-2)] text-[var(--studio-text-strong)]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-bg)] text-[var(--studio-muted)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => seekTo(0, src.id)}
                  className="inline-flex items-center gap-1.5 text-left hover:text-[var(--studio-text-strong)]"
                >
                  <span className="font-semibold text-[var(--studio-accent)]">V{src.id}</span>
                  <span>{src.filename}</span>
                  <span className="opacity-70">
                    ({formatTimeShort(src.duration)} · {src.width}×{src.height})
                  </span>
                </button>
                {src.id > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove combined clip ${src.filename}`}
                    onClick={() => removeCombinedSource(src.id)}
                    className="rounded p-0.5 text-[var(--studio-muted)] hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            <span className="ml-auto text-[11px] text-[var(--studio-muted)]">
              Drag any timeline block left/right to rearrange clip & section order
            </span>
          </div>
        )}
      </div>

      {/* Simulated mpv Window Stage (renders at exact chosen window aspect ratio & size) */}
      <div className="flex justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-stage)] p-4">
        <div
          ref={stageRef}
          style={{
            width: winPreset.id === 'hd' ? '100%' : `${winPreset.w}px`,
            maxWidth: '100%',
            aspectRatio: `${winPreset.w} / ${winPreset.h}`,
          }}
          className="relative overflow-hidden rounded-md border border-[var(--studio-border)] bg-[#080A0F] select-none shadow-lg"
        >
          {currentSource.url ? (
            <video
              key={currentSource.id}
              ref={videoRef}
              src={currentSource.url}
              playsInline
              className="h-full w-full object-contain bg-black"
            />
          ) : (
            <canvas
              ref={canvasRef}
              width={winPreset.w}
              height={winPreset.h}
              className="h-full w-full block"
            />
          )}

          {/* Persistent Responsive Export Status Badge */}
          {exportBadge && (
            <svg
              viewBox={`0 0 ${L.canvasW} ${L.canvasH}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <g>
                <rect
                  x={badgeX}
                  y={badgeY}
                  width={badgeW}
                  height={badgeH}
                  rx={6}
                  fill={palette.osdPanelBg}
                  fillOpacity={0.95}
                  stroke={
                    exportBadge.status === 'success'
                      ? palette.osdSuccess
                      : exportBadge.status === 'error'
                      ? palette.osdDanger
                      : palette.osdAccent
                  }
                  strokeWidth={1.5}
                />
                <text
                  x={badgeX + 12}
                  y={badgeY + (badgeH < 56 ? 20 : 25)}
                  fill={
                    exportBadge.status === 'success'
                      ? palette.osdSuccess
                      : exportBadge.status === 'error'
                      ? palette.osdDanger
                      : palette.osdAccent
                  }
                  fontSize={badgeW < 300 ? 12 : 14}
                  fontWeight={600}
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {exportBadge.message}
                </text>
                <text
                  x={badgeX + 12}
                  y={badgeY + (badgeH < 56 ? 39 : 47)}
                  fill={palette.osdTextMuted}
                  fontSize={badgeW < 300 ? 10 : 12}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {exportBadge.outPath.length > 44
                    ? '...' + exportBadge.outPath.slice(-41)
                    : exportBadge.outPath}
                </text>
              </g>
            </svg>
          )}

          {/* Responsive Aspect-Correct mp.assdraw OSD Overlay */}
          {editorActive && (
            <svg
              viewBox={`0 0 ${L.canvasW} ${L.canvasH}`}
              className="absolute inset-0 h-full w-full"
              onPointerMove={(e) => setHoverOsd(clientToOsd(e.clientX, e.clientY))}
              onPointerLeave={() => {
                if (!dragging) setHoverOsd(null);
              }}
              onPointerDown={handleTrackPointerDown}
              onWheel={handleTrackWheel}
            >
              <defs>
                <pattern
                  id="excludedHatch"
                  width="10"
                  height="10"
                  patternTransform="rotate(35 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="10"
                    stroke={palette.osdTextMuted}
                    strokeOpacity="0.28"
                    strokeWidth="2"
                  />
                </pattern>
              </defs>

              {/* Outer Dock Panel */}
              <rect
                x={L.panelX}
                y={L.panelY}
                width={L.panelW}
                height={L.panelH}
                rx={8}
                fill={palette.osdPanelBg}
                fillOpacity={palette.isLight ? 0.96 : 0.93}
                stroke={palette.osdPanelBorder}
                strokeWidth={1.2}
              />

              {/* Row 1: Section Info & Export Summary */}
              <text
                x={L.trackX}
                y={infoY}
                fill={palette.osdText}
                fontSize={infoFs}
                fontWeight={600}
                fontFamily="JetBrains Mono, monospace"
              >
                {infoLeftText}
              </text>
              <text
                x={L.trackX + L.trackW}
                y={infoY}
                textAnchor="end"
                fill={palette.osdTextMuted}
                fontSize={Math.max(10, infoFs - 1)}
                fontFamily="JetBrains Mono, monospace"
              >
                {infoRightText}
              </text>

              {/* Row 2: Scrub Ruler */}
              <rect
                x={L.trackX}
                y={L.rulerY}
                width={L.trackW}
                height={L.rulerH}
                rx={3}
                fill={palette.osdTrackBg}
                className="cursor-ew-resize"
              />
              {(() => {
                const ticks = L.tier === 'full' ? 8 : L.tier === 'compact' ? 4 : 2;
                const rulerFs = L.tightH ? 9.5 : L.tier === 'full' ? 11 : 10;
                return Array.from({ length: ticks + 1 }).map((_, i) => {
                  const frac = i / ticks;
                  const tx = L.trackX + frac * L.trackW;
                  const anchor = i === 0 ? 'start' : i === ticks ? 'end' : 'middle';
                  const lbl =
                    L.tier === 'mini'
                      ? formatTimeShort(frac * dispDur)
                      : formatTime(frac * dispDur);
                  return (
                    <g key={i} className="pointer-events-none">
                      <line
                        x1={tx}
                        y1={L.rulerY + L.rulerH - 4}
                        x2={tx}
                        y2={L.rulerY + L.rulerH}
                        stroke={palette.osdTextMuted}
                        strokeOpacity={0.7}
                        strokeWidth={1}
                      />
                      <text
                        x={tx}
                        y={L.rulerY + L.rulerH - 5}
                        textAnchor={anchor}
                        fill={palette.osdTextMuted}
                        fontSize={rulerFs}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {lbl}
                      </text>
                    </g>
                  );
                });
              })()}

              {/* Row 3: Arranged Multi-Section Timeline Track */}
              <rect
                x={L.trackX}
                y={L.timelineY}
                width={L.trackW}
                height={L.timelineH}
                rx={4}
                fill={palette.osdTrackBg}
                stroke={palette.osdPanelBorder}
                strokeWidth={1}
              />

              {(() => {
                const isReordering = dragging?.kind === 'reorder';
                const draggedIdx = isReordering ? dragging.secIdx : -1;

                return (
                  <>
                    {slots.map((sl) => {
                      const sec = sl.sec;
                      const idx = sl.idx;
                      const sx = timeToX(sl.slotStart, dispDur);
                      const ex = timeToX(sl.slotEnd, dispDur);
                      const sw = Math.max(4, ex - sx);
                      const isActive = idx === safeActiveIdx;
                      const isDragged = isReordering && idx === draggedIdx;

                      let fill = palette.osdSegNormal;
                      if (sec.excluded) fill = palette.osdSegExcluded;
                      else if (sec.speed > 1.005) fill = palette.osdSegFast;
                      else if (sec.speed < 0.995) fill = palette.osdSegSlow;

                      const badge = sec.excluded ? 'CUT' : formatSpeed(sec.speed);
                      const clipPrefix = multiClips ? `V${sl.srcIdx}·` : '';
                      const gripPad = Math.max(6, Math.floor(L.timelineH * 0.24));
                      const r = Math.min(3, Math.floor(sw / 2));

                      return (
                        <g key={sec.id}>
                          <rect
                            x={sx}
                            y={L.timelineY + 2}
                            width={sw}
                            height={L.timelineH - 4}
                            rx={r}
                            fill={fill}
                            fillOpacity={isDragged ? 0.35 : sec.excluded ? 0.72 : 0.9}
                            stroke={isActive ? palette.osdActiveBorder : palette.osdPanelBg}
                            strokeWidth={isActive ? 2 : 1}
                            className={isReordering ? 'cursor-grabbing' : 'cursor-grab'}
                          />
                          {sec.excluded && (
                            <rect
                              x={sx}
                              y={L.timelineY + 2}
                              width={sw}
                              height={L.timelineH - 4}
                              rx={r}
                              fill="url(#excludedHatch)"
                              className="pointer-events-none"
                            />
                          )}
                          {sw >= 14 && L.timelineH >= 24 && (
                            <>
                              <rect
                                x={sx + 2}
                                y={L.timelineY + gripPad}
                                width={3}
                                height={L.timelineH - gripPad * 2}
                                rx={1}
                                fill={isActive ? palette.osdActiveBorder : palette.osdTextMuted}
                                fillOpacity={isActive ? 0.95 : 0.45}
                                className="cursor-ew-resize"
                              />
                              <rect
                                x={ex - 5}
                                y={L.timelineY + gripPad}
                                width={3}
                                height={L.timelineH - gripPad * 2}
                                rx={1}
                                fill={isActive ? palette.osdActiveBorder : palette.osdTextMuted}
                                fillOpacity={isActive ? 0.95 : 0.45}
                                className="cursor-ew-resize"
                              />
                            </>
                          )}
                          {sw >= 74 && L.timelineH >= 40 ? (
                            <g className="pointer-events-none">
                              <text
                                x={sx + sw / 2}
                                y={L.timelineY + L.timelineH / 2 - 2}
                                textAnchor="middle"
                                fill={sec.excluded ? palette.osdTextMuted : palette.osdText}
                                fontSize={L.tier === 'full' ? 13 : 12}
                                fontWeight={700}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {`${clipPrefix}#${idx + 1} ${badge}`}
                              </text>
                              <text
                                x={sx + sw / 2}
                                y={L.timelineY + L.timelineH / 2 + 13}
                                textAnchor="middle"
                                fill={sec.excluded ? palette.osdTextMuted : palette.osdText}
                                fillOpacity={0.78}
                                fontSize={10}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {formatTime((sec.endTime - sec.startTime) / sec.speed)}
                              </text>
                            </g>
                          ) : sw >= 30 ? (
                            <text
                              x={sx + sw / 2}
                              y={L.timelineY + L.timelineH / 2 + 4}
                              textAnchor="middle"
                              fill={sec.excluded ? palette.osdTextMuted : palette.osdText}
                              fontSize={L.tier === 'mini' ? 11 : 12}
                              fontWeight={700}
                              fontFamily="JetBrains Mono, monospace"
                              className="pointer-events-none"
                            >
                              {multiClips && sw >= 48 ? `${clipPrefix}${badge}` : badge}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}

                    {/* Keyframe Ticks (mapped through arranged timeline slots) */}
                    <g className="pointer-events-none">
                      {slots.map((sl) => {
                        const sObj = sources[(sl.srcIdx ?? 1) - 1] ?? currentSource;
                        const kfs = sObj.keyframes;
                        const tickH = Math.min(9, Math.floor(L.timelineH * 0.22));
                        return kfs.map((kf, ki) => {
                          if (kf < sl.sec.startTime || kf > sl.sec.endTime) return null;
                          const tlKf = sl.slotStart + (kf - sl.sec.startTime);
                          const kx = timeToX(tlKf, dispDur);
                          return (
                            <g key={`${sl.idx}-${ki}`}>
                              <line
                                x1={kx}
                                y1={L.timelineY + 1}
                                x2={kx}
                                y2={L.timelineY + 1 + tickH}
                                stroke={palette.osdKeyframe}
                                strokeOpacity={0.8}
                                strokeWidth={1.2}
                              />
                              <line
                                x1={kx}
                                y1={L.timelineY + L.timelineH - 1 - tickH}
                                x2={kx}
                                y2={L.timelineY + L.timelineH - 1}
                                stroke={palette.osdKeyframe}
                                strokeOpacity={0.8}
                                strokeWidth={1.2}
                              />
                            </g>
                          );
                        });
                      })}
                    </g>

                    {/* Drag-to-Reorder drop insertion indicator & floating ghost block */}
                    {isReordering && dragging.kind === 'reorder' && slots[dragging.dropIdx] && (
                      <g className="pointer-events-none">
                        {(() => {
                          const targetSl = slots[dragging.dropIdx];
                          const dropX =
                            dragging.dropIdx > dragging.secIdx
                              ? timeToX(targetSl.slotEnd, dispDur)
                              : timeToX(targetSl.slotStart, dispDur);
                          const ghostW = clamp(
                            dragging.ghostW || 80,
                            64,
                            Math.min(180, L.trackW * 0.4)
                          );
                          const ghostX = clamp(
                            (hoverOsd?.x ?? dropX) - ghostW / 2,
                            L.trackX,
                            L.trackX + L.trackW - ghostW
                          );
                          return (
                            <>
                              <rect
                                x={dropX - 2}
                                y={L.timelineY - 4}
                                width={4}
                                height={L.timelineH + 8}
                                rx={1}
                                fill={palette.osdAccent}
                                stroke={palette.osdActiveBorder}
                                strokeWidth={1}
                              />
                              <rect
                                x={ghostX}
                                y={L.timelineY - 2}
                                width={ghostW}
                                height={L.timelineH + 4}
                                rx={4}
                                fill={palette.osdAccent}
                                fillOpacity={0.85}
                                stroke={palette.osdActiveBorder}
                                strokeWidth={1.5}
                              />
                              <text
                                x={ghostX + ghostW / 2}
                                y={L.timelineY + L.timelineH / 2 + 4}
                                textAnchor="middle"
                                fill={palette.osdActiveText}
                                fontSize={11}
                                fontWeight={700}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {`#${dragging.secIdx + 1} -> Pos #${dragging.dropIdx + 1}`}
                              </text>
                            </>
                          );
                        })()}
                      </g>
                    )}

                    {/* Playhead mapped onto arranged timeline */}
                    {dispDur > 0 &&
                      (() => {
                        const tlPos = sourceToTimeline(timePos, safeActiveIdx);
                        const px = timeToX(tlPos, dispDur);
                        const isScrubbing = dragging?.kind === 'scrub';
                        const phHover =
                          isScrubbing ||
                          (hoverOsd !== null &&
                            Math.abs(hoverOsd.x - px) <= 12 &&
                            hoverOsd.y >= L.rulerY - 10 &&
                            hoverOsd.y <= L.timelineY + L.timelineH + 4);
                        const capW = phHover ? 7 : 6;
                        return (
                          <g className="pointer-events-none">
                            <line
                              x1={px}
                              y1={L.rulerY}
                              x2={px}
                              y2={L.timelineY + L.timelineH + 4}
                              stroke={palette.osdPlayhead}
                              strokeWidth={phHover ? 3 : 2}
                            />
                            <polygon
                              points={`${px - capW},${L.rulerY - 4} ${px + capW},${L.rulerY - 4} ${
                                px + capW
                              },${L.rulerY + 2} ${px},${L.rulerY + 9} ${px - capW},${L.rulerY + 2}`}
                              fill={palette.osdPlayhead}
                              stroke={phHover ? palette.osdActiveBorder : palette.osdPanelBg}
                              strokeWidth={1}
                            />
                          </g>
                        );
                      })()}

                    {/* Hover Timestamp Tooltip (floats cleanly above dock) */}
                    {hoverInfo && (
                      <g className="pointer-events-none">
                        <line
                          x1={hoverInfo.x}
                          y1={L.rulerY}
                          x2={hoverInfo.x}
                          y2={L.timelineY + L.timelineH}
                          stroke={palette.osdText}
                          strokeOpacity={0.45}
                          strokeWidth={1}
                        />
                        {(() => {
                          const text =
                            isReordering && dragging?.kind === 'reorder'
                              ? `Drop #${dragging.secIdx + 1} -> Pos #${dragging.dropIdx + 1}`
                              : `${formatTime(hoverInfo.time, true)}${
                                  hoverInfo.snapped ? ' [KF]' : ''
                                }${
                                  hoverInfo.secNum
                                    ? ` · ${multiClips ? `V${hoverInfo.srcIdx} ` : ''}#${hoverInfo.secNum}`
                                    : ''
                                }`;
                          const tipFs = L.tier === 'mini' ? 11 : 12;
                          const tw = Math.min(
                            L.trackW,
                            Math.max(122, Math.round(text.length * tipFs * 0.64 + 18))
                          );
                          const th = L.tier === 'mini' ? 20 : 23;
                          const tx = clamp(
                            hoverInfo.x - tw / 2,
                            L.trackX,
                            L.trackX + L.trackW - tw
                          );
                          const ty = Math.max(4, L.panelY - th - 5);
                          return (
                            <>
                              <rect
                                x={tx}
                                y={ty}
                                width={tw}
                                height={th}
                                rx={4}
                                fill={palette.osdPanelBg}
                                stroke={
                                  hoverInfo.snapped ? palette.osdKeyframe : palette.osdAccent
                                }
                                strokeWidth={1}
                              />
                              <text
                                x={tx + tw / 2}
                                y={ty + th / 2 + 4}
                                textAnchor="middle"
                                fill={
                                  hoverInfo.snapped ? palette.osdKeyframe : palette.osdText
                                }
                                fontSize={tipFs}
                                fontWeight={600}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {text}
                              </text>
                            </>
                          );
                        })()}
                      </g>
                    )}
                  </>
                );
              })()}

              {/* Proportional Flex Button Rows */}
              {buttonRows.map((row, rIdx) => (
                <g key={rIdx}>
                  {row.items.map((btn) => (
                    <OsdButton
                      key={btn.id}
                      x={btn.x}
                      y={row.y}
                      w={btn.w}
                      h={L.btnH}
                      label={btn.label}
                      fontSize={btnFs}
                      active={btn.active}
                      disabled={btn.disabled}
                      variant={btn.variant}
                      palette={palette}
                      onClick={btn.onClick}
                    />
                  ))}
                </g>
              ))}

              {/* In-OSD Responsive Help & Reference Modal */}
              {helpOpen && (
                <OsdHelpModal
                  canvasW={L.canvasW}
                  canvasH={L.canvasH}
                  config={config}
                  palette={palette}
                  keyframesCount={totalKeyframesCount}
                  sourcesCount={sources.length}
                  helpTab={helpTab}
                  onSelectTab={setHelpTab}
                  onCycleTheme={onCycleTheme}
                  onClose={() => setHelpOpen(false)}
                />
              )}
            </svg>
          )}

          {/* Inline Numeric Speed Input Overlay */}
          {editorActive && speedEditing && speedBtnRect && !helpOpen && (
            <input
              ref={speedInputRef}
              type="text"
              inputMode="decimal"
              aria-label="Section speed multiplier"
              value={speedDraft}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, '');
                const firstDot = raw.indexOf('.');
                const sanitized =
                  firstDot >= 0
                    ? raw.slice(0, firstDot + 1) + raw.slice(firstDot + 1).replace(/\./g, '')
                    : raw;
                setSpeedDraft(sanitized.slice(0, 6));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  commitSpeedInput();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelSpeedInput();
                }
              }}
              onBlur={commitSpeedInput}
              style={{
                left: `${(speedBtnRect.x / L.canvasW) * 100}%`,
                top: `${(speedBtnRect.y / L.canvasH) * 100}%`,
                width: `${(speedBtnRect.w / L.canvasW) * 100}%`,
                height: `${(speedBtnRect.h / L.canvasH) * 100}%`,
                backgroundColor: palette.osdPanelBg,
                color: palette.osdText,
                borderColor: palette.osdAccent,
              }}
              className="absolute z-20 rounded border-2 px-1.5 text-center font-mono text-xs font-semibold outline-none shadow-md"
            />
          )}
        </div>
      </div>

      {/* Below Viewport: Live Smart FFmpeg Pipeline & Tabular Section Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 flex flex-col rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--studio-border)] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--studio-text-strong)]">
                Generated FFmpeg Export Command
              </h2>
              <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                Auto-selected mode:{' '}
                <span className="font-medium text-[var(--studio-accent)]">{exportPlan.mode}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                Container:{' '}
                <span className="font-mono text-[var(--studio-text-strong)]">
                  .{exportPlan.sourceExt} → .{exportPlan.outputExt}
                </span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                Output duration:{' '}
                <span className="font-mono tabular-nums text-[var(--studio-text-strong)]">
                  {formatTime(exportPlan.estimatedDuration)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:bg-[var(--studio-surface-2)] whitespace-nowrap shrink-0"
            >
              {copiedCmd ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                  Copy Command
                </>
              )}
            </button>
          </div>

          <div className="flex-1 p-5 space-y-4">
            <pre className="overflow-x-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--studio-text)] whitespace-pre-wrap break-all">
              {exportPlan.commandString}
            </pre>

            {exportPlan.filterComplex && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-[var(--studio-muted)]">
                  Filtergraph stages (-filter_complex)
                </div>
                <div className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--studio-subtle)] space-y-1">
                  {exportPlan.filterComplex.split(';').map((stage, idx) => (
                    <div key={idx} className="break-all">
                      <span className="mr-2 select-none text-[var(--studio-muted)] opacity-60">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {stage}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--studio-border)] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--studio-text-strong)]">Timeline Sections</h2>
              <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                Drag blocks on the timeline or use arrows to arrange playback & export order
              </p>
            </div>
            <Film className="h-4 w-4 text-[var(--studio-muted)] shrink-0" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="px-4 py-2.5 font-medium">#</th>
                  {multiClips && <th className="px-2 py-2.5 font-medium">Clip</th>}
                  <th className="px-3 py-2.5 font-medium">Range</th>
                  <th className="px-2 py-2.5 text-right font-medium">Speed</th>
                  <th className="px-2 py-2.5 text-right font-medium">Adj</th>
                  <th className="px-3 py-2.5 text-right font-medium">State</th>
                  <th className="px-3 py-2.5 text-right font-medium">Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] font-mono tabular-nums">
                {sections.map((sec, idx) => {
                  const isActive = idx === safeActiveIdx;
                  const orig = Math.max(0, sec.endTime - sec.startTime);
                  const adj = orig / sec.speed;
                  const clipId = sec.srcIdx ?? 1;
                  return (
                    <tr
                      key={sec.id}
                      onClick={() => {
                        setActiveIdx(idx);
                        seekTo(sec.startTime, clipId);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[var(--studio-surface-2)] text-[var(--studio-text-strong)]'
                          : 'text-[var(--studio-subtle)] hover:bg-[var(--studio-surface-2)]/60'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-semibold">
                        <span className={isActive ? 'text-[var(--studio-accent)]' : ''}>
                          {idx + 1}
                        </span>
                      </td>
                      {multiClips && (
                        <td className="px-2 py-2.5 font-semibold text-[var(--studio-accent)]">
                          V{clipId}
                        </td>
                      )}
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatTime(sec.startTime)}–{formatTime(sec.endTime)}
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-semibold ${
                          sec.excluded
                            ? 'text-[var(--studio-muted)]'
                            : sec.speed > 1.005
                            ? palette.isLight
                              ? 'text-amber-700'
                              : 'text-amber-400'
                            : sec.speed < 0.995
                            ? palette.isLight
                              ? 'text-sky-700'
                              : 'text-sky-400'
                            : 'text-[var(--studio-text)]'
                        }`}
                      >
                        {formatSpeed(sec.speed)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {sec.excluded ? '—' : `${adj.toFixed(2)}s`}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-sans text-xs font-medium ${
                          sec.excluded
                            ? palette.isLight
                              ? 'text-rose-600'
                              : 'text-rose-400'
                            : palette.isLight
                            ? 'text-emerald-700'
                            : 'text-emerald-400'
                        }`}
                      >
                        {sec.excluded ? 'Dropped' : 'Kept'}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, idx - 1)}
                            title="Move earlier"
                            className="rounded border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] hover:border-[var(--studio-accent)] hover:text-[var(--studio-text)] disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sections.length - 1}
                            onClick={() => moveSection(idx, idx + 1)}
                            title="Move later"
                            className="rounded border border-[var(--studio-border)] p-1 text-[var(--studio-muted)] hover:border-[var(--studio-accent)] hover:text-[var(--studio-text)] disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

interface OsdButtonProps {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  fontSize: number;
  active?: boolean;
  disabled?: boolean;
  variant?: 'default' | 'primary' | 'danger' | 'success';
  palette: ThemePalette;
  onClick: () => void;
}

function OsdButton({
  x,
  y,
  w,
  h,
  label,
  fontSize,
  active = false,
  disabled = false,
  variant = 'default',
  palette,
  onClick,
}: OsdButtonProps) {
  const [hovered, setHovered] = useState(false);

  let fill = palette.osdBtnBg;
  let stroke = palette.osdPanelBorder;
  let textFill = palette.osdText;
  let textOpacity = 1;

  if (disabled) {
    fill = palette.osdTrackBg;
    stroke = palette.osdPanelBorder;
    textFill = palette.osdTextMuted;
    textOpacity = 0.52;
  } else if (active) {
    fill = palette.osdAccent;
    stroke = palette.osdAccent;
    textFill = palette.osdActiveText;
  } else if (variant === 'primary') {
    fill = hovered ? palette.osdAccentHover : palette.osdAccent;
    stroke = fill;
    textFill = palette.osdActiveText;
  } else if (variant === 'danger') {
    fill = hovered ? palette.osdDangerHover : palette.osdDanger;
    stroke = fill;
    textFill = '#FFFFFF';
  } else if (variant === 'success') {
    fill = hovered ? '#22C55E' : palette.osdSuccess;
    stroke = fill;
    textFill = '#FFFFFF';
  } else if (hovered) {
    fill = palette.osdBtnHover;
    stroke = palette.osdAccent;
  }

  return (
    <g
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'}
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={4}
        fill={fill}
        stroke={stroke}
        strokeWidth={1}
      />
      <text
        x={x + w / 2}
        y={y + h / 2 + fontSize * 0.35}
        textAnchor="middle"
        fill={textFill}
        fillOpacity={textOpacity}
        fontSize={fontSize}
        fontWeight={active || variant === 'primary' ? 700 : 500}
        fontFamily="Plus Jakarta Sans, sans-serif"
        className="pointer-events-none"
      >
        {label}
      </text>
    </g>
  );
}

function truncateRight(str: string, maxLen: number): string {
  const safeMax = Math.max(5, maxLen);
  if (str.length <= safeMax) return str;
  return str.slice(0, safeMax - 3) + '...';
}

interface OsdHelpModalProps {
  canvasW: number;
  canvasH: number;
  config: TrimmerConfig;
  palette: ThemePalette;
  keyframesCount: number;
  sourcesCount: number;
  helpTab: 1 | 2;
  onSelectTab: (tab: 1 | 2) => void;
  onCycleTheme: () => void;
  onClose: () => void;
}

function OsdHelpModal({
  canvasW,
  canvasH,
  config,
  palette,
  keyframesCount,
  sourcesCount,
  helpTab,
  onSelectTab,
  onCycleTheme,
  onClose,
}: OsdHelpModalProps) {
  const padOuter = canvasW < 480 ? 8 : canvasW < 720 ? 12 : 18;
  let mw = Math.min(860, Math.max(160, canvasW - padOuter * 2));
  let mh = Math.min(476, Math.max(120, canvasH - padOuter * 2));
  mw = Math.min(mw, Math.max(120, canvasW - 8));
  mh = Math.min(mh, Math.max(100, canvasH - 8));
  const mx = Math.floor((canvasW - mw) / 2);
  const my = Math.floor((canvasH - mh) / 2);

  const twoCol = mw >= 640 && mh >= 350;
  const innerPad = mw < 420 ? 10 : 16;
  const headerH = mh < 230 ? 26 : mh < 340 ? 30 : 38;
  const titleFs = mh < 230 ? 12 : mw < 460 ? 13 : 16;
  const closeW = mw < 420 ? 48 : 86;
  const closeH = Math.max(18, headerH - 10);
  const closeX = mx + mw - innerPad - closeW;
  const closeY = my + Math.floor((headerH - closeH) / 2);

  const tabH = mh < 230 ? 22 : 26;
  const tabY = my + headerH + 5;
  const tabFs = mh < 230 ? 10 : 12;
  const bodyY = twoCol ? my + headerH + 8 : tabY + tabH + 6;

  const footerH = mh >= 230 ? (mh < 320 ? 20 : 24) : 0;
  const bodyBottom = my + mh - footerH - 6;
  const bodyH = Math.max(56, bodyBottom - bodyY);
  const contentW = mw - innerPad * 2;

  const shortcuts: Array<[string, string]> = [
    [`${config.toggleKey} / Esc`, 'Toggle editor / close help'],
    [`${config.helpKey} / ? / F1`, 'Open or close this help page'],
    [config.themeKey, 'Cycle OSD color theme preset'],
    [config.joinKey, 'Add / combine another video clip'],
    [`${config.moveLeftKey} / ->`, 'Move active section earlier / later'],
    [config.splitKey, 'Split section at playhead'],
    [`${config.setStartKey}  /  ${config.setEndKey}`, 'Set section In / Out to playhead'],
    [config.deleteKey, 'Cut (drop) or restore section'],
    [config.speedKey, 'Type numeric speed (0-9, ., Enter)'],
    ['SPACE', 'Play / Pause across arranged clips'],
    ['LEFT / RIGHT', 'Step backward / forward 1 frame'],
    ['UP / DOWN', 'Select previous / next section'],
    ['k  /  l  /  m', 'KF Snap / Loop / Mute audio'],
    [`ENTER / ${config.previewExportKey}`, 'Smart Export / Preview in ffplay'],
  ];

  const binMode = config.autoResolvePortableBins ? 'Portable' : 'PATH';
  const outDesc = config.outputDir.trim()
    ? config.outputDir.trim()
    : `Source folder (*${config.outputSuffix})`;

  const guideEntries: Array<
    { heading: string } | { label: string; text: string }
  > = [
    { heading: 'MOUSE, ARRANGE & SCRUB' },
    { label: 'Drag section', text: 'Drag any block left/right to rearrange order' },
    { label: 'Click / Scrub', text: 'Click section, drag red cap/ruler, or wheel' },
    { label: 'Drag edge', text: 'Resize In/Out handle (links adjacent cuts)' },
    { heading: 'COMBINE VIDEOS & SMART EXPORT' },
    { label: 'Combine (+Vid)', text: 'Press j or drag 2nd video onto mpv playlist' },
    { label: 'Auto Match', text: 'Normalizes resolution, FPS & silent audio' },
    { label: 'Lossless Copy', text: 'Single 1.0x cut copies stream (+auto fallback)' },
    { heading: 'PORTABLE TOOLS & STATUS' },
    { label: 'ffmpeg', text: `${binMode} · encoder: ${config.videoEncoder}` },
    { label: 'Clips & KF', text: `${sourcesCount} video clip(s) · ${keyframesCount} KF` },
    { label: 'Output', text: outDesc },
  ];

  const renderShortcuts = (x: number, y: number, w: number, h: number, showHeading: boolean) => {
    let curY = y;
    let availH = h;
    const headH = showHeading ? Math.max(16, Math.min(22, Math.floor(h * 0.08))) : 0;
    if (showHeading) {
      curY += headH + 2;
      availH = Math.max(40, h - headH - 2);
    }
    const rowH = availH / shortcuts.length;
    const fs = clamp(Math.floor(rowH * 0.54), 9, 13);
    const keyFs = clamp(fs - 1, 9, 12);
    const badgeH = Math.max(12, Math.min(rowH - 3, keyFs + 7));
    const badgeW = clamp(Math.floor(w * 0.31), 66, 122);
    const badgeMaxChars = Math.max(7, Math.floor((badgeW - 8) / (keyFs * 0.6)));
    const descX = x + badgeW + 10;
    const descMaxChars = Math.max(12, Math.floor((w - badgeW - 14) / (fs * 0.58)));

    return (
      <g>
        {showHeading && (
          <text
            x={x}
            y={y + headH / 2 + 4}
            fill={palette.osdAccent}
            fontSize={clamp(Math.floor(headH * 0.62), 10, 12)}
            fontWeight={700}
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            KEYBOARD SHORTCUTS
          </text>
        )}
        {shortcuts.map(([k, desc], idx) => {
          const ry = curY + idx * rowH;
          const cy = ry + rowH / 2;
          const by = cy - badgeH / 2;
          return (
            <g key={k}>
              <rect
                x={x}
                y={by}
                width={badgeW}
                height={badgeH}
                rx={3}
                fill={palette.osdBtnBg}
                stroke={palette.osdPanelBorder}
                strokeWidth={1}
              />
              <text
                x={x + badgeW / 2}
                y={cy + keyFs * 0.35}
                textAnchor="middle"
                fill={palette.osdAccent}
                fontSize={keyFs}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
              >
                {truncateRight(k, badgeMaxChars)}
              </text>
              <text
                x={descX}
                y={cy + fs * 0.35}
                fill={palette.osdText}
                fontSize={fs}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {truncateRight(desc, descMaxChars)}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  const renderGuide = (x: number, y: number, w: number, h: number) => {
    const rowH = h / guideEntries.length;
    const fs = clamp(Math.floor(rowH * 0.54), 9, 13);
    const headFs = clamp(fs - 1, 9, 12);
    const lblW = clamp(Math.floor(w * 0.29), 68, 114);
    const lblMaxChars = Math.max(8, Math.floor((lblW - 6) / (fs * 0.58)));
    const valX = x + lblW + 8;
    const valMaxChars = Math.max(12, Math.floor((w - lblW - 12) / (fs * 0.56)));

    return (
      <g>
        {guideEntries.map((item, idx) => {
          const ry = y + idx * rowH;
          const cy = ry + rowH / 2;
          if ('heading' in item) {
            return (
              <g key={item.heading}>
                {idx > 0 && (
                  <line
                    x1={x}
                    y1={ry + 1}
                    x2={x + w}
                    y2={ry + 1}
                    stroke={palette.osdPanelBorder}
                    strokeOpacity={0.75}
                    strokeWidth={1}
                  />
                )}
                <text
                  x={x}
                  y={cy + headFs * 0.38}
                  fill={palette.osdAccent}
                  fontSize={headFs}
                  fontWeight={700}
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {item.heading}
                </text>
              </g>
            );
          }
          return (
            <g key={item.label}>
              <text
                x={x}
                y={cy + fs * 0.35}
                fill={palette.osdText}
                fontSize={fs}
                fontWeight={600}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {truncateRight(item.label, lblMaxChars)}
              </text>
              <text
                x={valX}
                y={cy + fs * 0.35}
                fill={palette.osdTextMuted}
                fontSize={fs}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {truncateRight(item.text, valMaxChars)}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  const tabRow = !twoCol
    ? layoutFlexRow(
        [
          { id: 'help_tab_1', label: '1. Shortcuts', weight: 1, active: helpTab === 1, onClick: () => onSelectTab(1) },
          { id: 'help_tab_2', label: '2. Guide & Tools', weight: 1, active: helpTab === 2, onClick: () => onSelectTab(2) },
        ],
        mx + innerPad,
        contentW,
        6
      )
    : [];

  const colGap = 20;
  const colW = Math.floor((contentW - colGap) / 2);
  const footerFs = mh < 320 ? 10 : 11;
  const footerMsg = twoCol
    ? 'Press Esc, h, ? or click outside to close  ·  Customize keys & encoder in script-opts/trimmer.conf'
    : 'Esc / h / click outside to close  ·  1 / 2 switch tab';

  const thW = mw < 480 ? 80 : 126;
  const thX = closeX - 6 - thW;

  return (
    <g>
      {/* Dimmed full-canvas backdrop (click outside to close) */}
      <rect
        x={0}
        y={0}
        width={canvasW}
        height={canvasH}
        fill="#040608"
        fillOpacity={0.75}
        onPointerDown={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="cursor-pointer"
      />

      {/* Centered Help Modal Card */}
      <g
        onPointerDown={(e) => {
          e.stopPropagation();
        }}
      >
        <rect
          x={mx}
          y={my}
          width={mw}
          height={mh}
          rx={8}
          fill={palette.osdPanelBg}
          fillOpacity={0.97}
          stroke={palette.osdAccent}
          strokeWidth={1.5}
        />

        {/* Header */}
        <text
          x={mx + innerPad}
          y={my + headerH / 2 + titleFs * 0.35}
          fill={palette.osdAccent}
          fontSize={titleFs}
          fontWeight={700}
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {mw < 440 ? 'Trimmer Help' : 'mpv Trimmer — Help & Reference'}
        </text>
        {mw >= 320 && (
          <OsdButton
            x={thX}
            y={closeY}
            w={thW}
            h={closeH}
            label={`Theme: ${mw < 480 ? palette.short : palette.label}`}
            fontSize={mh < 230 ? 10 : 11}
            palette={palette}
            onClick={onCycleTheme}
          />
        )}
        <OsdButton
          x={closeX}
          y={closeY}
          w={closeW}
          h={closeH}
          label={mw < 420 ? 'Close' : 'Close (Esc)'}
          fontSize={mh < 230 ? 10 : 11}
          palette={palette}
          onClick={onClose}
        />
        <line
          x1={mx + innerPad}
          y1={my + headerH}
          x2={mx + mw - innerPad}
          y2={my + headerH}
          stroke={palette.osdPanelBorder}
          strokeWidth={1}
        />

        {/* Compact/Mini Tab Bar */}
        {!twoCol &&
          tabRow.map((btn) => (
            <OsdButton
              key={btn.id}
              x={btn.x}
              y={tabY}
              w={btn.w}
              h={tabH}
              label={btn.label}
              fontSize={tabFs}
              active={btn.active}
              palette={palette}
              onClick={btn.onClick}
            />
          ))}

        {/* Body */}
        {twoCol ? (
          <g>
            {renderShortcuts(mx + innerPad, bodyY, colW, bodyH, true)}
            <line
              x1={mx + innerPad + colW + Math.floor(colGap / 2)}
              y1={bodyY}
              x2={mx + innerPad + colW + Math.floor(colGap / 2)}
              y2={bodyY + bodyH}
              stroke={palette.osdPanelBorder}
              strokeOpacity={0.75}
              strokeWidth={1}
            />
            {renderGuide(mx + innerPad + colW + colGap, bodyY, colW, bodyH)}
          </g>
        ) : helpTab === 1 ? (
          renderShortcuts(mx + innerPad, bodyY, contentW, bodyH, false)
        ) : (
          renderGuide(mx + innerPad, bodyY, contentW, bodyH)
        )}

        {/* Footer */}
        {footerH > 0 && (
          <g>
            <line
              x1={mx + innerPad}
              y1={my + mh - footerH}
              x2={mx + mw - innerPad}
              y2={my + mh - footerH}
              stroke={palette.osdPanelBorder}
              strokeOpacity={0.75}
              strokeWidth={1}
            />
            <text
              x={mx + mw / 2}
              y={my + mh - footerH / 2 + footerFs * 0.35}
              textAnchor="middle"
              fill={palette.osdTextMuted}
              fontSize={footerFs}
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {truncateRight(footerMsg, Math.max(18, Math.floor(contentW / (footerFs * 0.56))))}
            </text>
          </g>
        )}
      </g>
    </g>
  );
}
