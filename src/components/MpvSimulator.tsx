import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Film, RotateCcw, Upload } from 'lucide-react';
import {
  AudioTrack,
  buildExportPlan,
  clamp,
  findNearestKeyframe,
  formatSpeed,
  formatTime,
  formatTimeShort,
  Section,
  THEME_PRESETS,
  ThemePalette,
  TrimmerConfig,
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
  | { kind: 'start'; secIdx: number; linkedIdx: number | null }
  | { kind: 'end'; secIdx: number; linkedIdx: number | null };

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
  const [filename, setFilename] = useState('studio_capture_4k.mkv');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(DEFAULT_DURATION);
  const [timePos, setTimePos] = useState(14.5);
  const [paused, setPaused] = useState(false);

  const [sections, setSections] = useState<Section[]>([
    { id: 1, startTime: 0, endTime: 12.5, speed: 1.0, excluded: false },
    { id: 2, startTime: 12.5, endTime: 25.0, speed: 2.0, excluded: false },
    { id: 3, startTime: 25.0, endTime: 37.5, speed: 1.0, excluded: true },
    { id: 4, startTime: 37.5, endTime: 60.0, speed: 0.5, excluded: false },
  ]);
  const nextIdRef = useRef(5);
  const [activeIdx, setActiveIdx] = useState(1);

  const [keyframes, setKeyframes] = useState<number[]>(() =>
    generateDemoKeyframes(DEFAULT_DURATION)
  );
  const [snapKeyframes, setSnapKeyframes] = useState(config.snapToKeyframes);
  const [skipExcluded, setSkipExcluded] = useState(config.skipExcludedInPreview);
  const [loopActive, setLoopActive] = useState(false);
  const [muteAudio, setMuteAudio] = useState(false);
  const [selectedAid, setSelectedAid] = useState<number>(1);

  const [hoverOsd, setHoverOsd] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<DragState>(null);
  const [exportBadge, setExportBadge] = useState<ExportBadgeState | null>(null);
  const [lastExportPath, setLastExportPath] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [liveMpvSpeed, setLiveMpvSpeed] = useState(1.0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<1 | 2>(1);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  const L = useMemo(
    () => computeResponsiveLayout(winPreset.w, winPreset.h, config.uiScale),
    [winPreset.w, winPreset.h, config.uiScale]
  );

  const speedPresets = useMemo(() => {
    const parsed = config.speedPresets
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= 0.25 && n <= 8.0);
    return parsed.length > 0 ? parsed.slice(0, 5) : [0.5, 1.0, 1.5, 2.0, 4.0];
  }, [config.speedPresets]);

  const safeActiveIdx = clamp(activeIdx, 0, Math.max(0, sections.length - 1));
  const activeSection = sections[safeActiveIdx] ?? null;

  const exportPlan = useMemo(
    () =>
      buildExportPlan({
        sections,
        inputFile: filename,
        muteAudio,
        audioTracks: DEMO_AUDIO_TRACKS,
        selectedAid,
        config,
      }),
    [sections, filename, muteAudio, selectedAid, config]
  );

  const timeToX = useCallback(
    (t: number) => L.trackX + clamp(duration > 0 ? t / duration : 0, 0, 1) * L.trackW,
    [L.trackX, L.trackW, duration]
  );

  const xToTime = useCallback(
    (x: number) => clamp((x - L.trackX) / L.trackW, 0, 1) * duration,
    [L.trackX, L.trackW, duration]
  );

  const findSectionAt = useCallback(
    (t: number) => {
      const idx = sections.findIndex((s) => t >= s.startTime - 0.002 && t <= s.endTime + 0.002);
      return idx >= 0 ? { idx, sec: sections[idx] } : null;
    },
    [sections]
  );

  const seekTo = useCallback(
    (t: number) => {
      const clamped = clamp(t, 0, duration);
      setTimePos(clamped);
      if (videoRef.current && videoUrl) {
        videoRef.current.currentTime = clamped;
      }
    },
    [duration, videoUrl]
  );

  // Playback loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      const hit = findSectionAt(timePos);
      const targetSpeed = editorActive && hit && !hit.sec.excluded ? hit.sec.speed : 1.0;
      setLiveMpvSpeed(targetSpeed);

      if (videoRef.current && videoUrl) {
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
        setTimePos((prev) => {
          let next =
            videoRef.current && videoUrl
              ? videoRef.current.currentTime
              : prev + dt * targetSpeed;

          if (editorActive && loopActive && activeSection) {
            if (next >= activeSection.endTime || next < activeSection.startTime - 0.05) {
              next = activeSection.startTime;
              if (videoRef.current && videoUrl) videoRef.current.currentTime = next;
              return next;
            }
          }

          if (editorActive && skipExcluded) {
            const cur = sections.find(
              (s) => next >= s.startTime - 0.002 && next <= s.endTime + 0.002
            );
            if (!cur || cur.excluded) {
              const nextKept = sections.find((s) => !s.excluded && s.startTime > next + 0.01);
              if (nextKept) {
                next = nextKept.startTime;
                if (videoRef.current && videoUrl) videoRef.current.currentTime = next;
                return next;
              }
              const firstKept = sections.find((s) => !s.excluded);
              if (firstKept) {
                next = firstKept.startTime;
                if (videoRef.current && videoUrl) videoRef.current.currentTime = next;
                return next;
              }
            }
          }

          if (next >= duration) {
            next = 0;
            if (videoRef.current && videoUrl) videoRef.current.currentTime = 0;
          }
          return next;
        });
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
    editorActive,
    loopActive,
    activeSection,
    skipExcluded,
    findSectionAt,
    timePos,
    videoUrl,
    muteAudio,
  ]);

  // Procedural backdrop canvas matched to active simulated window dimensions
  useEffect(() => {
    if (videoUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const sceneIdx = Math.floor(timePos / 12.5) % 5;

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
    const angle = timePos * 1.4;
    const cx = w * 0.5 + Math.cos(angle * 0.65) * (w * 0.16);
    const cy = h * 0.28 + Math.sin(angle * 0.9) * (h * 0.08);
    const orb = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.min(w, h) * 0.36);
    orb.addColorStop(0, palette.osdAccent + '3D');
    orb.addColorStop(0.5, accent + '44');
    orb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, w, h);

    // Smooth horizontal sweep line (speed reference)
    const sweepX = ((timePos * w * 0.18) % (w - 40)) + 20;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.45)';
    ctx.fillRect(sweepX - 1.5, h * 0.08, 3, h * 0.34);

    // Burn-in timecode scaled to window
    const tcSize = clamp(Math.round(Math.min(w, h) * 0.065), 18, 44);
    const subSize = clamp(Math.round(tcSize * 0.36), 10, 15);
    const centerY = h * 0.28;
    const frameNum = Math.floor(timePos * 30);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.font = `600 ${tcSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(timePos, true), w / 2, centerY);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = `500 ${subSize}px "JetBrains Mono", monospace`;
    ctx.fillText(
      `SCENE 0${sceneIdx + 1} · F${String(frameNum).padStart(4, '0')} · ${formatSpeed(liveMpvSpeed)}`,
      w / 2,
      centerY + subSize * 1.9
    );

    if (!editorActive) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
      ctx.font = `500 ${Math.max(11, subSize)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(`Press "${config.toggleKey}" to open trimmer.lua OSD`, w / 2, h - 22);
    }
  }, [timePos, videoUrl, liveMpvSpeed, editorActive, config.toggleKey, winPreset.w, winPreset.h, palette.osdAccent]);

  const resetSections = useCallback(
    (dur = duration) => {
      setSections([{ id: 1, startTime: 0, endTime: dur, speed: 1.0, excluded: false }]);
      nextIdRef.current = 2;
      setActiveIdx(0);
      setLoopActive(false);
    },
    [duration]
  );

  const splitAtPlayhead = useCallback(() => {
    const snap = findNearestKeyframe(
      timePos,
      keyframes,
      snapKeyframes,
      config.snapThresholdSec
    );
    const t = snap.time;
    const idx = sections.findIndex((s) => t >= s.startTime - 0.002 && t <= s.endTime + 0.002);
    if (idx < 0) return;
    const sec = sections[idx];
    if (t - sec.startTime < MIN_SEC_DUR || sec.endTime - t < MIN_SEC_DUR) return;

    const right: Section = {
      id: nextIdRef.current++,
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
  }, [timePos, keyframes, snapKeyframes, config.snapThresholdSec, sections]);

  const toggleExcludeActive = useCallback(() => {
    setSections((prev) =>
      prev.map((s, i) => (i === safeActiveIdx ? { ...s, excluded: !s.excluded } : s))
    );
  }, [safeActiveIdx]);

  const setActiveSpeed = useCallback(
    (spd: number) => {
      const clamped = clamp(Math.round(spd * 100) / 100, 0.25, 8.0);
      setSections((prev) =>
        prev.map((s, i) => (i === safeActiveIdx ? { ...s, speed: clamped } : s))
      );
    },
    [safeActiveIdx]
  );

  const setActiveBoundary = useCallback(
    (edge: 'start' | 'end') => {
      const snap = findNearestKeyframe(
        timePos,
        keyframes,
        snapKeyframes,
        config.snapThresholdSec
      );
      const t = snap.time;
      setSections((prev) => {
        const next = prev.map((s) => ({ ...s }));
        const sec = next[safeActiveIdx];
        if (!sec) return prev;
        if (edge === 'start') {
          const prevSec = next[safeActiveIdx - 1];
          const lo = prevSec ? prevSec.startTime + MIN_SEC_DUR : 0;
          const hi = sec.endTime - MIN_SEC_DUR;
          const val = clamp(t, lo, hi);
          if (prevSec && val < prevSec.endTime) prevSec.endTime = val;
          sec.startTime = val;
        } else {
          const nextSec = next[safeActiveIdx + 1];
          const lo = sec.startTime + MIN_SEC_DUR;
          const hi = nextSec ? nextSec.endTime - MIN_SEC_DUR : duration;
          const val = clamp(t, lo, hi);
          if (nextSec && val > nextSec.startTime) nextSec.startTime = val;
          sec.endTime = val;
        }
        return next;
      });
    },
    [timePos, keyframes, snapKeyframes, config.snapThresholdSec, safeActiveIdx, duration]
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

      if (e.key.toLowerCase() === config.toggleKey.toLowerCase()) {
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

      if (e.key.toLowerCase() === config.splitKey.toLowerCase()) {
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
        setActiveIdx(prevIdx);
        seekTo(sections[prevIdx].startTime);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = clamp(safeActiveIdx + 1, 0, sections.length - 1);
        setActiveIdx(nextIdx);
        seekTo(sections[nextIdx].startTime);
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
    config.splitKey,
    config.setStartKey,
    config.setEndKey,
    config.previewExportKey,
    onCycleTheme,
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

  const applyDragAtOsdX = useCallback(
    (osdX: number, drag: DragState) => {
      if (!drag) return;
      const rawT = xToTime(osdX);

      if (drag.kind === 'scrub') {
        seekTo(rawT);
        return;
      }

      const { time: t } = findNearestKeyframe(
        rawT,
        keyframes,
        snapKeyframes,
        config.snapThresholdSec
      );

      setSections((prev) => {
        const next = prev.map((s) => ({ ...s }));
        const sec = next[drag.secIdx];
        if (!sec) return prev;

        if (drag.kind === 'start') {
          const prevSec = next[drag.secIdx - 1];
          const lo =
            drag.linkedIdx !== null && prevSec
              ? prevSec.startTime + MIN_SEC_DUR
              : prevSec
              ? prevSec.endTime
              : 0;
          const hi = sec.endTime - MIN_SEC_DUR;
          const val = clamp(t, lo, hi);
          sec.startTime = val;
          if (drag.linkedIdx !== null && prevSec) prevSec.endTime = val;
          seekTo(val);
        } else {
          const nextSec = next[drag.secIdx + 1];
          const lo = sec.startTime + MIN_SEC_DUR;
          const hi =
            drag.linkedIdx !== null && nextSec
              ? nextSec.endTime - MIN_SEC_DUR
              : nextSec
              ? nextSec.startTime
              : duration;
          const val = clamp(t, lo, hi);
          sec.endTime = val;
          if (drag.linkedIdx !== null && nextSec) nextSec.startTime = val;
          seekTo(val);
        }
        return next;
      });
    },
    [xToTime, keyframes, snapKeyframes, config.snapThresholdSec, seekTo, duration]
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const osd = clientToOsd(e.clientX, e.clientY);
      setHoverOsd(osd);
      applyDragAtOsdX(osd.x, dragging);
    };
    const onUp = () => setDragging(null);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, clientToOsd, applyDragAtOsdX]);

  const handleTrackPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (helpOpen) return;
    const osd = clientToOsd(e.clientX, e.clientY);

    // 1. Playhead cap grab (highest priority above timeline so playhead is always grabbable)
    if (duration > 0) {
      const px = timeToX(timePos);
      if (Math.abs(osd.x - px) <= 12 && osd.y >= L.rulerY - 10 && osd.y <= L.timelineY + 2) {
        const drag: DragState = { kind: 'scrub' };
        setDragging(drag);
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
      setDragging(drag);
      applyDragAtOsdX(osd.x, drag);
      return;
    }

    // 3. Section boundary handles
    if (osd.y >= L.timelineY && osd.y <= L.timelineY + L.timelineH) {
      const order = [safeActiveIdx, ...sections.map((_, i) => i).filter((i) => i !== safeActiveIdx)];
      for (const i of order) {
        const s = sections[i];
        if (!s) continue;
        const sx = timeToX(s.startTime);
        const ex = timeToX(s.endTime);
        const sw = ex - sx;
        const hitW = Math.min(L.handleHitW, Math.max(3, sw * 0.35));
        const distS = Math.abs(osd.x - sx);
        const distE = Math.abs(osd.x - ex);
        if (distS <= hitW && distS <= distE) {
          const prev = sections[i - 1];
          const linkedIdx = prev && Math.abs(prev.endTime - s.startTime) < 0.02 ? i - 1 : null;
          setActiveIdx(i);
          const drag: DragState = { kind: 'start', secIdx: i, linkedIdx };
          setDragging(drag);
          applyDragAtOsdX(osd.x, drag);
          return;
        }
        if (distE <= hitW) {
          const nxt = sections[i + 1];
          const linkedIdx = nxt && Math.abs(nxt.startTime - s.endTime) < 0.02 ? i + 1 : null;
          setActiveIdx(i);
          const drag: DragState = { kind: 'end', secIdx: i, linkedIdx };
          setDragging(drag);
          applyDragAtOsdX(osd.x, drag);
          return;
        }
      }
    }

    // 4. Playhead shaft or section body -> select section & immediately allow drag-to-scrub
    if (
      osd.x >= L.trackX - 4 &&
      osd.x <= L.trackX + L.trackW + 4 &&
      osd.y >= L.timelineY &&
      osd.y <= L.timelineY + L.timelineH + 4
    ) {
      const rawT = xToTime(osd.x);
      const hit = findSectionAt(rawT);
      if (hit) setActiveIdx(hit.idx);
      const drag: DragState = { kind: 'scrub' };
      setDragging(drag);
      applyDragAtOsdX(osd.x, drag);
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
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    setFilename(file.name);
    setPaused(false);
  };

  const handleVideoMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const d = e.currentTarget.duration;
    if (Number.isFinite(d) && d > 0) {
      setDuration(d);
      setKeyframes(generateDemoKeyframes(d));
      resetSections(d);
      setTimePos(0);
    }
  };

  const handleCopyCmd = () => {
    navigator.clipboard.writeText(exportPlan.commandString);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const hoverInfo = useMemo(() => {
    if (!hoverOsd) return null;
    if (
      hoverOsd.x < L.trackX ||
      hoverOsd.x > L.trackX + L.trackW ||
      hoverOsd.y < L.rulerY ||
      hoverOsd.y > L.timelineY + L.timelineH + 4
    ) {
      return null;
    }
    const rawT = xToTime(hoverOsd.x);
    const snap = findNearestKeyframe(rawT, keyframes, snapKeyframes, config.snapThresholdSec);
    const hit = findSectionAt(snap.time);
    return {
      x: hoverOsd.x,
      time: snap.time,
      snapped: snap.snapped,
      secNum: hit ? hit.idx + 1 : null,
    };
  }, [hoverOsd, L.trackX, L.trackW, L.rulerY, L.timelineY, L.timelineH, xToTime, keyframes, snapKeyframes, config.snapThresholdSec, findSectionAt]);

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
        { id: 'play', label: paused ? 'Play' : 'Pause', weight: full ? 1.25 : 1.2, onClick: () => setPaused((p) => !p) },
        { id: 'step_back', label: '-1f', weight: 0.72, onClick: () => { setPaused(true); seekTo(timePos - FRAME_STEP); } },
        { id: 'step_fwd', label: '+1f', weight: 0.72, onClick: () => { setPaused(true); seekTo(timePos + FRAME_STEP); } },
        { id: 'prev_sec', label: full ? '< Sec' : '<', weight: full ? 0.95 : 0.7, disabled: safeActiveIdx <= 0, onClick: () => { const i = clamp(safeActiveIdx - 1, 0, sections.length - 1); setActiveIdx(i); seekTo(sections[i].startTime); } },
        { id: 'next_sec', label: full ? 'Sec >' : '>', weight: full ? 0.95 : 0.7, disabled: safeActiveIdx >= sections.length - 1, onClick: () => { const i = clamp(safeActiveIdx + 1, 0, sections.length - 1); setActiveIdx(i); seekTo(sections[i].startTime); } },
        { id: 'loop', label: full ? (loopActive ? 'Loop: ON' : 'Loop: OFF') : 'Loop', weight: full ? 1.4 : 1.1, active: loopActive, onClick: () => setLoopActive((v) => !v) },
        { id: 'split', label: full ? `Split (${config.splitKey})` : 'Split', weight: full ? 1.35 : 1.15, onClick: splitAtPlayhead },
        { id: 'set_in', label: full ? `In ${config.setStartKey}` : config.setStartKey, weight: full ? 0.95 : 0.65, onClick: () => setActiveBoundary('start') },
        { id: 'set_out', label: full ? `Out ${config.setEndKey}` : config.setEndKey, weight: full ? 1.0 : 0.65, onClick: () => setActiveBoundary('end') },
        { id: 'exclude', label: isExcluded ? (full ? 'Restore' : 'Keep') : (full ? 'Cut/Drop' : 'Cut'), weight: full ? 1.4 : 1.05, variant: isExcluded ? 'success' : 'danger', onClick: toggleExcludeActive },
        { id: 'snap', label: full ? (snapKeyframes ? 'Snap KF: ON' : 'Snap KF: OFF') : 'KF', weight: full ? 1.65 : 0.85, active: snapKeyframes, onClick: () => setSnapKeyframes((v) => !v) },
        { id: 'skip_cuts', label: full ? (skipExcluded ? 'Skip Cuts: ON' : 'Skip Cuts: OFF') : 'Skip', weight: full ? 1.75 : 1.05, active: skipExcluded, onClick: () => setSkipExcluded((v) => !v) },
        { id: 'reset', label: full ? 'Reset' : 'Rst', weight: full ? 1.1 : 0.85, onClick: () => resetSections(duration) },
      ];

      const row2: FlexButtonItem[] = [
        { id: 'spd_minus', label: '-', weight: 0.6, disabled: !activeSection || curSpd <= 0.25, onClick: () => activeSection && setActiveSpeed(curSpd - config.speedStep) },
        { id: 'spd_plus', label: '+', weight: 0.6, disabled: !activeSection || curSpd >= 8.0, onClick: () => activeSection && setActiveSpeed(curSpd + config.speedStep) },
        ...speedPresets.map((preset, i) => ({
          id: `spd_p_${i}`,
          label: formatSpeed(preset),
          weight: 0.9,
          active: !!activeSection && Math.abs(curSpd - preset) < 0.005,
          onClick: () => setActiveSpeed(preset),
        })),
        { id: 'audio_cycle', label: full ? `Audio: #${selectedAudioObj.id} (${selectedAudioObj.lang})` : `A:#${selectedAudioObj.id}`, weight: full ? 2.3 : 1.15, onClick: cycleAudioTrack },
        { id: 'mute', label: full ? (muteAudio ? 'Mute: ON' : 'Mute: OFF') : 'Mute', weight: full ? 1.45 : 1.1, variant: muteAudio ? 'danger' : 'default', onClick: () => setMuteAudio((v) => !v) },
        makeExportBtn(full ? `Export · ${exportModeShort}` : 'Export', full ? 2.45 : 1.85),
        { id: 'preview_out', label: full ? `ffplay (${config.previewExportKey})` : 'ffplay', weight: full ? 1.25 : 1.1, disabled: !lastExportPath, onClick: previewLastExport },
        { id: 'theme', label: full ? `Theme (${config.themeKey})` : 'Clr', weight: full ? 1.25 : 0.7, onClick: onCycleTheme },
        { id: 'help', label: full ? `Help (${config.helpKey})` : '?', weight: full ? 1.05 : 0.65, active: helpOpen, onClick: () => setHelpOpen((v) => !v) },
        { id: 'close', label: full ? `Close (${config.toggleKey})` : 'Close', weight: full ? 1.2 : 1.0, onClick: () => { setHelpOpen(false); setEditorActive(false); } },
      ];

      return [
        { y: L.ctrlY, items: layoutFlexRow(row1, L.trackX, L.trackW, L.btnGap) },
        { y: L.ctrlY + L.btnH + L.rowGap, items: layoutFlexRow(row2, L.trackX, L.trackW, L.btnGap) },
      ];
    }

    const rowA: FlexButtonItem[] = [
      { id: 'play', label: paused ? 'Play' : 'Pause', weight: 1.4, onClick: () => setPaused((p) => !p) },
      { id: 'step_back', label: '-1f', weight: 0.9, onClick: () => { setPaused(true); seekTo(timePos - FRAME_STEP); } },
      { id: 'step_fwd', label: '+1f', weight: 0.9, onClick: () => { setPaused(true); seekTo(timePos + FRAME_STEP); } },
      { id: 'prev_sec', label: '<', weight: 0.8, disabled: safeActiveIdx <= 0, onClick: () => { const i = clamp(safeActiveIdx - 1, 0, sections.length - 1); setActiveIdx(i); seekTo(sections[i].startTime); } },
      { id: 'next_sec', label: '>', weight: 0.8, disabled: safeActiveIdx >= sections.length - 1, onClick: () => { const i = clamp(safeActiveIdx + 1, 0, sections.length - 1); setActiveIdx(i); seekTo(sections[i].startTime); } },
      { id: 'split', label: 'Split', weight: 1.3, onClick: splitAtPlayhead },
      { id: 'set_in', label: config.setStartKey, weight: 0.75, onClick: () => setActiveBoundary('start') },
      { id: 'set_out', label: config.setEndKey, weight: 0.75, onClick: () => setActiveBoundary('end') },
    ];

    const rowB: FlexButtonItem[] = [
      { id: 'exclude', label: isExcluded ? 'Keep' : 'Cut', weight: 1.15, variant: isExcluded ? 'success' : 'danger', onClick: toggleExcludeActive },
      { id: 'loop', label: 'Loop', weight: 1.05, active: loopActive, onClick: () => setLoopActive((v) => !v) },
      { id: 'snap', label: 'KF', weight: 0.85, active: snapKeyframes, onClick: () => setSnapKeyframes((v) => !v) },
      { id: 'skip_cuts', label: 'Skip', weight: 1.0, active: skipExcluded, onClick: () => setSkipExcluded((v) => !v) },
      { id: 'spd_minus', label: '-', weight: 0.7, disabled: !activeSection || curSpd <= 0.25, onClick: () => activeSection && setActiveSpeed(curSpd - config.speedStep) },
      { id: 'spd_plus', label: '+', weight: 0.7, disabled: !activeSection || curSpd >= 8.0, onClick: () => activeSection && setActiveSpeed(curSpd + config.speedStep) },
      ...[0.5, 1.0, 2.0].map((preset, i) => ({
        id: `spd_m_${i}`,
        label: formatSpeed(preset),
        weight: 0.95,
        active: !!activeSection && Math.abs(curSpd - preset) < 0.005,
        onClick: () => setActiveSpeed(preset),
      })),
    ];

    const rowC: FlexButtonItem[] = [
      { id: 'audio_cycle', label: `A:#${selectedAudioObj.id}`, weight: 1.0, onClick: cycleAudioTrack },
      { id: 'mute', label: 'Mute', weight: 0.95, variant: muteAudio ? 'danger' : 'default', onClick: () => setMuteAudio((v) => !v) },
      { id: 'reset', label: 'Rst', weight: 0.75, onClick: () => resetSections(duration) },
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
    loopActive,
    config,
    splitAtPlayhead,
    setActiveBoundary,
    toggleExcludeActive,
    snapKeyframes,
    skipExcluded,
    resetSections,
    duration,
    speedPresets,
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
    setActiveSpeed,
    helpOpen,
  ]);

  const infoFs = L.tier === 'full' ? 14 : L.tier === 'compact' ? 12 : 11;
  const btnFs = L.tier === 'full' ? 13 : L.tier === 'compact' ? 12 : 11;
  const infoY = L.rowInfoY + Math.floor(L.infoH / 2) + 4;

  const infoLeftText = useMemo(() => {
    if (!activeSection) return 'No media loaded';
    const orig = Math.max(0, activeSection.endTime - activeSection.startTime);
    const adj = orig / activeSection.speed;
    if (L.tier === 'full') {
      return `Section ${safeActiveIdx + 1}/${sections.length} [${
        activeSection.excluded ? 'DROPPED' : 'KEPT'
      }]   Start ${formatTime(activeSection.startTime)}   End ${formatTime(
        activeSection.endTime
      )}   Orig ${formatTime(orig)}   Adj ${formatTime(adj)}   ${formatSpeed(activeSection.speed)}`;
    }
    if (L.tier === 'compact') {
      return `#${safeActiveIdx + 1}/${sections.length} [${
        activeSection.excluded ? 'CUT' : 'KEPT'
      }] ${formatTime(activeSection.startTime)}-${formatTime(
        activeSection.endTime
      )} · ${formatSpeed(activeSection.speed)} (${formatTimeShort(adj)})`;
    }
    return L.trackW < 380
      ? `#${safeActiveIdx + 1}/${sections.length} ${
          activeSection.excluded ? 'CUT' : 'KEPT'
        } ${formatTimeShort(activeSection.startTime)}-${formatTimeShort(
          activeSection.endTime
        )} ${formatSpeed(activeSection.speed)}`
      : `#${safeActiveIdx + 1}/${sections.length} [${
          activeSection.excluded ? 'CUT' : 'KEPT'
        }] ${formatTimeShort(activeSection.startTime)}-${formatTimeShort(
          activeSection.endTime
        )} · ${formatSpeed(activeSection.speed)}`;
  }, [activeSection, L.tier, L.trackW, safeActiveIdx, sections.length]);

  const infoRightText = useMemo(() => {
    if (L.tier === 'full') {
      return `${keyframes.length} KF  ·  ${exportPlan.keptCount}/${sections.length} Kept  ·  Out ${formatTime(
        exportPlan.estimatedDuration
      )}  ·  ${exportPlan.mode}`;
    }
    if (L.tier === 'compact') {
      return `${exportPlan.keptCount}/${sections.length} Kept · Out ${formatTime(
        exportPlan.estimatedDuration
      )} · ${exportModeShort}`;
    }
    return L.trackW < 380
      ? `Out ${formatTimeShort(exportPlan.estimatedDuration)}`
      : `Out ${formatTimeShort(exportPlan.estimatedDuration)} · ${exportModeShort}`;
  }, [L.tier, L.trackW, keyframes.length, exportPlan, sections.length, exportModeShort]);

  // Responsive badge geometry
  const badgeMargin = L.canvasW < 560 ? 8 : 16;
  const badgeW = Math.min(460, Math.max(220, L.canvasW - badgeMargin * 2));
  const badgeH = L.canvasH < 320 ? 50 : 62;
  const badgeX = L.canvasW - badgeW - badgeMargin;
  const badgeY = badgeMargin;

  return (
    <div className="space-y-6">
      {/* Workspace Utility Strip + Simulated mpv Window Size Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--studio-muted)]">
          <span className="font-medium text-[var(--studio-text-strong)]">{filename}</span>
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
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:bg-[var(--studio-surface-2)] whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
            Load Video
          </button>
          {videoUrl && (
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(videoUrl);
                setVideoUrl(null);
                setFilename('studio_capture_4k.mkv');
                setDuration(DEFAULT_DURATION);
                setKeyframes(generateDemoKeyframes(DEFAULT_DURATION));
                resetSections(DEFAULT_DURATION);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-muted)] transition-colors hover:text-[var(--studio-text)] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Demo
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
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              onLoadedMetadata={handleVideoMetadata}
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
                      ? formatTimeShort(frac * duration)
                      : formatTime(frac * duration);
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

              {/* Row 3: Multi-Section Timeline Track */}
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

              {sections.map((sec, idx) => {
                const sx = timeToX(sec.startTime);
                const ex = timeToX(sec.endTime);
                const sw = Math.max(4, ex - sx);
                const isActive = idx === safeActiveIdx;

                let fill = palette.osdSegNormal;
                if (sec.excluded) fill = palette.osdSegExcluded;
                else if (sec.speed > 1.005) fill = palette.osdSegFast;
                else if (sec.speed < 0.995) fill = palette.osdSegSlow;

                const badge = sec.excluded ? 'CUT' : formatSpeed(sec.speed);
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
                      fillOpacity={sec.excluded ? 0.72 : 0.9}
                      stroke={isActive ? palette.osdActiveBorder : palette.osdPanelBg}
                      strokeWidth={isActive ? 2 : 1}
                      className="cursor-pointer"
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
                          {`#${idx + 1} ${badge}`}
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
                        {badge}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {/* Keyframe Ticks */}
              <g className="pointer-events-none">
                {keyframes.map((kf, i) => {
                  const kx = timeToX(kf);
                  const tickH = Math.min(9, Math.floor(L.timelineH * 0.22));
                  return (
                    <g key={i}>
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
                })}
              </g>

              {/* Playhead */}
              {(() => {
                const px = timeToX(timePos);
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
                    const text = `${formatTime(hoverInfo.time, true)}${
                      hoverInfo.snapped ? ' [KF]' : ''
                    }${hoverInfo.secNum ? ` · #${hoverInfo.secNum}` : ''}`;
                    const tipFs = L.tier === 'mini' ? 11 : 12;
                    const tw = Math.min(L.trackW, Math.max(116, Math.round(text.length * tipFs * 0.64 + 18)));
                    const th = L.tier === 'mini' ? 20 : 23;
                    const tx = clamp(hoverInfo.x - tw / 2, L.trackX, L.trackX + L.trackW - tw);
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
                          stroke={hoverInfo.snapped ? palette.osdKeyframe : palette.osdAccent}
                          strokeWidth={1}
                        />
                        <text
                          x={tx + tw / 2}
                          y={ty + th / 2 + 4}
                          textAnchor="middle"
                          fill={hoverInfo.snapped ? palette.osdKeyframe : palette.osdText}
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
                  keyframesCount={keyframes.length}
                  helpTab={helpTab}
                  onSelectTab={setHelpTab}
                  onCycleTheme={onCycleTheme}
                  onClose={() => setHelpOpen(false)}
                />
              )}
            </svg>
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
                Click any row to select and inspect its speed and boundaries
              </p>
            </div>
            <Film className="h-4 w-4 text-[var(--studio-muted)] shrink-0" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-3 py-2.5 font-medium">Range</th>
                  <th className="px-3 py-2.5 text-right font-medium">Orig</th>
                  <th className="px-3 py-2.5 text-right font-medium">Speed</th>
                  <th className="px-3 py-2.5 text-right font-medium">Adj</th>
                  <th className="px-4 py-2.5 text-right font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] font-mono tabular-nums">
                {sections.map((sec, idx) => {
                  const isActive = idx === safeActiveIdx;
                  const orig = Math.max(0, sec.endTime - sec.startTime);
                  const adj = orig / sec.speed;
                  return (
                    <tr
                      key={sec.id}
                      onClick={() => {
                        setActiveIdx(idx);
                        seekTo(sec.startTime);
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
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatTime(sec.startTime)}–{formatTime(sec.endTime)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--studio-muted)]">
                        {orig.toFixed(2)}s
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-semibold ${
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
                      <td className="px-3 py-2.5 text-right">
                        {sec.excluded ? '—' : `${adj.toFixed(2)}s`}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-sans text-xs font-medium ${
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
    [config.splitKey, 'Split section at playhead'],
    [`${config.setStartKey}  /  ${config.setEndKey}`, 'Set section In / Out to playhead'],
    [config.deleteKey, 'Cut (drop) or restore section'],
    ['SPACE', 'Play / Pause playback'],
    ['LEFT / RIGHT', 'Step backward / forward 1 frame'],
    ['UP / DOWN', 'Select previous / next section'],
    ['k  /  l', 'Keyframe Snap / Loop section'],
    ['m  /  a', 'Mute audio / Cycle audio track'],
    [`ENTER / ${config.previewExportKey}`, 'Smart Export / Preview in ffplay'],
  ];

  const binMode = config.autoResolvePortableBins ? 'Portable' : 'PATH';
  const outDesc = config.outputDir.trim()
    ? config.outputDir.trim()
    : `Source folder (*${config.outputSuffix})`;

  const guideEntries: Array<
    { heading: string } | { label: string; text: string }
  > = [
    { heading: 'MOUSE & TIMELINE' },
    { label: 'Click section', text: 'Select & drag anywhere to scrub video' },
    { label: 'Drag edge', text: 'Resize boundary (links adjacent cuts)' },
    { label: 'Playhead/Wheel', text: 'Drag red cap or scroll wheel (Shift=1f)' },
    { heading: 'SMART EXPORT & PREVIEW' },
    { label: 'Lossless Copy', text: 'Single 1.0x cut exports via -c copy' },
    { label: 'Filtergraph', text: 'Speed != 1.0x or cuts use trim + atempo' },
    { label: 'Live Preview', text: 'Syncs mpv speed & skips dropped cuts' },
    { heading: 'PORTABLE TOOLS & STATUS' },
    { label: 'ffmpeg', text: `${binMode} · encoder: ${config.videoEncoder}` },
    { label: 'ffprobe/play', text: `${binMode} / ${binMode} · ${keyframesCount} keyframes loaded` },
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
