import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Film, RotateCcw, Upload } from 'lucide-react';
import {
  AudioTrack,
  buildExportPlan,
  clamp,
  findNearestKeyframe,
  formatSpeed,
  formatTime,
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

const LAYOUT = {
  osdW: 1280,
  osdH: 720,
  trackX: 60,
  trackW: 1160,
  rulerY: 516,
  rulerH: 18,
  timelineY: 536,
  timelineH: 50,
};

export function MpvSimulator({ config }: MpvSimulatorProps) {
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
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [liveMpvSpeed, setLiveMpvSpeed] = useState(1.0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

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
    (t: number) => LAYOUT.trackX + clamp(duration > 0 ? t / duration : 0, 0, 1) * LAYOUT.trackW,
    [duration]
  );

  const xToTime = useCallback(
    (x: number) => clamp((x - LAYOUT.trackX) / LAYOUT.trackW, 0, 1) * duration,
    [duration]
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

  // Playback loop (syncs procedural canvas OR real uploaded HTML5 video with per-section speed & cut skipping)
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
          let next = videoRef.current && videoUrl ? videoRef.current.currentTime : prev + dt * targetSpeed;

          // Loop active section if enabled
          if (editorActive && loopActive && activeSection) {
            if (next >= activeSection.endTime || next < activeSection.startTime - 0.05) {
              next = activeSection.startTime;
              if (videoRef.current && videoUrl) {
                videoRef.current.currentTime = next;
              }
              return next;
            }
          }

          // Skip excluded sections or gaps during preview
          if (editorActive && skipExcluded) {
            const cur = sections.find((s) => next >= s.startTime - 0.002 && next <= s.endTime + 0.002);
            if (!cur || cur.excluded) {
              const nextKept = sections.find((s) => !s.excluded && s.startTime > next + 0.01);
              if (nextKept) {
                next = nextKept.startTime;
                if (videoRef.current && videoUrl) {
                  videoRef.current.currentTime = next;
                }
                return next;
              }
              const firstKept = sections.find((s) => !s.excluded);
              if (firstKept) {
                next = firstKept.startTime;
                if (videoRef.current && videoUrl) {
                  videoRef.current.currentTime = next;
                }
                return next;
              }
            }
          }

          if (next >= duration) {
            next = 0;
            if (videoRef.current && videoUrl) {
              videoRef.current.currentTime = 0;
            }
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

  // Procedural video backdrop canvas (when no local file is loaded)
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

    // Subtle film framing grid
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 160; x < w; x += 160) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 120; y < h; y += 120) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Animated kinetic horizon & motion sweep so playback speed changes are immediately perceptible
    const angle = timePos * 1.4;
    const cx = w * 0.5 + Math.cos(angle * 0.65) * 190;
    const cy = h * 0.34 + Math.sin(angle * 0.9) * 56;

    const orb = ctx.createRadialGradient(cx, cy, 8, cx, cy, 220);
    orb.addColorStop(0, 'rgba(229, 154, 60, 0.24)');
    orb.addColorStop(0.5, accent + '44');
    orb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, w, h);

    // Moving film cadence markers
    const barCount = 24;
    const barW = 14;
    const startX = 180;
    const baseY = 356;
    for (let i = 0; i < barCount; i++) {
      const phase = timePos * 3.8 + i * 0.42;
      const amp = 18 + Math.abs(Math.sin(phase)) * 78;
      ctx.fillStyle = i % 4 === 0 ? 'rgba(229,154,60,0.45)' : 'rgba(148,163,184,0.22)';
      ctx.fillRect(startX + i * 38, baseY - amp, barW, amp);
    }

    // Smooth horizontal motion indicator bar (clear visual speed cue)
    const sweepX = ((timePos * 220) % (w - 160)) + 80;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
    ctx.fillRect(sweepX - 2, 118, 4, 248);

    // Scene slate & frame timecode burn-in
    const frameNum = Math.floor(timePos * 30);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
    ctx.font = '600 44px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(timePos, true), w / 2, 232);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText(
      `SCENE 0${sceneIdx + 1}  ·  FRAME ${String(frameNum).padStart(5, '0')}  ·  MPV SPEED ${formatSpeed(liveMpvSpeed)}`,
      w / 2,
      268
    );

    if (!editorActive) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.5)';
      ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `Editor closed — press "${config.toggleKey}" to open trimmer.lua OSD`,
        w / 2,
        660
      );
    }
  }, [timePos, videoUrl, liveMpvSpeed, editorActive, config.toggleKey]);

  // Core editing actions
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

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) window.clearInterval(exportTimerRef.current);
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts matching trimmer.lua forced bindings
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
    splitAtPlayhead,
    setActiveBoundary,
    toggleExcludeActive,
    seekTo,
    timePos,
    safeActiveIdx,
    sections,
    cycleAudioTrack,
  ]);

  // Pointer coordinate mapping into normalized 1280x720 OSD space
  const clientToOsd = useCallback((clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { x: -1, y: -1 };
    const rect = el.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * LAYOUT.osdW,
      y: ((clientY - rect.top) / rect.height) * LAYOUT.osdH,
    };
  }, []);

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
          if (drag.linkedIdx !== null && prevSec) {
            prevSec.endTime = val;
          }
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
          if (drag.linkedIdx !== null && nextSec) {
            nextSec.startTime = val;
          }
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

    // Check boundary handles on timeline
    if (osd.y >= LAYOUT.timelineY && osd.y <= LAYOUT.timelineY + LAYOUT.timelineH) {
      const order = [safeActiveIdx, ...sections.map((_, i) => i).filter((i) => i !== safeActiveIdx)];
      for (const i of order) {
        const s = sections[i];
        if (!s) continue;
        const sx = timeToX(s.startTime);
        const ex = timeToX(s.endTime);
        if (Math.abs(osd.x - sx) <= 10) {
          const prev = sections[i - 1];
          const linkedIdx = prev && Math.abs(prev.endTime - s.startTime) < 0.02 ? i - 1 : null;
          setActiveIdx(i);
          const drag: DragState = { kind: 'start', secIdx: i, linkedIdx };
          setDragging(drag);
          applyDragAtOsdX(osd.x, drag);
          return;
        }
        if (Math.abs(osd.x - ex) <= 10) {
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

    // Ruler scrub
    if (
      osd.x >= LAYOUT.trackX &&
      osd.x <= LAYOUT.trackX + LAYOUT.trackW &&
      osd.y >= LAYOUT.rulerY - 4 &&
      osd.y <= LAYOUT.rulerY + LAYOUT.rulerH + 4
    ) {
      const drag: DragState = { kind: 'scrub' };
      setDragging(drag);
      applyDragAtOsdX(osd.x, drag);
      return;
    }

    // Section body click -> select & seek
    if (
      osd.x >= LAYOUT.trackX &&
      osd.x <= LAYOUT.trackX + LAYOUT.trackW &&
      osd.y >= LAYOUT.timelineY &&
      osd.y <= LAYOUT.timelineY + LAYOUT.timelineH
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
      hoverOsd.x < LAYOUT.trackX ||
      hoverOsd.x > LAYOUT.trackX + LAYOUT.trackW ||
      hoverOsd.y < LAYOUT.rulerY ||
      hoverOsd.y > LAYOUT.timelineY + LAYOUT.timelineH + 4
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
  }, [hoverOsd, xToTime, keyframes, snapKeyframes, config.snapThresholdSec, findSectionAt]);

  const selectedAudioObj =
    DEMO_AUDIO_TRACKS.find((t) => t.id === selectedAid) ?? DEMO_AUDIO_TRACKS[0];

  return (
    <div className="space-y-6">
      {/* Compact Workspace Utility Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-sm text-[#94A3B8]">
          <span className="font-medium text-[#F1F5F9]">{filename}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-xs">1280×720 OSD Space</span>
          <span aria-hidden="true">·</span>
          <span className="text-xs">
            Press <kbd className="font-mono text-[#F1F5F9]">{config.toggleKey}</kbd> to toggle OSD,{' '}
            <kbd className="font-mono text-[#F1F5F9]">{config.splitKey}</kbd> to split,{' '}
            <kbd className="font-mono text-[#F1F5F9]">Space</kbd> to play/pause
          </span>
        </div>

        <div className="flex items-center gap-2">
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
            className="inline-flex items-center gap-2 rounded-md border border-[#232B38] bg-[#131822] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] hover:bg-[#1B2230] whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[#94A3B8]" />
            Load Local Video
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
              Use Demo Signal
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

      {/* Main Focal Anchor: 16:9 mpv Viewport with Normalized 1280x720 mp.assdraw OSD */}
      <div
        ref={stageRef}
        className="relative aspect-video w-full overflow-hidden rounded-lg border border-[#232B38] bg-[#080A0F] select-none"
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
            width={1280}
            height={720}
            className="h-full w-full block"
          />
        )}

        {/* Persistent Top-Right Export Status Badge (renders independently of editorActive) */}
        {exportBadge && (
          <svg
            viewBox="0 0 1280 720"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <g>
              <rect
                x={776}
                y={24}
                width={464}
                height={68}
                rx={7}
                fill="#0E1318"
                fillOpacity={0.93}
                stroke={
                  exportBadge.status === 'success'
                    ? '#16A34A'
                    : exportBadge.status === 'error'
                    ? '#D64248'
                    : '#E59A3C'
                }
                strokeWidth={1.6}
              />
              <text
                x={794}
                y={49}
                fill={
                  exportBadge.status === 'success'
                    ? '#4ADE80'
                    : exportBadge.status === 'error'
                    ? '#F87171'
                    : '#E59A3C'
                }
                fontSize={16}
                fontWeight={600}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {exportBadge.message}
              </text>
              <text
                x={794}
                y={74}
                fill="#94A3B8"
                fontSize={13}
                fontFamily="JetBrains Mono, monospace"
              >
                {exportBadge.outPath.length > 52
                  ? '...' + exportBadge.outPath.slice(-49)
                  : exportBadge.outPath}
              </text>
            </g>
          </svg>
        )}

        {/* Main 1280x720 mp.assdraw OSD Overlay */}
        {editorActive && (
          <svg
            viewBox="0 0 1280 720"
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
              x={40}
              y={472}
              width={1200}
              height={230}
              rx={8}
              fill="#0E1318"
              fillOpacity={0.92}
              stroke="#28313A"
              strokeWidth={1.3}
            />

            {/* Row 1: Active Section Inspector & Summary */}
            {activeSection && (
              <text
                x={60}
                y={498}
                fill="#F1F5F9"
                fontSize={14.5}
                fontWeight={600}
                fontFamily="JetBrains Mono, monospace"
              >
                {`Section ${safeActiveIdx + 1}/${sections.length} [${
                  activeSection.excluded ? 'DROPPED' : 'KEPT'
                }]   Start ${formatTime(activeSection.startTime)}   End ${formatTime(
                  activeSection.endTime
                )}   Orig ${formatTime(
                  activeSection.endTime - activeSection.startTime
                )}   Adj ${formatTime(
                  (activeSection.endTime - activeSection.startTime) / activeSection.speed
                )}   Speed ${formatSpeed(activeSection.speed)}`}
              </text>
            )}
            <text
              x={1220}
              y={498}
              textAnchor="end"
              fill="#94A3B8"
              fontSize={13.5}
              fontFamily="JetBrains Mono, monospace"
            >
              {`${keyframes.length} KF  ·  ${exportPlan.keptCount}/${sections.length} Kept  ·  Out ${formatTime(
                exportPlan.estimatedDuration
              )}  ·  ${exportPlan.mode}`}
            </text>

            {/* Row 2: Scrub Ruler */}
            <rect
              x={60}
              y={516}
              width={1160}
              height={18}
              rx={3}
              fill="#151B22"
              className="cursor-ew-resize"
            />
            {Array.from({ length: 9 }).map((_, i) => {
              const frac = i / 8;
              const tx = 60 + frac * 1160;
              const anchor = i === 0 ? 'start' : i === 8 ? 'end' : 'middle';
              return (
                <g key={i} className="pointer-events-none">
                  <line
                    x1={tx}
                    y1={529}
                    x2={tx}
                    y2={534}
                    stroke="#64748B"
                    strokeWidth={1}
                  />
                  <text
                    x={tx}
                    y={527}
                    textAnchor={anchor}
                    fill="#94A3B8"
                    fontSize={10.5}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatTime(frac * duration)}
                  </text>
                </g>
              );
            })}

            {/* Row 3: Multi-Section Timeline Track */}
            <rect
              x={60}
              y={536}
              width={1160}
              height={50}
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

              let fill = '#3E5B7A'; // 1.0x normal
              if (sec.excluded) fill = '#22252A';
              else if (sec.speed > 1.005) fill = '#D97724'; // > 1.0x fast
              else if (sec.speed < 0.995) fill = '#2A8D9E'; // < 1.0x slow

              const badge = sec.excluded ? 'CUT' : formatSpeed(sec.speed);
              return (
                <g key={sec.id}>
                  <rect
                    x={sx}
                    y={538}
                    width={sw}
                    height={46}
                    rx={3}
                    fill={fill}
                    fillOpacity={sec.excluded ? 0.72 : 0.9}
                    stroke={isActive ? '#FFFFFF' : '#0E1318'}
                    strokeWidth={isActive ? 2 : 1}
                    className="cursor-pointer"
                  />
                  {sec.excluded && (
                    <rect
                      x={sx}
                      y={538}
                      width={sw}
                      height={46}
                      rx={3}
                      fill="url(#excludedHatch)"
                      className="pointer-events-none"
                    />
                  )}
                  {/* Left & Right Draggable Handles */}
                  {sw >= 14 && (
                    <>
                      <rect
                        x={sx + 2}
                        y={548}
                        width={3}
                        height={26}
                        rx={1}
                        fill={isActive ? '#FFFFFF' : '#94A3B8'}
                        fillOpacity={isActive ? 0.95 : 0.45}
                        className="cursor-ew-resize"
                      />
                      <rect
                        x={ex - 5}
                        y={548}
                        width={3}
                        height={26}
                        rx={1}
                        fill={isActive ? '#FFFFFF' : '#94A3B8'}
                        fillOpacity={isActive ? 0.95 : 0.45}
                        className="cursor-ew-resize"
                      />
                    </>
                  )}
                  {/* Speed / Status Badge inside segment */}
                  {sw >= 76 ? (
                    <g className="pointer-events-none">
                      <text
                        x={sx + sw / 2}
                        y={558}
                        textAnchor="middle"
                        fill={sec.excluded ? '#94A3B8' : '#F8FAFC'}
                        fontSize={13.5}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {`#${idx + 1} ${badge}`}
                      </text>
                      <text
                        x={sx + sw / 2}
                        y={575}
                        textAnchor="middle"
                        fill={sec.excluded ? '#64748B' : '#E2E8F0'}
                        fontSize={11}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {formatTime((sec.endTime - sec.startTime) / sec.speed)}
                      </text>
                    </g>
                  ) : sw >= 34 ? (
                    <text
                      x={sx + sw / 2}
                      y={565}
                      textAnchor="middle"
                      fill={sec.excluded ? '#94A3B8' : '#F8FAFC'}
                      fontSize={12}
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

            {/* Keyframe Tick Marks */}
            <g className="pointer-events-none">
              {keyframes.map((kf, i) => {
                const kx = timeToX(kf);
                return (
                  <g key={i}>
                    <line
                      x1={kx}
                      y1={537}
                      x2={kx}
                      y2={546}
                      stroke="#F0C64E"
                      strokeOpacity={0.75}
                      strokeWidth={1.2}
                    />
                    <line
                      x1={kx}
                      y1={576}
                      x2={kx}
                      y2={585}
                      stroke="#F0C64E"
                      strokeOpacity={0.75}
                      strokeWidth={1.2}
                    />
                  </g>
                );
              })}
            </g>

            {/* Playhead Marker */}
            <g className="pointer-events-none">
              <line
                x1={timeToX(timePos)}
                y1={516}
                x2={timeToX(timePos)}
                y2={590}
                stroke="#EF4444"
                strokeWidth={2}
              />
              <polygon
                points={`${timeToX(timePos) - 6},514 ${timeToX(timePos) + 6},514 ${timeToX(
                  timePos
                )},523`}
                fill="#EF4444"
              />
            </g>

            {/* Hover Timestamp & Keyframe Tooltip */}
            {hoverInfo && (
              <g className="pointer-events-none">
                <line
                  x1={hoverInfo.x}
                  y1={516}
                  x2={hoverInfo.x}
                  y2={586}
                  stroke="#F8FAFC"
                  strokeOpacity={0.45}
                  strokeWidth={1}
                />
                {(() => {
                  const text = `${formatTime(hoverInfo.time, true)}${
                    hoverInfo.snapped ? ' [KF]' : ''
                  }${hoverInfo.secNum ? ` · #${hoverInfo.secNum}` : ''}`;
                  const tw = hoverInfo.snapped ? 174 : 138;
                  const tx = clamp(hoverInfo.x - tw / 2, 60, 1220 - tw);
                  const ty = 486;
                  return (
                    <>
                      <rect
                        x={tx}
                        y={ty}
                        width={tw}
                        height={24}
                        rx={4}
                        fill="#0B0E14"
                        stroke={hoverInfo.snapped ? '#F0C64E' : '#E59A3C'}
                        strokeWidth={1}
                      />
                      <text
                        x={tx + tw / 2}
                        y={ty + 16}
                        textAnchor="middle"
                        fill={hoverInfo.snapped ? '#F0C64E' : '#F8FAFC'}
                        fontSize={12.5}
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

            {/* Row 4: Transport, Precision Frame Step & Section Editing Bar */}
            <OsdButton
              x={60}
              y={600}
              w={84}
              h={38}
              label={paused ? 'Play' : 'Pause'}
              onClick={() => setPaused((p) => !p)}
            />
            <OsdButton
              x={150}
              y={600}
              w={44}
              h={38}
              label="-1f"
              onClick={() => {
                setPaused(true);
                seekTo(timePos - FRAME_STEP);
              }}
            />
            <OsdButton
              x={200}
              y={600}
              w={44}
              h={38}
              label="+1f"
              onClick={() => {
                setPaused(true);
                seekTo(timePos + FRAME_STEP);
              }}
            />
            <OsdButton
              x={256}
              y={600}
              w={62}
              h={38}
              label="< Sec"
              disabled={safeActiveIdx <= 0}
              onClick={() => {
                const idx = clamp(safeActiveIdx - 1, 0, sections.length - 1);
                setActiveIdx(idx);
                seekTo(sections[idx].startTime);
              }}
            />
            <OsdButton
              x={324}
              y={600}
              w={62}
              h={38}
              label="Sec >"
              disabled={safeActiveIdx >= sections.length - 1}
              onClick={() => {
                const idx = clamp(safeActiveIdx + 1, 0, sections.length - 1);
                setActiveIdx(idx);
                seekTo(sections[idx].startTime);
              }}
            />
            <OsdButton
              x={398}
              y={600}
              w={96}
              h={38}
              label={loopActive ? 'Loop: ON' : 'Loop: OFF'}
              active={loopActive}
              onClick={() => setLoopActive((v) => !v)}
            />

            <OsdButton
              x={510}
              y={600}
              w={92}
              h={38}
              label={`Split (${config.splitKey})`}
              onClick={splitAtPlayhead}
            />
            <OsdButton
              x={608}
              y={600}
              w={64}
              h={38}
              label={`In ${config.setStartKey}`}
              onClick={() => setActiveBoundary('start')}
            />
            <OsdButton
              x={678}
              y={600}
              w={70}
              h={38}
              label={`Out ${config.setEndKey}`}
              onClick={() => setActiveBoundary('end')}
            />
            <OsdButton
              x={754}
              y={600}
              w={98}
              h={38}
              label={activeSection?.excluded ? 'Restore' : 'Cut/Drop'}
              variant={activeSection?.excluded ? 'success' : 'danger'}
              onClick={toggleExcludeActive}
            />

            <OsdButton
              x={868}
              y={600}
              w={118}
              h={38}
              label={snapKeyframes ? 'Snap KF: ON' : 'Snap KF: OFF'}
              active={snapKeyframes}
              onClick={() => setSnapKeyframes((v) => !v)}
            />
            <OsdButton
              x={992}
              y={600}
              w={126}
              h={38}
              label={skipExcluded ? 'Skip Cuts: ON' : 'Skip Cuts: OFF'}
              active={skipExcluded}
              onClick={() => setSkipExcluded((v) => !v)}
            />
            <OsdButton
              x={1126}
              y={600}
              w={94}
              h={38}
              label="Reset All"
              onClick={() => resetSections(duration)}
            />

            {/* Row 5: Per-Section Speed, Audio Track Cycler, Mute & Smart Export */}
            <text
              x={60}
              y={672}
              fill="#94A3B8"
              fontSize={14}
              fontWeight={600}
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              Speed:
            </text>
            <OsdButton
              x={116}
              y={648}
              w={34}
              h={38}
              label="-"
              disabled={!activeSection || activeSection.speed <= 0.25}
              onClick={() => activeSection && setActiveSpeed(activeSection.speed - config.speedStep)}
            />
            <OsdButton
              x={156}
              y={648}
              w={34}
              h={38}
              label="+"
              disabled={!activeSection || activeSection.speed >= 8.0}
              onClick={() => activeSection && setActiveSpeed(activeSection.speed + config.speedStep)}
            />
            {speedPresets.map((preset, i) => (
              <OsdButton
                key={preset}
                x={200 + i * 58}
                y={648}
                w={52}
                h={38}
                label={formatSpeed(preset)}
                active={!!activeSection && Math.abs(activeSection.speed - preset) < 0.005}
                onClick={() => setActiveSpeed(preset)}
              />
            ))}

            <OsdButton
              x={540}
              y={648}
              w={176}
              h={38}
              label={`Audio: #${selectedAudioObj.id} (${selectedAudioObj.lang})`}
              onClick={cycleAudioTrack}
            />
            <OsdButton
              x={724}
              y={648}
              w={106}
              h={38}
              label={muteAudio ? 'Mute: ON' : 'Mute: OFF'}
              variant={muteAudio ? 'danger' : 'default'}
              onClick={() => setMuteAudio((v) => !v)}
            />

            {exportBadge?.status === 'running' ? (
              <OsdButton
                x={842}
                y={648}
                w={264}
                h={38}
                label="Cancel Export..."
                variant="danger"
                onClick={cancelExport}
              />
            ) : (
              <OsdButton
                x={842}
                y={648}
                w={264}
                h={38}
                label={
                  exportPlan.keptCount === 0
                    ? 'No Kept Sections'
                    : `Export · ${exportPlan.mode}`
                }
                variant="primary"
                disabled={exportPlan.keptCount === 0}
                onClick={runSimulatedExport}
              />
            )}

            <OsdButton
              x={1114}
              y={648}
              w={106}
              h={38}
              label={`Close (${config.toggleKey})`}
              onClick={() => setEditorActive(false)}
            />
          </svg>
        )}
      </div>

      {/* Below Viewport: Live Smart FFmpeg Pipeline & Tabular Section Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Generated FFmpeg Export Command */}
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

        {/* Sections Breakdown Table */}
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
        rx={5}
        fill={fill}
        stroke={stroke}
        strokeWidth={1}
      />
      <text
        x={x + w / 2}
        y={y + h / 2 + 5}
        textAnchor="middle"
        fill={textFill}
        fontSize={13.5}
        fontWeight={active || variant === 'primary' ? 700 : 500}
        fontFamily="Plus Jakarta Sans, sans-serif"
        className="pointer-events-none"
      >
        {label}
      </text>
    </g>
  );
}
