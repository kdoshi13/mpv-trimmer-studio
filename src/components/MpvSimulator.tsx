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
  TrimmerConfig,
} from '../lib/trimmerEngine';

interface MpvSimulatorProps {
  config: TrimmerConfig;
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

export function MpvSimulator({ config }: MpvSimulatorProps) {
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
    orb.addColorStop(0, 'rgba(229, 154, 60, 0.24)');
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
  }, [timePos, videoUrl, liveMpvSpeed, editorActive, config.toggleKey, winPreset.w, winPreset.h]);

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
        setEditorActive((v) => !v);
        return;
      }

      if (!editorActive) return;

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
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setEditorActive(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editorActive,
    config.toggleKey,
    config.splitKey,
    config.setStartKey,
    config.setEndKey,
    config.previewExportKey,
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
      const { time: t } = findNearestKeyframe(
        rawT,
        keyframes,
        snapKeyframes,
        config.snapThresholdSec
      );

      if (drag.kind === 'scrub') {
        seekTo(t);
        return;
      }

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
    const osd = clientToOsd(e.clientX, e.clientY);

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

    if (
      osd.x >= L.trackX &&
      osd.x <= L.trackX + L.trackW &&
      osd.y >= L.rulerY - 4 &&
      osd.y <= L.rulerY + L.rulerH + 4
    ) {
      const drag: DragState = { kind: 'scrub' };
      setDragging(drag);
      applyDragAtOsdX(osd.x, drag);
      return;
    }

    if (
      osd.x >= L.trackX &&
      osd.x <= L.trackX + L.trackW &&
      osd.y >= L.timelineY &&
      osd.y <= L.timelineY + L.timelineH
    ) {
      const rawT = xToTime(osd.x);
      const hit = findSectionAt(rawT);
      if (hit) setActiveIdx(hit.idx);
      const snap = findNearestKeyframe(
        rawT,
        keyframes,
        snapKeyframes,
        config.snapThresholdSec
      );
      seekTo(snap.time);
    }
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
        { id: 'preview_out', label: full ? `ffplay (${config.previewExportKey})` : 'ffplay', weight: full ? 1.3 : 1.2, disabled: !lastExportPath, onClick: previewLastExport },
        { id: 'close', label: full ? `Close (${config.toggleKey})` : 'Close', weight: full ? 1.3 : 1.1, onClick: () => setEditorActive(false) },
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
      { id: 'audio_cycle', label: `A:#${selectedAudioObj.id}`, weight: 1.1, onClick: cycleAudioTrack },
      { id: 'mute', label: 'Mute', weight: 1.05, variant: muteAudio ? 'danger' : 'default', onClick: () => setMuteAudio((v) => !v) },
      { id: 'reset', label: 'Rst', weight: 0.85, onClick: () => resetSections(duration) },
      makeExportBtn(`Export (${exportModeShort})`, 2.4),
      { id: 'preview_out', label: 'ffplay', weight: 1.15, disabled: !lastExportPath, onClick: previewLastExport },
      { id: 'close', label: 'Close', weight: 1.05, onClick: () => setEditorActive(false) },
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
    seekTo,
    setActiveSpeed,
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
        <div className="flex flex-wrap items-center gap-3 text-sm text-[#94A3B8]">
          <span className="font-medium text-[#F1F5F9]">{filename}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-xs">
            OSD {winPreset.w}×{winPreset.h} ({L.tier} tier · virtual {L.canvasW}×{L.canvasH})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Interactive Window Size Tester */}
          <div className="flex items-center gap-1 rounded-md border border-[#232B38] bg-[#131822] p-0.5">
            {WINDOW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setWinPresetId(preset.id)}
                className={`rounded px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                  winPreset.id === preset.id
                    ? 'bg-[#E59A3C] font-semibold text-[#0B0E14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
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
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131822] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] hover:bg-[#1B2230] whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[#94A3B8]" />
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
              className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131822] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#F1F5F9] whitespace-nowrap shrink-0"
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
                ? 'bg-[#E59A3C] text-[#0B0E14] hover:bg-[#F0AD56]'
                : 'border border-[#232B38] bg-[#131822] text-[#E2E8F0] hover:bg-[#1B2230]'
            }`}
          >
            {editorActive ? `Hide OSD (${config.toggleKey})` : `Open OSD (${config.toggleKey})`}
          </button>
        </div>
      </div>

      {/* Simulated mpv Window Stage (renders at exact chosen window aspect ratio & size) */}
      <div className="flex justify-center rounded-lg border border-[#1E2633] bg-[#07090D] p-4">
        <div
          ref={stageRef}
          style={{
            width: winPreset.id === 'hd' ? '100%' : `${winPreset.w}px`,
            maxWidth: '100%',
            aspectRatio: `${winPreset.w} / ${winPreset.h}`,
          }}
          className="relative overflow-hidden rounded-md border border-[#232B38] bg-[#080A0F] select-none shadow-lg"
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
                  fill="#0E1318"
                  fillOpacity={0.94}
                  stroke={
                    exportBadge.status === 'success'
                      ? '#16A34A'
                      : exportBadge.status === 'error'
                      ? '#D64248'
                      : '#E59A3C'
                  }
                  strokeWidth={1.5}
                />
                <text
                  x={badgeX + 12}
                  y={badgeY + (badgeH < 56 ? 20 : 25)}
                  fill={
                    exportBadge.status === 'success'
                      ? '#4ADE80'
                      : exportBadge.status === 'error'
                      ? '#F87171'
                      : '#E59A3C'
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
                  fill="#94A3B8"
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
                    stroke="#94A3B8"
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
                fill="#0E1318"
                fillOpacity={0.93}
                stroke="#28313A"
                strokeWidth={1.2}
              />

              {/* Row 1: Section Info & Export Summary */}
              <text
                x={L.trackX}
                y={infoY}
                fill="#F1F5F9"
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
                fill="#94A3B8"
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
                fill="#151B22"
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
                        stroke="#64748B"
                        strokeWidth={1}
                      />
                      <text
                        x={tx}
                        y={L.rulerY + L.rulerH - 5}
                        textAnchor={anchor}
                        fill="#94A3B8"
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
                fill="#151B22"
                stroke="#28313A"
                strokeWidth={1}
              />

              {sections.map((sec, idx) => {
                const sx = timeToX(sec.startTime);
                const ex = timeToX(sec.endTime);
                const sw = Math.max(4, ex - sx);
                const isActive = idx === safeActiveIdx;

                let fill = '#3E5B7A';
                if (sec.excluded) fill = '#22252A';
                else if (sec.speed > 1.005) fill = '#D97724';
                else if (sec.speed < 0.995) fill = '#2A8D9E';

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
                      stroke={isActive ? '#FFFFFF' : '#0E1318'}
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
                          fill={isActive ? '#FFFFFF' : '#94A3B8'}
                          fillOpacity={isActive ? 0.95 : 0.45}
                          className="cursor-ew-resize"
                        />
                        <rect
                          x={ex - 5}
                          y={L.timelineY + gripPad}
                          width={3}
                          height={L.timelineH - gripPad * 2}
                          rx={1}
                          fill={isActive ? '#FFFFFF' : '#94A3B8'}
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
                          fill={sec.excluded ? '#94A3B8' : '#F8FAFC'}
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
                          fill={sec.excluded ? '#64748B' : '#E2E8F0'}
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
                        fill={sec.excluded ? '#94A3B8' : '#F8FAFC'}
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
                        stroke="#F0C64E"
                        strokeOpacity={0.75}
                        strokeWidth={1.2}
                      />
                      <line
                        x1={kx}
                        y1={L.timelineY + L.timelineH - 1 - tickH}
                        x2={kx}
                        y2={L.timelineY + L.timelineH - 1}
                        stroke="#F0C64E"
                        strokeOpacity={0.75}
                        strokeWidth={1.2}
                      />
                    </g>
                  );
                })}
              </g>

              {/* Playhead */}
              <g className="pointer-events-none">
                <line
                  x1={timeToX(timePos)}
                  y1={L.rulerY}
                  x2={timeToX(timePos)}
                  y2={L.timelineY + L.timelineH + 3}
                  stroke="#EF4444"
                  strokeWidth={2}
                />
                <polygon
                  points={`${timeToX(timePos) - 5},${L.rulerY - 2} ${
                    timeToX(timePos) + 5
                  },${L.rulerY - 2} ${timeToX(timePos)},${L.rulerY + 6}`}
                  fill="#EF4444"
                />
              </g>

              {/* Hover Timestamp Tooltip (floats cleanly above dock) */}
              {hoverInfo && (
                <g className="pointer-events-none">
                  <line
                    x1={hoverInfo.x}
                    y1={L.rulerY}
                    x2={hoverInfo.x}
                    y2={L.timelineY + L.timelineH}
                    stroke="#F8FAFC"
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
                          fill="#0B0E14"
                          stroke={hoverInfo.snapped ? '#F0C64E' : '#E59A3C'}
                          strokeWidth={1}
                        />
                        <text
                          x={tx + tw / 2}
                          y={ty + th / 2 + 4}
                          textAnchor="middle"
                          fill={hoverInfo.snapped ? '#F0C64E' : '#F8FAFC'}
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
                      onClick={btn.onClick}
                    />
                  ))}
                </g>
              ))}
            </svg>
          )}
        </div>
      </div>

      {/* Below Viewport: Live Smart FFmpeg Pipeline & Tabular Section Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 flex flex-col rounded-lg border border-[#232B38] bg-[#131822]">
          <div className="flex items-center justify-between gap-4 border-b border-[#232B38] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                Generated FFmpeg Export Command
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Auto-selected mode:{' '}
                <span className="font-medium text-[#E59A3C]">{exportPlan.mode}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                Output duration:{' '}
                <span className="font-mono tabular-nums text-[#F1F5F9]">
                  {formatTime(exportPlan.estimatedDuration)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] whitespace-nowrap shrink-0"
            >
              {copiedCmd ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                  Copy Command
                </>
              )}
            </button>
          </div>

          <div className="flex-1 p-5 space-y-4">
            <pre className="overflow-x-auto rounded-md border border-[#1E2633] bg-[#0B0E14] p-4 font-mono text-xs leading-relaxed text-[#E2E8F0] whitespace-pre-wrap break-all">
              {exportPlan.commandString}
            </pre>

            {exportPlan.filterComplex && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-[#94A3B8]">
                  Filtergraph stages (-filter_complex)
                </div>
                <div className="rounded-md border border-[#1E2633] bg-[#0B0E14] p-3 font-mono text-[11.5px] leading-relaxed text-[#CBD5E1] space-y-1">
                  {exportPlan.filterComplex.split(';').map((stage, idx) => (
                    <div key={idx} className="break-all">
                      <span className="mr-2 select-none text-[#475569]">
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

        <div className="lg:col-span-5 flex flex-col rounded-lg border border-[#232B38] bg-[#131822]">
          <div className="flex items-center justify-between gap-4 border-b border-[#232B38] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Timeline Sections</h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Click any row to select and inspect its speed and boundaries
              </p>
            </div>
            <Film className="h-4 w-4 text-[#64748B] shrink-0" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#232B38] text-[#94A3B8]">
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-3 py-2.5 font-medium">Range</th>
                  <th className="px-3 py-2.5 text-right font-medium">Orig</th>
                  <th className="px-3 py-2.5 text-right font-medium">Speed</th>
                  <th className="px-3 py-2.5 text-right font-medium">Adj</th>
                  <th className="px-4 py-2.5 text-right font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2633] font-mono tabular-nums">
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
                          ? 'bg-[#E59A3C]/10 text-[#F8FAFC]'
                          : 'text-[#CBD5E1] hover:bg-[#1A212E]'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-semibold">{idx + 1}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatTime(sec.startTime)}–{formatTime(sec.endTime)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#94A3B8]">
                        {orig.toFixed(2)}s
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-semibold ${
                          sec.excluded
                            ? 'text-[#64748B]'
                            : sec.speed > 1.005
                            ? 'text-[#F59E0B]'
                            : sec.speed < 0.995
                            ? 'text-[#38BDF8]'
                            : 'text-[#E2E8F0]'
                        }`}
                      >
                        {formatSpeed(sec.speed)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {sec.excluded ? '—' : `${adj.toFixed(2)}s`}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-sans text-xs font-medium ${
                          sec.excluded ? 'text-[#F87171]' : 'text-[#4ADE80]'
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
  onClick,
}: OsdButtonProps) {
  const [hovered, setHovered] = useState(false);

  let fill = '#1E2530';
  let stroke = '#334155';
  let textFill = '#F1F5F9';

  if (disabled) {
    fill = '#131820';
    stroke = '#1E2530';
    textFill = '#475569';
  } else if (active) {
    fill = '#E59A3C';
    stroke = '#E59A3C';
    textFill = '#0B0E14';
  } else if (variant === 'primary') {
    fill = hovered ? '#F0AD56' : '#E59A3C';
    stroke = fill;
    textFill = '#0B0E14';
  } else if (variant === 'danger') {
    fill = hovered ? '#E15258' : '#C93B41';
    stroke = fill;
    textFill = '#FFFFFF';
  } else if (variant === 'success') {
    fill = hovered ? '#22C55E' : '#16A34A';
    stroke = fill;
    textFill = '#07140C';
  } else if (hovered) {
    fill = '#2A3444';
    stroke = '#64748B';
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
