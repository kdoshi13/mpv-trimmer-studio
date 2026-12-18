import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Plus, RotateCcw, Upload, X } from 'lucide-react';
import {
  AudioTrack,
  buildExportPlan,
  clamp,
  findNearestKeyframe,
  formatSpeed,
  formatTime,
  formatTimeShort,
  generateConfFile,
  getTimelineSlots,
  Section,
  TARGET_SIZE_PRESETS,
  THEME_ORDER,
  THEME_PRESETS,
  ThemeId,
  ThemePalette,
  TrimmerConfig,
  VideoSource,
} from '../lib/trimmerEngine';

interface MpvSimulatorProps {
  config: TrimmerConfig;
  onSelectTheme: (theme: ThemeId) => void;
  onCycleTheme: () => void;
  onUpdateConfig: React.Dispatch<React.SetStateAction<TrimmerConfig>>;
}

const DEFAULT_DURATION = 60.0;
const FRAME_STEP = 1 / 30;
const MIN_SEC_DUR = 0.001;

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
      kind: 'movePanel';
      startX: number;
      startY: number;
      origOx: number;
      origOy: number;
    }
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

interface UndoSnapshot {
  sections: Section[];
  activeIdx: number;
  nextId: number;
}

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
  span?: number;
  fillRow?: boolean;
  active?: boolean;
  disabled?: boolean;
  variant?: 'default' | 'primary' | 'danger' | 'dangerSoft' | 'success';
  onClick: () => void;
}

const OSD_MONO_FONT = "'DejaVu Sans Mono', 'Consolas', 'Menlo', monospace";

function truncateEllipsisPx(str: string, maxPx: number, fontSize: number): string {
  const charW = Math.max(4, fontSize * 0.58);
  const maxChars = Math.max(2, Math.floor(maxPx / charW));
  const chars = Array.from(str);
  if (chars.length <= maxChars) return str;
  const keep = Math.max(1, maxChars - 1);
  return chars.slice(0, keep).join('') + '…';
}

function formatZoomTick(sec: number, visDur: number): string {
  const s = Math.max(0, sec || 0);
  if (visDur < 6) {
    return formatTime(s, true);
  }
  if (visDur < 30) {
    return formatTime(s, false);
  }
  return formatTimeShort(s);
}

function matchesKeyBinding(e: KeyboardEvent, bindingStr: string): boolean {
  const b = (bindingStr || '').trim().toLowerCase();
  if (!b) return false;
  const parts = b.split('+').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return false;
  let mainK = parts[parts.length - 1];
  if (mainK === 'del') mainK = 'delete';
  if (mainK === 'space') mainK = ' ';
  const needCtrl = parts.includes('ctrl');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  return (
    e.key.toLowerCase() === mainK &&
    e.ctrlKey === needCtrl &&
    e.altKey === needAlt &&
    (needShift ? e.shiftKey : !e.shiftKey)
  );
}

function sectionsSignature(secs: Section[]): string {
  return secs
    .map(
      (s) =>
        `${s.id}:${s.srcIdx ?? 1}:${s.startTime.toFixed(4)}-${s.endTime.toFixed(4)}:${s.speed.toFixed(3)}:${s.excluded ? 1 : 0}`
    )
    .join('|');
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
  dockH: number;
  trackX: number;
  trackW: number;
  rowInfoY: number;
  infoH: number;
  rightColW: number;
  rulerY: number;
  rulerH: number;
  ticks: number;
  timelineY: number;
  timelineH: number;
  actionsY: number;
  hActions: number;
  ctrlY: number;
  btnH: number;
  btnW: number;
  rowGap: number;
  btnGap: number;
  btnRows: number;
  cols: number;
  fontSz: number;
  hasStatus: boolean;
  statusY: number;
  handleHitW: number;
}

const SIM_TIER_SPECS = {
  full: {
    hHeader: 40,
    hRuler: 22,
    hTl: 56,
    btnH: 26,
    btnRows: 2,
    gap: 4,
    gapTlActions: 6,
    cols: 13,
    fontSz: 17,
    padTop: 2,
    padBottom: 10,
    marginX: 30,
    marginY: 16,
    ticks: 12,
  },
  compact: {
    hHeader: 34,
    hRuler: 18,
    hTl: 44,
    btnH: 22,
    btnRows: 2,
    gap: 4,
    gapTlActions: 4,
    cols: 13,
    fontSz: 15,
    padTop: 2,
    padBottom: 7,
    marginX: 16,
    marginY: 12,
    ticks: 8,
  },
  mini: {
    hHeader: 28,
    hRuler: 14,
    hTl: 36,
    btnH: 18,
    btnRows: 2,
    gap: 3,
    gapTlActions: 2,
    cols: 13,
    fontSz: 13,
    padTop: 2,
    padBottom: 6,
    marginX: 8,
    marginY: 8,
    ticks: 6,
  },
} as const;

function computeResponsiveLayout(
  ow: number,
  oh: number,
  userScaleRaw: number,
  hasStatus = false,
  osdPosition: 'bottom' | 'top' = 'bottom',
  osdOffset: { x: number; y: number } = { x: 0, y: 0 }
): ResponsiveLayout {
  const userScale = clamp(userScaleRaw || 1.0, 0.5, 2.5);
  const refScale = Math.min(ow / 1280, oh / 720);
  let scale = Math.max(1.0, refScale) * userScale;
  const fitLimit = Math.min(ow / 320, oh / 180);
  scale = Math.min(scale, Math.max(0.35, fitLimit));

  const cw = Math.max(240, Math.round(ow / scale));
  const ch = Math.max(160, Math.round(oh / scale));

  let tier: 'full' | 'compact' | 'mini' =
    cw < 760 ? 'mini' : cw < 1120 ? 'compact' : 'full';

  const calcH = (t: 'full' | 'compact' | 'mini') => {
    const s = SIM_TIER_SPECS[t];
    const hActions = s.btnRows * s.btnH + (s.btnRows + 1) * s.gap;
    return {
      s,
      hActions,
      panelH: s.hHeader + s.hRuler + s.hTl + s.gapTlActions + hActions + s.padTop + s.padBottom,
    };
  };

  let cur = calcH(tier);
  if (tier === 'full' && ch - cur.panelH - 24 < 0) {
    tier = 'compact';
    cur = calcH(tier);
  }
  if (tier === 'compact' && ch - cur.panelH - 24 < 0) {
    tier = 'mini';
    cur = calcH(tier);
  }

  const { s, hActions, panelH } = cur;
  let panelW = Math.min(cw - s.marginX * 2, 1220);
  if (panelW < 240) panelW = Math.max(200, cw - 8);

  const statusRowH = hasStatus ? s.btnH + s.gap : 0;
  const dockH = panelH + statusRowH;
  const baseX = Math.floor((cw - panelW) / 2);
  const baseY =
    osdPosition === 'top'
      ? s.marginY
      : Math.max(s.marginY, ch - dockH - s.marginY);
  const panelX = clamp(Math.round(baseX + osdOffset.x), 4, Math.max(4, cw - panelW - 4));
  const panelY = clamp(Math.round(baseY + osdOffset.y), 4, Math.max(4, ch - dockH - 4));

  const gap = s.gap;
  const cols = s.cols;
  const trackX = panelX + gap;
  const trackW = Math.max(120, panelW - gap * 2);
  const btnW = Math.max(14, Math.floor((panelW - (cols + 1) * gap) / cols));

  const rowInfoY = panelY + s.padTop;
  const rulerY = rowInfoY + s.hHeader;
  const timelineY = rulerY + s.hRuler;
  const actionsY = timelineY + s.hTl + s.gapTlActions;
  const ctrlY = actionsY + gap;
  const statusY = actionsY + hActions;
  const rightColW = tier === 'full' ? 368 : Math.min(320, Math.floor(trackW * 0.44));

  return {
    canvasW: cw,
    canvasH: ch,
    tier,
    tightH: tier === 'mini',
    panelX,
    panelY,
    panelW,
    panelH,
    dockH,
    trackX,
    trackW,
    rowInfoY,
    infoH: s.hHeader,
    rightColW,
    rulerY,
    rulerH: s.hRuler,
    ticks: tier === 'mini' && cw < 420 ? 4 : s.ticks,
    timelineY,
    timelineH: s.hTl,
    actionsY,
    hActions,
    ctrlY,
    btnH: s.btnH,
    btnW,
    rowGap: gap,
    btnGap: gap,
    btnRows: s.btnRows,
    cols,
    fontSz: s.fontSz,
    hasStatus,
    statusY,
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

export function MpvSimulator({
  config,
  onSelectTheme,
  onCycleTheme,
  onUpdateConfig,
}: MpvSimulatorProps) {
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
  const [avoidOverlap, setAvoidOverlap] = useState(config.avoidVideoOverlap);
  const [loopActive, setLoopActive] = useState(false);
  const [muteAudio, setMuteAudio] = useState(false);
  const [selectedAid, setSelectedAid] = useState<number>(1);
  const [osdOffset, setOsdOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [tlZoom, setTlZoom] = useState<number>(1.0);
  const [tlViewStart, setTlViewStart] = useState<number>(0);

  const undoStackRef = useRef<UndoSnapshot[]>([]);
  const redoStackRef = useRef<UndoSnapshot[]>([]);
  const preDragSnapRef = useRef<UndoSnapshot | null>(null);
  const preDragSigRef = useRef<string | null>(null);

  useEffect(() => {
    setAvoidOverlap(config.avoidVideoOverlap);
  }, [config.avoidVideoOverlap]);

  useEffect(() => {
    setOsdOffset({ x: 0, y: 0 });
  }, [config.osdPosition]);

  const [hoverOsd, setHoverOsd] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<DragState>(null);
  const dragRef = useRef<DragState>(null);
  const sectionsRef = useRef<Section[]>(sections);
  sectionsRef.current = sections;
  const activeIdxRef = useRef<number>(activeIdx);
  activeIdxRef.current = activeIdx;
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
    () =>
      computeResponsiveLayout(
        winPreset.w,
        winPreset.h,
        config.uiScale,
        !!exportBadge,
        config.osdPosition,
        osdOffset
      ),
    [winPreset.w, winPreset.h, config.uiScale, exportBadge, config.osdPosition, osdOffset]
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

  const getViewWindow = useCallback(
    (total = dispDur) => {
      const dur = Math.max(0, total || 0);
      if (dur <= 0) return { vs: 0, ve: 0, visDur: 0 };
      const zoom = clamp(tlZoom || 1.0, 1.0, 64.0);
      const visDur = Math.max(0.05, dur / zoom);
      const maxStart = Math.max(0, dur - visDur);
      const vs = clamp(tlViewStart || 0, 0, maxStart);
      return { vs, ve: vs + visDur, visDur };
    },
    [dispDur, tlZoom, tlViewStart]
  );

  const timeToX = useCallback(
    (tlT: number, total = dispDur, allowUnclamped = false) => {
      const { vs, visDur } = getViewWindow(total);
      if (visDur <= 0) return L.trackX;
      const frac = (tlT - vs) / visDur;
      const c = allowUnclamped ? frac : clamp(frac, 0, 1);
      return L.trackX + c * L.trackW;
    },
    [L.trackX, L.trackW, dispDur, getViewWindow]
  );

  const xToTime = useCallback(
    (x: number, total = dispDur) => {
      const { vs, visDur } = getViewWindow(total);
      return vs + clamp((x - L.trackX) / L.trackW, 0, 1) * visDur;
    },
    [L.trackX, L.trackW, dispDur, getViewWindow]
  );

  const showStatusToast = useCallback(
    (mode: string, message: string, outPath = '', status: ExportBadgeState['status'] = 'success', ms = 2600) => {
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
      setExportBadge({ status, mode, outPath, elapsed: 0, message });
      dismissTimerRef.current = window.setTimeout(() => setExportBadge(null), ms);
    },
    []
  );

  const makeUndoSnapshot = useCallback(
    (): UndoSnapshot => ({
      sections: sectionsRef.current.map((s) => ({ ...s })),
      activeIdx: clamp(activeIdxRef.current, 0, Math.max(0, sectionsRef.current.length - 1)),
      nextId: nextIdRef.current,
    }),
    []
  );

  const pushUndoSnapshot = useCallback((snap?: UndoSnapshot) => {
    const s = snap ?? makeUndoSnapshot();
    undoStackRef.current.push(s);
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    redoStackRef.current = [];
  }, [makeUndoSnapshot]);

  const undoHistory = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) {
      showStatusToast('Undo', 'Nothing to undo', '', 'error', 1800);
      return;
    }
    redoStackRef.current.push(makeUndoSnapshot());
    if (redoStackRef.current.length > 50) redoStackRef.current.shift();
    const cloned = prev.sections.map((s) => ({ ...s }));
    sectionsRef.current = cloned;
    setSections(cloned);
    nextIdRef.current = Math.max(nextIdRef.current, prev.nextId);
    const nextIdx = clamp(prev.activeIdx, 0, Math.max(0, cloned.length - 1));
    setActiveIdx(nextIdx);
    const act = cloned[nextIdx];
    if (act) {
      setActiveSrcIdx(act.srcIdx ?? 1);
      setTimePos(clamp(act.startTime, 0, (sources[(act.srcIdx ?? 1) - 1] ?? currentSource).duration));
    }
    showStatusToast('Undo', `Undo (${undoStackRef.current.length} left)`, '', 'success', 1800);
  }, [makeUndoSnapshot, showStatusToast, sources, currentSource]);

  const redoHistory = useCallback(() => {
    const nxt = redoStackRef.current.pop();
    if (!nxt) {
      showStatusToast('Redo', 'Nothing to redo', '', 'error', 1800);
      return;
    }
    undoStackRef.current.push(makeUndoSnapshot());
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    const cloned = nxt.sections.map((s) => ({ ...s }));
    sectionsRef.current = cloned;
    setSections(cloned);
    nextIdRef.current = Math.max(nextIdRef.current, nxt.nextId);
    const nextIdx = clamp(nxt.activeIdx, 0, Math.max(0, cloned.length - 1));
    setActiveIdx(nextIdx);
    const act = cloned[nextIdx];
    if (act) {
      setActiveSrcIdx(act.srcIdx ?? 1);
      setTimePos(clamp(act.startTime, 0, (sources[(act.srcIdx ?? 1) - 1] ?? currentSource).duration));
    }
    showStatusToast('Redo', `Redo (${redoStackRef.current.length} left)`, '', 'success', 1800);
  }, [makeUndoSnapshot, showStatusToast, sources, currentSource]);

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

  const ensurePlayheadInView = useCallback(
    (tlT: number) => {
      if (tlZoom <= 1.01 || dispDur <= 0) return;
      const { vs, ve, visDur } = getViewWindow(dispDur);
      const pad = visDur * 0.1;
      if (tlT < vs + pad * 0.25) {
        setTlViewStart(clamp(tlT - pad, 0, Math.max(0, dispDur - visDur)));
      } else if (tlT > ve - pad * 0.25) {
        setTlViewStart(clamp(tlT - visDur + pad, 0, Math.max(0, dispDur - visDur)));
      }
    },
    [tlZoom, dispDur, getViewWindow]
  );

  const zoomTimeline = useCallback(
    (factor: number, anchorX?: number) => {
      if (dispDur <= 0) return;
      const { vs, visDur } = getViewWindow(dispDur);
      const frac =
        anchorX !== undefined && L.trackW > 0
          ? clamp((anchorX - L.trackX) / L.trackW, 0, 1)
          : clamp((sourceToTimeline(timePos, safeActiveIdx) - vs) / Math.max(0.001, visDur), 0, 1);
      const anchorT = vs + frac * visDur;
      const nextZoom = clamp((tlZoom || 1.0) * factor, 1.0, 64.0);
      const resolvedZoom = nextZoom < 1.04 ? 1.0 : nextZoom;
      const newVis = Math.max(0.05, dispDur / resolvedZoom);
      const nextStart =
        resolvedZoom <= 1.0
          ? 0
          : clamp(anchorT - frac * newVis, 0, Math.max(0, dispDur - newVis));
      setTlZoom(resolvedZoom);
      setTlViewStart(nextStart);
    },
    [dispDur, getViewWindow, L.trackW, L.trackX, sourceToTimeline, timePos, safeActiveIdx, tlZoom]
  );

  const resetTimelineZoom = useCallback(() => {
    setTlZoom(1.0);
    setTlViewStart(0);
    showStatusToast('Zoom', 'Timeline zoom: 1.0x', '', 'success', 1500);
  }, [showStatusToast]);

  const seekTo = useCallback(
    (t: number, targetSrcIdx = activeSrcIdx) => {
      const srcObj = sources[targetSrcIdx - 1] ?? currentSource;
      const clamped = clamp(t, 0, srcObj.duration);
      if (tlZoom > 1.01) {
        ensurePlayheadInView(sourceToTimeline(clamped, safeActiveIdx));
      }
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
    [activeSrcIdx, sources, currentSource, tlZoom, ensurePlayheadInView, sourceToTimeline, safeActiveIdx]
  );

  useEffect(() => {
    if (tlZoom > 1.01 && !dragging && !paused) {
      ensurePlayheadInView(sourceToTimeline(timePos, safeActiveIdx));
    }
  }, [timePos, tlZoom, dragging, paused, ensurePlayheadInView, sourceToTimeline, safeActiveIdx]);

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
      const actDur = actSec ? Math.max(MIN_SEC_DUR, actSec.endTime - actSec.startTime) : 0;
      const startTol = Math.min(0.03, Math.max(0.0005, actDur * 0.25));
      const endTol = Math.min(0.02, Math.max(0.0005, actDur * 0.25));
      const hit =
        actSameSrc &&
        timePos >= actSec.startTime - startTol &&
        timePos <= actSec.endTime + startTol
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
          } else if (curNext >= actSec.endTime || curNext < actSec.startTime - startTol) {
            seekTo(actSec.startTime, activeSrcIdx);
          } else {
            setTimePos(curNext);
          }
        } else if (editorActive && actSec && (actSec.srcIdx ?? 1) === activeSrcIdx && curNext >= actSec.endTime - endTol) {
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
      pushUndoSnapshot();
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
      setTlZoom(1.0);
      setTlViewStart(0);
    },
    [primarySource.duration, pushUndoSnapshot]
  );

  const moveSection = useCallback((fromIdx: number, toIdx: number, recordUndo = true) => {
    const curLen = sectionsRef.current.length;
    if (curLen <= 1) return;
    const from = clamp(fromIdx, 0, curLen - 1);
    const to = clamp(toIdx, 0, curLen - 1);
    if (from === to) return;
    if (recordUndo) pushUndoSnapshot();
    setSections((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setActiveIdx(to);
  }, [pushUndoSnapshot]);

  const shiftActiveSection = useCallback(
    (delta: number) => {
      if (sections.length <= 1) return;
      const nextIdx = clamp(safeActiveIdx + delta, 0, sections.length - 1);
      if (nextIdx !== safeActiveIdx) {
        moveSection(safeActiveIdx, nextIdx, true);
      }
    },
    [sections.length, safeActiveIdx, moveSection]
  );

  const addDemoClip = useCallback(() => {
    pushUndoSnapshot();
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
    showStatusToast(
      'Combine',
      `Combined Clip #${newId} appended to timeline`,
      `Added V${newId}: ${sample.filename} (${sample.width}×${sample.height})`,
      'success',
      3200
    );
  }, [sources.length, pushUndoSnapshot, showStatusToast]);

  const removeCombinedSource = useCallback((srcId: number) => {
    if (srcId <= 1) return;
    pushUndoSnapshot();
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
  }, [pushUndoSnapshot]);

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

    pushUndoSnapshot();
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
  }, [timePos, currentSource.keyframes, snapKeyframes, config.snapThresholdSec, sections, safeActiveIdx, activeSrcIdx, pushUndoSnapshot]);

  const rippleDeleteActive = useCallback(() => {
    const cur = sectionsRef.current;
    if (cur.length <= 1) {
      pushUndoSnapshot();
      setSections((prev) =>
        prev.map((s, i) => (i === safeActiveIdx ? { ...s, excluded: !s.excluded } : s))
      );
      return;
    }
    pushUndoSnapshot();
    const next = cur.filter((_, i) => i !== safeActiveIdx);
    const nextIdx = clamp(safeActiveIdx, 0, Math.max(0, next.length - 1));
    sectionsRef.current = next;
    setSections(next);
    setActiveIdx(nextIdx);
    const act = next[nextIdx];
    if (act) seekTo(act.startTime, act.srcIdx ?? 1);
    showStatusToast('Ripple', `Ripple-deleted section (${next.length} left)`, '', 'success', 1800);
  }, [safeActiveIdx, pushUndoSnapshot, seekTo, showStatusToast]);

  const toggleExcludeActive = useCallback(() => {
    if (config.rippleMode && sectionsRef.current.length > 1) {
      rippleDeleteActive();
      return;
    }
    pushUndoSnapshot();
    setSections((prev) =>
      prev.map((s, i) => (i === safeActiveIdx ? { ...s, excluded: !s.excluded } : s))
    );
  }, [config.rippleMode, rippleDeleteActive, pushUndoSnapshot, safeActiveIdx]);

  const setActiveSpeed = useCallback(
    (spd: number) => {
      const lo = Math.min(config.minSpeed, config.maxSpeed);
      const hi = Math.max(config.minSpeed, config.maxSpeed);
      const clamped = clamp(Math.round(spd * 100) / 100, lo, hi);
      if (activeSection && Math.abs(activeSection.speed - clamped) > 0.001) {
        pushUndoSnapshot();
      }
      setSections((prev) =>
        prev.map((s, i) => (i === safeActiveIdx ? { ...s, speed: clamped } : s))
      );
    },
    [safeActiveIdx, config.minSpeed, config.maxSpeed, activeSection, pushUndoSnapshot]
  );

  const toggleRippleMode = useCallback(() => {
    onUpdateConfig((prev) => {
      const nextVal = !prev.rippleMode;
      showStatusToast(
        'Ripple',
        `Ripple Edit: ${nextVal ? 'ON (removes gaps)' : 'OFF (keeps CUT blocks)'}`,
        '',
        'success',
        2000
      );
      return { ...prev, rippleMode: nextVal };
    });
  }, [onUpdateConfig, showStatusToast]);

  const cycleExportMode = useCallback(() => {
    const order: Array<TrimmerConfig['exportMode']> = ['auto', 'copy', 'reencode'];
    onUpdateConfig((prev) => {
      const idx = order.indexOf(prev.exportMode);
      const nextMode = order[(idx + 1) % order.length];
      showStatusToast('Export Mode', `Export mode: ${nextMode}`, '', 'success', 1900);
      return { ...prev, exportMode: nextMode };
    });
  }, [onUpdateConfig, showStatusToast]);

  const toggleOsdPosition = useCallback(() => {
    setOsdOffset({ x: 0, y: 0 });
    onUpdateConfig((prev) => {
      const nextPos = prev.osdPosition === 'bottom' ? 'top' : 'bottom';
      showStatusToast('OSD Dock', `OSD docked: ${nextPos.toUpperCase()}`, '', 'success', 1800);
      return { ...prev, osdPosition: nextPos };
    });
  }, [onUpdateConfig, showStatusToast]);

  const cycleTargetSizePreset = useCallback(() => {
    onUpdateConfig((prev) => {
      const idx = TARGET_SIZE_PRESETS.indexOf(
        prev.targetSizeMb as (typeof TARGET_SIZE_PRESETS)[number]
      );
      const nextSize = TARGET_SIZE_PRESETS[(idx + 1) % TARGET_SIZE_PRESETS.length];
      showStatusToast(
        'Size Cap',
        nextSize > 0 ? `Target Size Cap: ${nextSize} MB` : 'Target Size Cap: Off (CRF/QP)',
        '',
        'success',
        2000
      );
      return { ...prev, targetSizeMb: nextSize };
    });
  }, [onUpdateConfig, showStatusToast]);

  const cycleSubtitleMode = useCallback(() => {
    const order: Array<TrimmerConfig['subtitleMode']> = ['drop', 'keep', 'burn'];
    onUpdateConfig((prev) => {
      const idx = order.indexOf(prev.subtitleMode);
      const nextSub = order[(idx + 1) % order.length];
      showStatusToast('Subtitles', `Subtitles: ${nextSub.toUpperCase()}`, '', 'success', 1900);
      return { ...prev, subtitleMode: nextSub };
    });
  }, [onUpdateConfig, showStatusToast]);

  const saveConfDownload = useCallback(() => {
    const text = generateConfFile(config) + '\n';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trimmer.conf';
    a.click();
    URL.revokeObjectURL(url);
    showStatusToast('Config', 'Saved settings to trimmer.conf', 'script-opts/trimmer.conf', 'success', 2600);
  }, [config, showStatusToast]);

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
      let t = snap.time;
      let nextActiveIdx = safeActiveIdx;

      const cur = sectionsRef.current;
      const snapUndo = makeUndoSnapshot();
      const beforeSig = sectionsSignature(cur);
      const next = cur.map((s) => ({ ...s }));
      const sec = next[safeActiveIdx];
      if (!sec) return;

      if (snap.snapped) {
        if (edge === 'start' && timePos > sec.startTime + MIN_SEC_DUR && t <= sec.startTime + MIN_SEC_DUR) {
          t = timePos;
        } else if (edge === 'end' && timePos < sec.endTime - MIN_SEC_DUR && t >= sec.endTime - MIN_SEC_DUR) {
          t = timePos;
        }
      }

      if (edge === 'start') {
        const prevSec = next[safeActiveIdx - 1];
        const nextSec = next[safeActiveIdx + 1];
        const samePrev =
          prevSec &&
          (prevSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(prevSec.endTime - sec.startTime) < 0.0005;
        const sameNext =
          nextSec &&
          (nextSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(nextSec.startTime - sec.endTime) < 0.0005;

        if (config.rippleMode && !sec.excluded) {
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
          } else {
            sec.startTime = clamp(t, 0, sec.endTime - MIN_SEC_DUR);
          }
        } else if (sec.excluded && sameNext && !nextSec.excluded) {
          const val = clamp(t, sec.startTime, nextSec.endTime - MIN_SEC_DUR);
          if (val <= sec.startTime + MIN_SEC_DUR) {
            nextSec.startTime = sec.startTime;
            next.splice(safeActiveIdx, 1);
            nextActiveIdx = safeActiveIdx;
          } else {
            sec.endTime = val;
            nextSec.startTime = val;
            nextActiveIdx = safeActiveIdx + 1;
          }
        } else if (samePrev && prevSec.excluded) {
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
        const prevSec = next[safeActiveIdx - 1];
        const nextSec = next[safeActiveIdx + 1];
        const samePrev =
          prevSec &&
          (prevSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(prevSec.endTime - sec.startTime) < 0.0005;
        const sameNext =
          nextSec &&
          (nextSec.srcIdx ?? 1) === srcIdx &&
          Math.abs(nextSec.startTime - sec.endTime) < 0.0005;

        if (config.rippleMode && !sec.excluded) {
          if (sameNext && nextSec.excluded) {
            const val = clamp(t, sec.startTime + MIN_SEC_DUR, nextSec.endTime);
            if (val >= nextSec.endTime - MIN_SEC_DUR) {
              sec.endTime = nextSec.endTime;
              next.splice(safeActiveIdx + 1, 1);
            } else {
              nextSec.startTime = val;
              sec.endTime = val;
            }
          } else {
            sec.endTime = clamp(t, sec.startTime + MIN_SEC_DUR, srcObj.duration);
          }
        } else if (sec.excluded && samePrev && !prevSec.excluded) {
          const val = clamp(t, prevSec.startTime + MIN_SEC_DUR, sec.endTime);
          if (val >= sec.endTime - MIN_SEC_DUR) {
            prevSec.endTime = sec.endTime;
            next.splice(safeActiveIdx, 1);
            nextActiveIdx = Math.max(0, safeActiveIdx - 1);
          } else {
            prevSec.endTime = val;
            sec.startTime = val;
            nextActiveIdx = safeActiveIdx - 1;
          }
        } else if (sameNext && nextSec.excluded) {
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

      if (sectionsSignature(next) !== beforeSig) {
        pushUndoSnapshot(snapUndo);
      }
      sectionsRef.current = next;
      setSections(next);
      if (nextActiveIdx !== safeActiveIdx) {
        setActiveIdx(nextActiveIdx);
      }
    },
    [safeActiveIdx, activeSrcIdx, sources, currentSource, timePos, snapKeyframes, config.snapThresholdSec, config.rippleMode, seekTo, makeUndoSnapshot, pushUndoSnapshot]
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

      if (matchesKeyBinding(e, config.toggleKey)) {
        e.preventDefault();
        setEditorActive((v) => {
          if (v) setHelpOpen(false);
          return !v;
        });
        return;
      }

      if (!editorActive) return;

      if (matchesKeyBinding(e, config.helpKey) || e.key === '?' || e.key === 'F1') {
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
        } else if (matchesKeyBinding(e, config.themeKey)) {
          e.preventDefault();
          onCycleTheme();
        }
        return;
      }

      // Modifier-bound shortcuts first
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoHistory();
        return;
      }
      if (
        ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        redoHistory();
        return;
      }
      if (matchesKeyBinding(e, config.saveConfKey)) {
        e.preventDefault();
        saveConfDownload();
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
      if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        rippleDeleteActive();
        return;
      }

      // Configurable plain/modifier hotkeys
      if (matchesKeyBinding(e, config.themeKey)) {
        e.preventDefault();
        onCycleTheme();
      } else if (matchesKeyBinding(e, config.avoidOverlapKey)) {
        e.preventDefault();
        setAvoidOverlap((v) => !v);
      } else if (matchesKeyBinding(e, config.osdPosKey)) {
        e.preventDefault();
        toggleOsdPosition();
      } else if (matchesKeyBinding(e, config.rippleKey)) {
        e.preventDefault();
        toggleRippleMode();
      } else if (matchesKeyBinding(e, config.exportModeKey)) {
        e.preventDefault();
        cycleExportMode();
      } else if (matchesKeyBinding(e, config.sizePresetKey)) {
        e.preventDefault();
        cycleTargetSizePreset();
      } else if (matchesKeyBinding(e, config.subtitleKey)) {
        e.preventDefault();
        cycleSubtitleMode();
      } else if (matchesKeyBinding(e, config.joinKey)) {
        e.preventDefault();
        if (hasAnyLocalVideo) {
          combineInputRef.current?.click();
        } else {
          addDemoClip();
        }
      } else if (matchesKeyBinding(e, config.speedKey)) {
        e.preventDefault();
        openSpeedInput();
      } else if (matchesKeyBinding(e, config.splitKey)) {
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
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomTimeline(1.5);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomTimeline(1 / 1.5);
      } else if (e.key === '0' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        resetTimelineZoom();
      } else if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPaused(true);
        const step = e.ctrlKey ? 0.01 : e.shiftKey ? 0.001 : FRAME_STEP;
        seekTo(Math.round((timePos - step) * 1000) / 1000);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPaused(true);
        const step = e.ctrlKey ? 0.01 : e.shiftKey ? 0.001 : FRAME_STEP;
        seekTo(Math.round((timePos + step) * 1000) / 1000);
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
      } else if (matchesKeyBinding(e, config.previewExportKey)) {
        e.preventDefault();
        previewLastExport();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runSimulatedExport();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editorActive,
    helpOpen,
    config,
    onCycleTheme,
    hasAnyLocalVideo,
    addDemoClip,
    shiftActiveSection,
    splitAtPlayhead,
    setActiveBoundary,
    toggleExcludeActive,
    rippleDeleteActive,
    undoHistory,
    redoHistory,
    saveConfDownload,
    toggleOsdPosition,
    toggleRippleMode,
    cycleExportMode,
    cycleTargetSizePreset,
    cycleSubtitleMode,
    openSpeedInput,
    zoomTimeline,
    resetTimelineZoom,
    runSimulatedExport,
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

  const applyDragAtOsd = useCallback(
    (osdX: number, osdY: number, dragArg: DragState) => {
      const drag = dragRef.current ?? dragArg;
      if (!drag) return;

      if (drag.kind === 'movePanel') {
        setOsdOffset({
          x: Math.round(drag.origOx + (osdX - drag.startX)),
          y: Math.round(drag.origOy + (osdY - drag.startY)),
        });
        return;
      }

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
        const snapRes = findNearestKeyframe(
          base,
          srcObj.keyframes,
          snapKeyframes,
          config.snapThresholdSec
        );
        const effectiveT =
          snapRes.snapped &&
          drag.linkedIdx === null &&
          base > drag.origStart + MIN_SEC_DUR &&
          snapRes.time <= drag.origStart + MIN_SEC_DUR
            ? base
            : snapRes.time;
        const lo = isLinked
          ? prevSec.excluded
            ? prevSec.startTime
            : prevSec.startTime + MIN_SEC_DUR
          : 0;
        const hi = sec.endTime - MIN_SEC_DUR;
        const val = clamp(effectiveT, lo, hi);
        if (!config.rippleMode && drag.linkedIdx === null && !sec.excluded && val > drag.origStart + MIN_SEC_DUR) {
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
        const snapRes = findNearestKeyframe(
          base,
          srcObj.keyframes,
          snapKeyframes,
          config.snapThresholdSec
        );
        const effectiveT =
          snapRes.snapped &&
          drag.linkedIdx === null &&
          base < drag.origEnd - MIN_SEC_DUR &&
          snapRes.time >= drag.origEnd - MIN_SEC_DUR
            ? base
            : snapRes.time;
        const lo = sec.startTime + MIN_SEC_DUR;
        const hi = isLinked
          ? nextSec.excluded
            ? nextSec.endTime
            : nextSec.endTime - MIN_SEC_DUR
          : srcObj.duration;
        const val = clamp(effectiveT, lo, hi);
        if (!config.rippleMode && drag.linkedIdx === null && !sec.excluded && val < drag.origEnd - MIN_SEC_DUR) {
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
      config.rippleMode,
    ]
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const osd = clientToOsd(e.clientX, e.clientY);
      setHoverOsd(osd);
      applyDragAtOsd(osd.x, osd.y, dragRef.current ?? dragging);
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
        moveSection(activeDrag.secIdx, activeDrag.dropIdx, true);
      } else if (
        (activeDrag.kind === 'start' || activeDrag.kind === 'end') &&
        activeDrag.linkedIdx !== null
      ) {
        const stubIdx = activeDrag.linkedIdx;
        const cur = sectionsRef.current;
        const stub = cur[stubIdx];
        if (stub && stub.excluded && stub.endTime - stub.startTime < MIN_SEC_DUR) {
          const cleaned = cur.filter((_, idx) => idx !== stubIdx);
          sectionsRef.current = cleaned;
          setSections(cleaned);
          setActiveIdx((prevIdx) => (prevIdx > stubIdx ? Math.max(0, prevIdx - 1) : prevIdx));
        }
      }
      if (
        (activeDrag.kind === 'start' || activeDrag.kind === 'end') &&
        preDragSnapRef.current &&
        preDragSigRef.current &&
        sectionsSignature(sectionsRef.current) !== preDragSigRef.current
      ) {
        pushUndoSnapshot(preDragSnapRef.current);
      }
      preDragSnapRef.current = null;
      preDragSigRef.current = null;
      updateDragging(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, clientToOsd, applyDragAtOsd, xToTime, dispDur, timelineToSource, seekTo, moveSection, updateDragging, pushUndoSnapshot]);

  const handleTrackPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (helpOpen) return;
    const osd = clientToOsd(e.clientX, e.clientY);

    // 0. Dock Header free-drag handle
    if (
      osd.x >= L.panelX &&
      osd.x <= L.panelX + L.panelW &&
      osd.y >= L.panelY &&
      osd.y < L.rulerY
    ) {
      updateDragging({
        kind: 'movePanel',
        startX: osd.x,
        startY: osd.y,
        origOx: osdOffset.x,
        origOy: osdOffset.y,
      });
      return;
    }

    // 1. Playhead cap grab (highest priority above timeline so playhead is always grabbable)
    if (dispDur > 0) {
      const tlPos = sourceToTimeline(timePos, safeActiveIdx);
      const px = timeToX(tlPos, dispDur);
      if (Math.abs(osd.x - px) <= 12 && osd.y >= L.rulerY - 10 && osd.y <= L.timelineY + 2) {
        const drag: DragState = { kind: 'scrub' };
        updateDragging(drag);
        applyDragAtOsd(osd.x, osd.y, drag);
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
      applyDragAtOsd(osd.x, osd.y, drag);
      return;
    }

    // 3. Section boundary handles
    if (osd.y >= L.timelineY && osd.y <= L.timelineY + L.timelineH && slots.length > 0) {
      const order = [safeActiveIdx, ...slots.map((sl) => sl.idx).filter((i) => i !== safeActiveIdx)];
      for (const i of order) {
        const sl = slots[i];
        if (!sl) continue;
        const s = sl.sec;
        const sx = timeToX(sl.slotStart, dispDur, true);
        const ex = timeToX(sl.slotEnd, dispDur, true);
        const sw = ex - sx;
        const hitW = Math.min(L.handleHitW, Math.max(3, sw * 0.35));
        const distS = Math.abs(osd.x - sx);
        const distE = Math.abs(osd.x - ex);
        if (distS <= hitW && distS <= distE && sx >= L.trackX - hitW && sx <= L.trackX + L.trackW + hitW) {
          const prev = sections[i - 1];
          const linkedIdx =
            prev &&
            (prev.srcIdx ?? 1) === (s.srcIdx ?? 1) &&
            Math.abs(prev.endTime - s.startTime) < 0.0005
              ? i - 1
              : null;
          preDragSnapRef.current = makeUndoSnapshot();
          preDragSigRef.current = sectionsSignature(sectionsRef.current);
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
          applyDragAtOsd(osd.x, osd.y, drag);
          return;
        }
        if (distE <= hitW && ex >= L.trackX - hitW && ex <= L.trackX + L.trackW + hitW) {
          const nxt = sections[i + 1];
          const linkedIdx =
            nxt &&
            (nxt.srcIdx ?? 1) === (s.srcIdx ?? 1) &&
            Math.abs(nxt.startTime - s.endTime) < 0.0005
              ? i + 1
              : null;
          preDragSnapRef.current = makeUndoSnapshot();
          preDragSigRef.current = sectionsSignature(sectionsRef.current);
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
          applyDragAtOsd(osd.x, osd.y, drag);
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
        const ghostW = sl
          ? Math.max(12, Math.min(L.trackW, timeToX(sl.slotEnd, dispDur, true) - timeToX(sl.slotStart, dispDur, true)))
          : 70;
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
    if (osd.y < L.panelY || osd.y > L.panelY + L.dockH) return;
    e.preventDefault();
    if (e.altKey) {
      zoomTimeline(e.deltaY < 0 ? 1.35 : 1 / 1.35, osd.x);
      return;
    }
    const dir = e.deltaY < 0 ? 1 : -1;
    const step = e.ctrlKey ? 0.001 : e.shiftKey ? FRAME_STEP : 1.0;
    seekTo(Math.round((timePos + dir * step) * 1000) / 1000);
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
      undoStackRef.current = [];
      redoStackRef.current = [];
      setTlZoom(1.0);
      setTlViewStart(0);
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
      pushUndoSnapshot();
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

  const makeExportBtn = (labelReady: string): FlexButtonItem =>
    exportBadge?.status === 'running'
      ? {
          id: 'cancel_export',
          label: L.tier === 'mini' ? 'Cancel' : 'Cancel Export',
          variant: 'primary',
          fillRow: true,
          onClick: cancelExport,
        }
      : {
          id: 'export',
          label: exportPlan.keptCount === 0 ? 'No Cuts' : labelReady,
          variant: 'primary',
          disabled: exportPlan.keptCount === 0,
          fillRow: true,
          onClick: runSimulatedExport,
        };

  const buttonRows = useMemo(() => {
    const isExcluded = activeSection?.excluded ?? false;
    const curSpd = activeSection?.speed ?? 1.0;
    const spdStr = formatSpeed(curSpd);
    const exportModeName =
      exportPlan.keptCount === 0
        ? 'None'
        : exportPlan.mode === 'Lossless Copy'
        ? 'Copy'
        : 'Filtergraph';
    const exportBtn = makeExportBtn(
      L.tier === 'mini'
        ? 'Export'
        : L.tier === 'compact'
        ? `Export · ${exportModeShort}`
        : `Export · ${exportModeName}`
    );

    const cutOrDropLbl =
      config.rippleMode && sections.length > 1
        ? L.tier === 'full'
          ? 'RippleDel'
          : L.tier === 'compact'
          ? 'RipDel'
          : 'Del'
        : L.tier === 'full'
        ? isExcluded
          ? 'Restore'
          : 'Cut/Drop'
        : isExcluded
        ? 'Keep'
        : 'Cut';

    const allActions: FlexButtonItem[] = [
      // Row 1: Navigation, Ordering, Marking & Splitting (13)
      { id: 'play', label: paused ? 'Play' : 'Pause', onClick: () => setPaused((p) => !p) },
      { id: 'step_back', label: '-1f', onClick: () => { setPaused(true); seekTo(timePos - FRAME_STEP); } },
      { id: 'step_fwd', label: '+1f', onClick: () => { setPaused(true); seekTo(timePos + FRAME_STEP); } },
      { id: 'prev_sec', label: L.tier === 'mini' ? '<Sec' : '< Sec', disabled: safeActiveIdx <= 0, onClick: () => { const i = clamp(safeActiveIdx - 1, 0, sections.length - 1); const s = sections[i]; setActiveIdx(i); if (s) seekTo(s.startTime, s.srcIdx ?? 1); } },
      { id: 'next_sec', label: L.tier === 'mini' ? 'Sec>' : 'Sec >', disabled: safeActiveIdx >= sections.length - 1, onClick: () => { const i = clamp(safeActiveIdx + 1, 0, sections.length - 1); const s = sections[i]; setActiveIdx(i); if (s) seekTo(s.startTime, s.srcIdx ?? 1); } },
      { id: 'move_left', label: L.tier === 'mini' ? '<Mv' : '< Mv', disabled: sections.length <= 1 || safeActiveIdx <= 0, onClick: () => shiftActiveSection(-1) },
      { id: 'move_right', label: L.tier === 'mini' ? 'Mv>' : 'Mv >', disabled: sections.length <= 1 || safeActiveIdx >= sections.length - 1, onClick: () => shiftActiveSection(1) },
      { id: 'set_in', label: L.tier === 'mini' ? `In${config.setStartKey}` : `In ${config.setStartKey}`, onClick: () => setActiveBoundary('start') },
      { id: 'set_out', label: L.tier === 'mini' ? `Out${config.setEndKey}` : `Out ${config.setEndKey}`, onClick: () => setActiveBoundary('end') },
      { id: 'split', label: L.tier === 'full' ? `Split (${config.splitKey})` : 'Split', onClick: splitAtPlayhead },
      { id: 'exclude', label: cutOrDropLbl, active: isExcluded || (config.rippleMode && sections.length > 1), onClick: toggleExcludeActive },
      { id: 'join_vid', label: L.tier === 'full' ? `+Vid (${config.joinKey})` : '+Vid', active: multiClips, onClick: () => (hasAnyLocalVideo ? combineInputRef.current?.click() : addDemoClip()) },
      { id: 'snap', label: L.tier === 'mini' ? 'KF' : 'KF Snap', active: snapKeyframes, onClick: () => setSnapKeyframes((v) => !v) },
      // Row 2: Speed, Audio, Modes, Utilities & Export (12)
      { id: 'skip_cuts', label: L.tier === 'full' ? 'Skip Cuts' : L.tier === 'compact' ? 'SkipCut' : 'Skip', active: skipExcluded, onClick: () => setSkipExcluded((v) => !v) },
      {
        id: 'speed_input',
        label: L.tier === 'mini' ? spdStr : L.tier === 'compact' ? `Spd ${spdStr}` : `Speed: ${spdStr}`,
        active: speedEditing,
        disabled: !activeSection,
        onClick: openSpeedInput,
      },
      { id: 'audio_cycle', label: L.tier === 'mini' ? `#${selectedAudioObj.id}` : L.tier === 'compact' ? `Aud #${selectedAudioObj.id}` : `Audio: #${selectedAudioObj.id}`, onClick: cycleAudioTrack },
      { id: 'mute', label: muteAudio ? 'Muted' : 'Mute', active: muteAudio, onClick: () => setMuteAudio((v) => !v) },
      { id: 'loop', label: 'Loop', active: loopActive, onClick: () => setLoopActive((v) => !v) },
      {
        id: 'avoid_overlap',
        label: L.tier === 'full' ? 'No Overlap' : L.tier === 'compact' ? 'NoOvlp' : 'Ovlp',
        active: avoidOverlap,
        onClick: () => setAvoidOverlap((v) => !v),
      },
      { id: 'preview_out', label: L.tier === 'full' ? `ffplay (${config.previewExportKey})` : 'ffplay', disabled: !lastExportPath, onClick: previewLastExport },
      { id: 'reset', label: L.tier === 'mini' ? 'Rst' : 'Reset', onClick: () => resetSections(primarySource.duration) },
      { id: 'theme', label: L.tier === 'full' ? `Theme (${config.themeKey})` : L.tier === 'compact' ? 'Theme' : 'Thm', onClick: onCycleTheme },
      { id: 'help', label: L.tier === 'full' ? `Help (${config.helpKey})` : L.tier === 'compact' ? 'Help' : '?', active: helpOpen, onClick: () => setHelpOpen((v) => !v) },
      { id: 'close', label: 'Close', onClick: () => { setHelpOpen(false); setEditorActive(false); } },
      exportBtn,
    ];

    const rows: Array<{ y: number; items: Array<FlexButtonItem & { x: number; w: number }> }> = [];
    let curItems: Array<FlexButtonItem & { x: number; w: number }> = [];
    let curCol = 0;
    const flushRow = () => {
      if (curItems.length === 0) return;
      rows.push({
        y: L.ctrlY + rows.length * (L.btnH + L.btnGap),
        items: curItems,
      });
      curItems = [];
      curCol = 0;
    };

    for (const it of allActions) {
      let span = it.fillRow ? Math.max(1, L.cols - curCol) : Math.max(1, it.span ?? 1);
      if (curCol + span > L.cols && curItems.length > 0) {
        flushRow();
        span = it.fillRow ? L.cols : Math.min(L.cols, span);
      }
      const clampedSpan = Math.min(L.cols - curCol, span);
      const x = L.trackX + curCol * (L.btnW + L.btnGap);
      const w = clampedSpan * L.btnW + (clampedSpan - 1) * L.btnGap;
      curItems.push({ ...it, x, w });
      curCol += clampedSpan;
      if (curCol >= L.cols) {
        flushRow();
      }
    }
    flushRow();
    return rows;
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
    exportPlan.keptCount,
    exportPlan.mode,
    exportModeShort,
    exportBadge?.status,
    cancelExport,
    runSimulatedExport,
    lastExportPath,
    previewLastExport,
    onCycleTheme,
    seekTo,
    helpOpen,
    avoidOverlap,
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

  const infoFs = Math.max(10, L.fontSz - 4);
  const headerRightFs = Math.max(9, L.fontSz - 5);
  const btnFs = L.tier === 'full' ? 11 : L.tier === 'compact' ? 10 : 9;
  const infoY = L.rowInfoY + Math.floor((L.infoH - 1) / 2);

  const infoRightText = useMemo(() => {
    const modeBadges: string[] = [];
    if (config.rippleMode) modeBadges.push('Ripple');
    if (tlZoom > 1.01) modeBadges.push(`${tlZoom.toFixed(1)}x`);
    if (config.targetSizeMb > 0) modeBadges.push(`${config.targetSizeMb}MB`);
    if (config.subtitleMode === 'keep') modeBadges.push('Sub:Keep');
    else if (config.subtitleMode === 'burn') modeBadges.push('Sub:Burn');
    if (config.osdPosition === 'top') modeBadges.push('Top');
    const badgePrefix = modeBadges.length > 0 ? `${modeBadges.join(' · ')} · ` : '';
    const srcTag = multiClips ? `${sources.length}V · ` : '';
    const modeLbl =
      exportPlan.keptCount === 0
        ? 'None'
        : exportPlan.mode === 'Lossless Copy'
        ? 'Copy'
        : 'Filtergraph';
    const raw = `${badgePrefix}${srcTag}${totalKeyframesCount} KF · ${exportPlan.keptCount}/${sections.length} Kept · Out ${formatTime(
      exportPlan.estimatedDuration,
      true
    )} · ${modeLbl}`;
    return truncateEllipsisPx(raw, L.rightColW, headerRightFs);
  }, [
    L.rightColW,
    headerRightFs,
    config.rippleMode,
    config.targetSizeMb,
    config.subtitleMode,
    config.osdPosition,
    tlZoom,
    totalKeyframesCount,
    exportPlan,
    sections.length,
    multiClips,
    sources.length,
  ]);

  const infoLeftText = useMemo(() => {
    if (!activeSection) return 'No media loaded';
    const statusLbl = activeSection.excluded ? 'CUT' : 'KEEP';
    const clipTag = multiClips ? `V${activeSection.srcIdx ?? 1} · ` : '';
    const origDur = Math.max(0, activeSection.endTime - activeSection.startTime);
    const adjDur = origDur / activeSection.speed;
    const raw =
      L.tier === 'full'
        ? `${clipTag}Section ${safeActiveIdx + 1}/${sections.length} · ${statusLbl} · ${formatTime(
            activeSection.startTime,
            true
          )}–${formatTime(activeSection.endTime, true)} · Orig ${formatTime(origDur, true)} · Adj ${formatTime(
            adjDur,
            true
          )} · ${formatSpeed(activeSection.speed)}`
        : `${clipTag}Section ${safeActiveIdx + 1}/${sections.length} · ${statusLbl} · ${formatTime(
            activeSection.startTime,
            true
          )}–${formatTime(activeSection.endTime, true)} · ${formatSpeed(activeSection.speed)}`;
    const leftMaxW = Math.max(60, L.trackW - L.rightColW - 16);
    return truncateEllipsisPx(raw, leftMaxW, infoFs);
  }, [activeSection, L.tier, L.trackW, L.rightColW, safeActiveIdx, sections.length, multiClips, infoFs]);

  // Responsive badge geometry (when editor dock is closed)
  const badgeMargin = L.canvasW < 560 ? 8 : 16;
  const badgeW = Math.min(460, Math.max(200, L.canvasW - badgeMargin * 2));
  const badgeH = L.btnH;
  const badgeX = L.canvasW - badgeW - badgeMargin;
  const badgeY = L.canvasH - badgeH - badgeMargin;

  return (
    <div className="space-y-6">
      {/* Workspace Header & Controls */}
      <div className="space-y-3 border-b border-[var(--studio-border)] pb-4">
        {/* Row 1: Media Context & Primary Stage Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--studio-muted)]">
            {primarySource.url ? (
              <span className="font-mono text-sm font-semibold text-[var(--studio-text-strong)]">
                {filename}
              </span>
            ) : (
              <label className="inline-flex items-center gap-2">
                <span className="text-xs font-medium text-[var(--studio-muted)]">Sample clip</span>
                <select
                  aria-label="Sample input video format"
                  value={filename}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setSources((prev) =>
                      prev.map((s, idx) => (idx === 0 ? { ...s, filename: nextName } : s))
                    );
                  }}
                  className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 font-mono text-xs font-medium text-[var(--studio-text-strong)] cursor-pointer"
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
            <span className="font-mono tabular-nums">
              {winPreset.w}×{winPreset.h}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{L.tier} layout</span>
            <span aria-hidden="true">·</span>
            <span>{palette.label}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-muted)]">
              <span className="hidden sm:inline">Theme</span>
              <select
                aria-label="Studio and OSD theme"
                value={config.theme}
                onChange={(e) => onSelectTheme(e.target.value as ThemeId)}
                className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-text)] cursor-pointer"
              >
                {THEME_ORDER.map((id) => (
                  <option
                    key={id}
                    value={id}
                    style={{
                      backgroundColor: palette.webSurface,
                      color: palette.webText,
                    }}
                  >
                    {THEME_PRESETS[id].label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setEditorActive((v) => !v)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 ${
                editorActive
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)]'
                  : 'border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-text)] hover:bg-[var(--studio-surface-2)]'
              }`}
            >
              {editorActive ? `Hide OSD (${config.toggleKey})` : `Open OSD (${config.toggleKey})`}
            </button>
          </div>
        </div>

        {/* Row 2: Viewport Presets & Media Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Simulated mpv window dimensions"
            className="inline-flex items-center gap-1 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1"
          >
            {WINDOW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setWinPresetId(preset.id)}
                className={`rounded px-2.5 py-1 font-mono tabular-nums text-[11px] transition-colors duration-150 whitespace-nowrap shrink-0 ${
                  winPreset.id === preset.id
                    ? 'bg-[var(--studio-surface-2)] font-semibold text-[var(--studio-text-strong)]'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors duration-150 hover:bg-[var(--studio-surface-2)] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
              Load Video
            </button>
            <button
              type="button"
              onClick={() => combineInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors duration-150 hover:border-[var(--studio-accent)] whitespace-nowrap shrink-0"
              title="Add a local second video file to combine onto the timeline"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--studio-accent)]" />
              Add Clip {sources.length + 1}
            </button>
            <button
              type="button"
              onClick={addDemoClip}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] transition-colors duration-150 hover:border-[var(--studio-muted)] whitespace-nowrap shrink-0"
              title="Append a sample clip right away to test multi-video combine and drag-reordering"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
              Sample Clip {sources.length + 1}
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
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs font-medium text-[var(--studio-muted)] transition-colors duration-150 hover:text-[var(--studio-text)] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Combined Clips Hairline Strip (only shown when 2+ clips are combined) */}
        {multiClips && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--studio-border)] pt-3 text-xs">
            <span className="font-medium text-[var(--studio-muted)]">Combined clips</span>
            {sources.map((src) => (
              <div key={src.id} className="inline-flex items-center gap-1.5 font-mono">
                <button
                  type="button"
                  onClick={() => seekTo(0, src.id)}
                  className={`inline-flex items-center gap-1.5 border-b pb-0.5 transition-colors ${
                    src.id === activeSrcIdx
                      ? 'border-[var(--studio-accent)] text-[var(--studio-text-strong)] font-semibold'
                      : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                  }`}
                >
                  <span className="text-[var(--studio-accent)]">V{src.id}</span>
                  <span>{src.filename}</span>
                  <span className="tabular-nums opacity-75">
                    {formatTimeShort(src.duration)} · {src.width}×{src.height}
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
            <span className="ml-auto font-sans text-[11px] text-[var(--studio-muted)]">
              Drag timeline blocks horizontally to reorder clips
            </span>
          </div>
        )}
      </div>

      {/* Simulated mpv Window Stage (single-elevation focal surface) */}
      <div className="flex justify-center">
        <div
          ref={stageRef}
          style={{
            width: winPreset.id === 'hd' ? '100%' : `${winPreset.w}px`,
            maxWidth: '100%',
            aspectRatio: `${winPreset.w} / ${winPreset.h}`,
          }}
          className="relative overflow-hidden rounded-lg border border-[var(--studio-border)] bg-[#080A0F] select-none shadow-sm"
        >
          {(() => {
            const dockedTop = L.panelY + L.dockH / 2 < L.canvasH / 2;
            const overlapPct =
              editorActive && avoidOverlap
                ? dockedTop
                  ? clamp(((L.panelY + L.dockH + 4) / Math.max(1, L.canvasH)) * 100, 0, 65)
                  : clamp(((L.canvasH - Math.max(0, L.panelY - 4)) / Math.max(1, L.canvasH)) * 100, 0, 65)
                : 0;
            return (
              <div className="flex h-full w-full flex-col">
                {dockedTop && overlapPct > 0 && (
                  <div
                    style={{ height: `${overlapPct}%` }}
                    className="w-full shrink-0 transition-[height] duration-150 ease-out"
                  />
                )}
                <div
                  style={{ height: `${100 - overlapPct}%` }}
                  className="relative w-full bg-black transition-[height] duration-150 ease-out"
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
                      className="h-full w-full block object-contain"
                    />
                  )}
                </div>
              </div>
            );
          })()}

          {/* Persistent Responsive Export Status Badge (when dock is closed) */}
          {!editorActive && exportBadge && (
            <svg
              viewBox={`0 0 ${L.canvasW} ${L.canvasH}`}
              shapeRendering="geometricPrecision"
              textRendering="geometricPrecision"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <g>
                <rect
                  x={badgeX}
                  y={badgeY}
                  width={badgeW}
                  height={badgeH}
                  rx={4}
                  fill={palette.osdPanelBg}
                  fillOpacity={0.95}
                  stroke={
                    exportBadge.status === 'success'
                      ? palette.osdSuccess
                      : exportBadge.status === 'error'
                      ? palette.osdDanger
                      : palette.osdAccent
                  }
                  strokeWidth={1}
                />
                <text
                  x={badgeX + badgeW / 2}
                  y={badgeY + badgeH / 2 + Math.max(9, btnFs) * 0.35}
                  textAnchor="middle"
                  fill={
                    exportBadge.status === 'success'
                      ? palette.osdSuccess
                      : exportBadge.status === 'error'
                      ? palette.osdDanger
                      : palette.osdAccent
                  }
                  fontSize={Math.max(9, btnFs)}
                  fontWeight={700}
                  fontFamily={OSD_MONO_FONT}
                >
                  {truncateEllipsisPx(exportBadge.message, badgeW - 16, Math.max(9, btnFs))}
                </text>
              </g>
            </svg>
          )}

          {/* Responsive Aspect-Correct mp.assdraw OSD Overlay */}
          {editorActive && (
            <svg
              viewBox={`0 0 ${L.canvasW} ${L.canvasH}`}
              shapeRendering="geometricPrecision"
              textRendering="geometricPrecision"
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
                    stroke={palette.osdDanger}
                    strokeOpacity={0.62}
                    strokeWidth="2"
                  />
                </pattern>
                <clipPath id="rulerClip">
                  <rect x={L.trackX} y={L.rulerY} width={L.trackW} height={L.rulerH} />
                </clipPath>
                <clipPath id="timelineClip">
                  <rect x={L.trackX} y={L.timelineY} width={L.trackW} height={L.timelineH} rx={4} />
                </clipPath>
              </defs>

              {/* Outer Dock Panel */}
              <rect
                x={L.panelX}
                y={L.panelY}
                width={L.panelW}
                height={L.dockH}
                rx={8}
                fill={palette.osdPanelBg}
                fillOpacity={palette.isLight ? 0.96 : 0.93}
                stroke={palette.osdPanelBorder}
                strokeWidth={1.2}
              />

              {/* Zone 1: Header Zone (Drag Grip + Left Info + Fixed Right Summary + 1px Divider) */}
              {L.trackX - L.panelX >= 10 &&
                (() => {
                  const gx = L.panelX + Math.floor((L.trackX - L.panelX) / 2) - 2;
                  return [-1, 0, 1].map((di) => (
                    <g key={`grip-${di}`} className="pointer-events-none">
                      <rect
                        x={gx}
                        y={infoY + di * 4 - 1}
                        width={2}
                        height={2}
                        fill={palette.osdTextMuted}
                        fillOpacity={0.6}
                      />
                      <rect
                        x={gx + 3}
                        y={infoY + di * 4 - 1}
                        width={2}
                        height={2}
                        fill={palette.osdTextMuted}
                        fillOpacity={0.6}
                      />
                    </g>
                  ));
                })()}
              <text
                x={L.trackX}
                y={infoY + infoFs * 0.34}
                fill={palette.osdText}
                fontSize={infoFs}
                fontWeight={700}
                fontFamily={OSD_MONO_FONT}
                className="pointer-events-none"
              >
                {infoLeftText}
              </text>
              <text
                x={L.trackX + L.trackW}
                y={infoY + headerRightFs * 0.34}
                textAnchor="end"
                fill={palette.osdText}
                fillOpacity={0.62}
                fontSize={headerRightFs}
                fontFamily={OSD_MONO_FONT}
                className="pointer-events-none"
              >
                {infoRightText}
              </text>
              <rect
                x={L.panelX}
                y={L.panelY}
                width={L.panelW}
                height={Math.max(18, L.rulerY - L.panelY)}
                fill="transparent"
                className={dragging?.kind === 'movePanel' ? 'cursor-grabbing' : 'cursor-grab'}
              />
              <line
                x1={L.trackX}
                y1={L.rowInfoY + L.infoH - 1}
                x2={L.trackX + L.trackW}
                y2={L.rowInfoY + L.infoH - 1}
                stroke={palette.osdPanelBorder}
                strokeOpacity={0.75}
                strokeWidth={1}
              />

              {/* Zone 2: Ruler Zone (8-12 ticks, zoom-aware timestamps, 2px tick marks at bottom) */}
              <rect
                x={L.trackX}
                y={L.rulerY}
                width={L.trackW}
                height={L.rulerH}
                fill="transparent"
                className="cursor-ew-resize"
              />
              <g clipPath="url(#rulerClip)" className="pointer-events-none">
                {(() => {
                  const { vs, visDur } = getViewWindow(dispDur);
                  if (dispDur <= 0 || visDur <= 0) return null;
                  const ticks = L.ticks;
                  const rulerFs = Math.max(8, L.fontSz - 8);
                  const labelCy = L.rulerY + Math.max(2, Math.floor((L.rulerH - 3) / 2));
                  return Array.from({ length: ticks + 1 }).map((_, i) => {
                    const frac = i / ticks;
                    const tx = L.trackX + frac * L.trackW;
                    const anchor = i === 0 ? 'start' : i === ticks ? 'end' : 'middle';
                    const lbl = formatZoomTick(vs + frac * visDur, visDur);
                    return (
                      <g key={i}>
                        <line
                          x1={tx}
                          y1={L.rulerY + L.rulerH - 2}
                          x2={tx}
                          y2={L.rulerY + L.rulerH}
                          stroke={palette.osdText}
                          strokeOpacity={0.62}
                          strokeWidth={1}
                        />
                        <text
                          x={tx}
                          y={labelCy + rulerFs * 0.34}
                          textAnchor={anchor}
                          fill={palette.osdText}
                          fillOpacity={0.62}
                          fontSize={rulerFs}
                          fontFamily={OSD_MONO_FONT}
                        >
                          {lbl}
                        </text>
                      </g>
                    );
                  });
                })()}
              </g>

              {/* Zone 3: Timeline Zone (4px rounded, 1px border, all children clipped) */}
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

              <g clipPath="url(#timelineClip)">
                {(() => {
                  const { vs, ve, visDur } = getViewWindow(dispDur);
                  const isReordering = dragging?.kind === 'reorder';
                  const draggedIdx = isReordering ? dragging.secIdx : -1;
                  const blkFs = Math.max(8, L.fontSz - 8);
                  const kfH = Math.max(4, Math.floor(L.timelineH * 0.25));
                  const kfY = L.timelineY + L.timelineH - kfH;

                  const visBlocks: Array<{
                    sl: (typeof slots)[number];
                    sx: number;
                    ex: number;
                    sw: number;
                  }> = [];
                  let prevEndX = L.trackX;
                  for (const sl of slots) {
                    if (sl.slotEnd > vs - 0.0001 && sl.slotStart < ve + 0.0001) {
                      const rawSx = timeToX(sl.slotStart, dispDur, true);
                      const rawEx = timeToX(sl.slotEnd, dispDur, true);
                      const csx = Math.max(L.trackX, rawSx);
                      const cex = Math.min(L.trackX + L.trackW, rawEx);
                      let sx = Math.max(prevEndX, csx);
                      let sw = Math.max(2, cex - sx);
                      if (sx + sw > L.trackX + L.trackW) {
                        sx = Math.max(prevEndX, L.trackX + L.trackW - 2);
                        sw = Math.max(2, L.trackX + L.trackW - sx);
                      }
                      prevEndX = sx + sw;
                      visBlocks.push({ sl, sx, ex: sx + sw, sw });
                    }
                  }

                  return (
                    <>
                      {/* Pass 1: Section Blocks + CUT Diagonal Hatch */}
                      {visBlocks.map(({ sl, sx, sw }) => {
                        const sec = sl.sec;
                        const idx = sl.idx;
                        const isActive = idx === safeActiveIdx;
                        const isDragged = isReordering && idx === draggedIdx;

                        let fill = palette.osdSegNormal;
                        if (sec.excluded) fill = palette.osdSegExcluded;
                        else if (sec.speed > 1.005) fill = palette.osdSegFast;
                        else if (sec.speed < 0.995) fill = palette.osdSegSlow;

                        const r = Math.min(2, Math.floor(sw / 2));

                        return (
                          <g key={`blk-${sec.id}`}>
                            <rect
                              x={sx}
                              y={L.timelineY + 1}
                              width={sw}
                              height={L.timelineH - 2}
                              rx={r}
                              fill={fill}
                              fillOpacity={isDragged ? 0.45 : 0.9}
                              stroke={isActive ? palette.osdActiveBorder : palette.osdPanelBg}
                              strokeWidth={isActive ? 2 : 1}
                              className={isReordering ? 'cursor-grabbing' : 'cursor-grab'}
                            />
                            {sec.excluded && (
                              <rect
                                x={sx}
                                y={L.timelineY + 1}
                                width={sw}
                                height={L.timelineH - 2}
                                rx={r}
                                fill="url(#excludedHatch)"
                                className="pointer-events-none"
                              />
                            )}
                          </g>
                        );
                      })}

                      {/* Pass 2: Keyframe Ticks (2px wide, bottom 25%, BEHIND block labels) */}
                      <g className="pointer-events-none">
                        {visBlocks.map(({ sl, sx, sw }) => {
                          const sObj = sources[(sl.srcIdx ?? 1) - 1] ?? currentSource;
                          const kfs = sObj.keyframes;
                          return kfs.map((kf, ki) => {
                            if (kf < sl.sec.startTime || kf > sl.sec.endTime) return null;
                            const tlKf = sl.slotStart + (kf - sl.sec.startTime);
                            if (tlKf < vs || tlKf > ve) return null;
                            const kx = timeToX(tlKf, dispDur, true);
                            if (kx < sx || kx > sx + sw) return null;
                            return (
                              <rect
                                key={`kf-${sl.idx}-${ki}`}
                                x={kx - 1}
                                y={kfY}
                                width={2}
                                height={kfH}
                                fill={palette.osdKeyframe}
                                fillOpacity={0.75}
                              />
                            );
                          });
                        })}
                      </g>

                      {/* Pass 3: Section Block Labels */}
                      <g className="pointer-events-none">
                        {visBlocks.map(({ sl, sx, sw }) => {
                          const sec = sl.sec;
                          const idx = sl.idx;
                          const cy = L.timelineY + L.timelineH / 2;
                          const lineOffset = Math.max(6, Math.floor(blkFs * 0.68));
                          const badge = sec.excluded ? 'CUT' : formatSpeed(sec.speed);

                          if (sw >= 70) {
                            const l1 = truncateEllipsisPx(`#${idx + 1} ${badge}`, sw - 6, blkFs);
                            const l2 = truncateEllipsisPx(
                              formatTime((sec.endTime - sec.startTime) / sec.speed, true),
                              sw - 6,
                              blkFs
                            );
                            return (
                              <g key={`lbl-${sec.id}`}>
                                <text
                                  x={sx + sw / 2}
                                  y={cy - lineOffset + blkFs * 0.34}
                                  textAnchor="middle"
                                  fill={palette.osdText}
                                  fillOpacity={0.94}
                                  fontSize={blkFs}
                                  fontWeight={700}
                                  fontFamily={OSD_MONO_FONT}
                                >
                                  {l1}
                                </text>
                                <text
                                  x={sx + sw / 2}
                                  y={cy + lineOffset + blkFs * 0.34}
                                  textAnchor="middle"
                                  fill={palette.osdText}
                                  fillOpacity={0.94}
                                  fontSize={blkFs}
                                  fontFamily={OSD_MONO_FONT}
                                >
                                  {l2}
                                </text>
                              </g>
                            );
                          }
                          if (sw >= 16) {
                            return (
                              <text
                                key={`lbl-${sec.id}`}
                                x={sx + sw / 2}
                                y={cy + blkFs * 0.34}
                                textAnchor="middle"
                                fill={palette.osdText}
                                fillOpacity={0.94}
                                fontSize={blkFs}
                                fontWeight={700}
                                fontFamily={OSD_MONO_FONT}
                              >
                                {`#${idx + 1}`}
                              </text>
                            );
                          }
                          return null;
                        })}
                      </g>

                      {/* Zoom viewport scrollbar along top inside edge when zoomed */}
                      {tlZoom > 1.01 && dispDur > 0 && (
                        <rect
                          x={L.trackX + clamp(vs / dispDur, 0, 1) * L.trackW}
                          y={L.timelineY + 1}
                          width={Math.max(12, clamp(visDur / dispDur, 0, 1) * L.trackW)}
                          height={2.5}
                          rx={1}
                          fill={palette.osdAccent}
                          fillOpacity={0.85}
                          className="pointer-events-none"
                        />
                      )}

                      {/* Drag-to-Reorder drop insertion indicator */}
                      {isReordering && dragging.kind === 'reorder' && slots[dragging.dropIdx] && (
                        <g className="pointer-events-none">
                          {(() => {
                            const targetSl = slots[dragging.dropIdx];
                            const dropX =
                              dragging.dropIdx > dragging.secIdx
                                ? timeToX(targetSl.slotEnd, dispDur)
                                : timeToX(targetSl.slotStart, dispDur);
                            return (
                              <rect
                                x={dropX - 2}
                                y={L.timelineY}
                                width={4}
                                height={L.timelineH}
                                rx={1}
                                fill={palette.osdAccent}
                                stroke={palette.osdActiveBorder}
                                strokeWidth={1}
                              />
                            );
                          })()}
                        </g>
                      )}
                    </>
                  );
                })()}
              </g>

              {/* Playhead: 5px radius cap in Ruler + 2px vertical line through Timeline */}
              {dispDur > 0 &&
                (() => {
                  const { vs, ve } = getViewWindow(dispDur);
                  const tlPos = sourceToTimeline(timePos, safeActiveIdx);
                  if (tlPos < vs - 0.001 || tlPos > ve + 0.001) return null;
                  const px = timeToX(tlPos, dispDur);
                  return (
                    <g className="pointer-events-none">
                      <circle
                        cx={px}
                        cy={L.rulerY + 5}
                        r={5}
                        fill={palette.osdPlayhead}
                        clipPath="url(#rulerClip)"
                      />
                      <line
                        x1={px}
                        y1={L.rulerY + 5}
                        x2={px}
                        y2={L.timelineY + L.timelineH}
                        stroke={palette.osdPlayhead}
                        strokeWidth={2}
                      />
                    </g>
                  );
                })()}

                    {/* Hover Timestamp Tooltip (flips below dock when docked at top) */}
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
                            dragging?.kind === 'reorder'
                              ? `Drop #${dragging.secIdx + 1} -> Pos #${dragging.dropIdx + 1}`
                              : `${formatTime(hoverInfo.time, true)}${
                                  hoverInfo.snapped ? ' [KF]' : ''
                                }${
                                  hoverInfo.secNum
                                    ? ` · ${multiClips ? `V${hoverInfo.srcIdx} ` : ''}#${hoverInfo.secNum}`
                                    : ''
                                }`;
                          const tipFs = L.tier === 'mini' ? 10 : 12;
                          const tw = Math.min(
                            L.trackW,
                            Math.max(122, Math.round(text.length * tipFs * 0.62 + 16))
                          );
                          const th = L.tier === 'mini' ? 20 : 22;
                          const tx = clamp(
                            hoverInfo.x - tw / 2,
                            L.trackX,
                            L.trackX + L.trackW - tw
                          );
                          const rawTy = L.panelY - th - 4;
                          const ty =
                            rawTy >= 4
                              ? rawTy
                              : Math.min(L.canvasH - th - 4, L.panelY + L.dockH + 4);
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
                                fontFamily={OSD_MONO_FONT}
                              >
                                {text}
                              </text>
                            </>
                          );
                        })()}
                      </g>
                    )}

              {/* Fixed 2-Row Grid Action Bar */}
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

              {/* Zone 5: Status Badge Zone (own row below action bar, bottom-right) */}
              {L.hasStatus && exportBadge && (
                <g className="pointer-events-none">
                  {(() => {
                    const stW = Math.min(Math.max(220, L.btnW * 2 + L.btnGap), L.trackW);
                    const stX = L.trackX + L.trackW - stW;
                    const stY = L.statusY;
                    const stH = L.btnH;
                    const stCol =
                      exportBadge.status === 'success'
                        ? palette.osdSuccess
                        : exportBadge.status === 'error'
                        ? palette.osdDanger
                        : palette.osdAccent;
                    return (
                      <>
                        <rect
                          x={stX}
                          y={stY}
                          width={stW}
                          height={stH}
                          rx={4}
                          fill={palette.osdPanelBg}
                          stroke={stCol}
                          strokeWidth={1}
                        />
                        <text
                          x={stX + stW - 8}
                          y={stY + stH / 2 + btnFs * 0.34}
                          textAnchor="end"
                          fill={stCol}
                          fillOpacity={0.94}
                          fontSize={btnFs}
                          fontWeight={700}
                          fontFamily={OSD_MONO_FONT}
                        >
                          {truncateEllipsisPx(exportBadge.message, stW - 16, btnFs)}
                        </text>
                      </>
                    );
                  })()}
                </g>
              )}

              {/* In-OSD Responsive Help & Reference Modal */}
              {helpOpen && (
                <OsdHelpModal
                  canvasW={L.canvasW}
                  canvasH={L.canvasH}
                  config={config}
                  palette={palette}
                  keyframesCount={totalKeyframesCount}
                  sourcesCount={sources.length}
                  tlZoom={tlZoom}
                  undoCount={undoStackRef.current.length}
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
              <h2 className="font-display text-sm font-semibold text-[var(--studio-text-strong)]">
                Generated FFmpeg Export Command
              </h2>
              <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                Mode:{' '}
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
                Output:{' '}
                <span className="font-mono tabular-nums text-[var(--studio-text-strong)]">
                  {formatTime(exportPlan.estimatedDuration, true)}
                </span>
                {exportPlan.targetVideoKbps && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-[var(--studio-accent)]">
                      ~{exportPlan.targetVideoKbps} kbps ({config.targetSizeMb}MB cap)
                    </span>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2 text-xs font-medium text-[var(--studio-text)] transition-colors hover:bg-[var(--studio-surface-2)] whitespace-nowrap shrink-0"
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

          <div className="flex-1 divide-y divide-[var(--studio-border)]">
            <pre className="overflow-x-auto bg-[var(--studio-stage)] p-5 font-mono text-xs leading-relaxed text-[var(--studio-text)] whitespace-pre-wrap break-all">
              {exportPlan.commandString}
            </pre>

            {exportPlan.filterComplex && (
              <div className="p-5 space-y-2">
                <div className="text-xs font-medium text-[var(--studio-muted)]">
                  Filtergraph stages (-filter_complex)
                </div>
                <div className="font-mono text-xs leading-relaxed text-[var(--studio-subtle)] space-y-1.5">
                  {exportPlan.filterComplex.split(';').map((stage, idx) => (
                    <div key={idx} className="break-all">
                      <span className="mr-2.5 select-none tabular-nums text-[var(--studio-muted)] opacity-60">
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
          <div className="border-b border-[var(--studio-border)] px-5 py-3.5">
            <h2 className="font-display text-sm font-semibold text-[var(--studio-text-strong)]">
              Timeline Sections
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Drag blocks on the timeline or use arrows to arrange playback &amp; export order
            </p>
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
                        {formatTime(sec.startTime, true)}–{formatTime(sec.endTime, true)}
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
  variant?: 'default' | 'primary' | 'danger' | 'dangerSoft' | 'success';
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

  let fill = palette.osdPanelBg;
  let stroke = palette.osdSegExcluded;
  let strokeW = 1;
  let textFill = palette.osdText;
  let textOpacity = 0.94;
  let isBold = false;

  if (disabled) {
    fill = palette.osdSegExcluded;
    strokeW = 0;
    textFill = palette.osdText;
    textOpacity = 0.5;
  } else if (variant === 'primary') {
    fill = hovered ? palette.osdAccentHover : palette.osdAccent;
    strokeW = 0;
    textFill = palette.osdPanelBg;
    textOpacity = 0.94;
    isBold = true;
  } else if (active) {
    fill = palette.osdAccent;
    strokeW = 0;
    textFill = palette.osdPanelBg;
    textOpacity = 0.94;
  } else if (hovered) {
    fill = palette.osdPanelBg;
    stroke = palette.osdAccent;
    strokeW = 1;
    textFill = palette.osdText;
    textOpacity = 0.94;
  }

  const clippedLabel = truncateEllipsisPx(label, Math.max(12, w - 8), fontSize);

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
        stroke={strokeW > 0 ? stroke : 'none'}
        strokeWidth={strokeW}
      />
      <text
        x={x + w / 2}
        y={y + h / 2 + fontSize * 0.34}
        textAnchor="middle"
        fill={textFill}
        fillOpacity={textOpacity}
        fontSize={fontSize}
        fontWeight={isBold ? 700 : 500}
        fontFamily={OSD_MONO_FONT}
        className="pointer-events-none"
      >
        {clippedLabel}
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
  tlZoom: number;
  undoCount: number;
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
  tlZoom,
  undoCount,
  helpTab,
  onSelectTab,
  onCycleTheme,
  onClose,
}: OsdHelpModalProps) {
  const padOuter = canvasW < 480 ? 8 : canvasW < 720 ? 12 : 18;
  let mw = Math.min(900, Math.max(160, canvasW - padOuter * 2));
  let mh = Math.min(498, Math.max(120, canvasH - padOuter * 2));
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
    [`${config.helpKey} / ? / F1`, 'Open or close help (1/2/Tab tabs)'],
    [`${config.themeKey} / ${config.avoidOverlapKey} / ${config.osdPosKey}`, 'Theme / No-Overlap / Dock Top-Bottom'],
    ['SPACE / LEFT / RIGHT', 'Play-Pause / -1f +1f frame step'],
    ['Shift / Ctrl + LEFT/RIGHT', 'Precision step +-1ms / +-10ms'],
    [`UP / DOWN · ${config.moveLeftKey}`, 'Select section / Move left-right'],
    [`${config.setStartKey} / ${config.setEndKey} · ${config.splitKey}`, 'Set In / Out / Split at playhead'],
    [`${config.deleteKey} / Shift+${config.deleteKey}`, 'Cut-Drop / Force Ripple Delete'],
    [`${config.rippleKey} / Ctrl+z / Ctrl+y`, 'Ripple mode / Undo / Redo'],
    ['= / - / 0 / Alt+Wheel', 'Zoom timeline in, out, reset 1.0x'],
    [`${config.joinKey} / ${config.speedKey}`, '+Combine video / Type speed (0-9,.)'],
    ['a / m / l', 'Audio track / Mute / Loop section'],
    [`k / ${config.exportModeKey}`, 'Keyframe Snap / Cycle Export mode'],
    [`${config.sizePresetKey} / ${config.subtitleKey}`, 'Size cap (MB) / Subs (drop/keep/burn)'],
    [`ENTER / ${config.previewExportKey}`, 'Export video / Preview in ffplay'],
    [config.saveConfKey, 'Save settings to trimmer.conf'],
  ];

  const binMode = config.autoResolvePortableBins ? 'Portable' : 'PATH';
  const outDesc = config.outputDir.trim()
    ? config.outputDir.trim()
    : `Source folder (*${config.outputSuffix})`;
  const outFmtDesc = config.outputFormat.trim()
    ? config.outputFormat.trim()
    : `source / ${config.fallbackFormat}`;
  const isVaapi = config.videoEncoder.includes('vaapi');
  const qStr = isVaapi
    ? `QP ${config.vaapiQp}`
    : `CRF ${config.videoCrf} · ${config.videoPreset}`;
  const capStr = config.targetSizeMb > 0 ? `${config.targetSizeMb} MB cap` : 'Unlimited (CRF/QP)';
  const behStr = `Ripple:${config.rippleMode ? 'ON' : 'OFF'} · Dock:${config.osdPosition === 'top' ? 'Top' : 'Bot'} · Zoom:${tlZoom.toFixed(1)}x`;

  const guideEntries: Array<
    { heading: string } | { label: string; text: string }
  > = [
    { heading: 'Mouse & Drag Handles' },
    { label: 'Header Bar', text: 'Drag top header bar to reposition OSD' },
    { label: 'Wheel / Alt', text: 'Seek 1.0s · Shift=1f · Ctrl=1ms · Alt=Zoom' },
    { label: 'Block / Edge', text: 'Drag body to reorder · Edge to trim' },
    { heading: 'Hidden Config Options (trimmer.conf)' },
    { label: 'Export / Size', text: `${config.exportMode} · ${capStr} · ${outFmtDesc}` },
    { label: 'Video Encode', text: `${config.videoEncoder} · ${qStr}` },
    { label: 'Audio / Subs', text: `${config.audioEncoder} @ ${config.audioBitrate} · Subs: ${config.subtitleMode}` },
    { label: 'Precision/UI', text: `Min 0.001s · Snap ${config.snapThresholdSec.toFixed(2)}s · Scale ${config.uiScale.toFixed(1)}x` },
    { label: 'Active Modes', text: behStr },
    { heading: 'Environment & Paths' },
    { label: 'Live Preview', text: `SkipCuts:${config.skipExcludedInPreview ? 'ON' : 'OFF'} · NoOvlp:${config.avoidVideoOverlap ? 'ON' : 'OFF'} · ${undoCount} Undo` },
    { label: 'ffmpeg / Clips', text: `${binMode} · ${sourcesCount} clip(s) loaded` },
    { label: 'ffprobe/play', text: `${binMode} · ${keyframesCount} keyframes loaded` },
    { label: 'Output', text: outDesc },
  ];

  const renderShortcuts = (x: number, y: number, w: number, h: number, showHeading: boolean) => {
    let curY = y;
    let availH = h;
    const headH = showHeading ? Math.max(18, Math.min(24, Math.floor(h * 0.08))) : 0;
    if (showHeading) {
      curY += headH + 2;
      availH = Math.max(40, h - headH - 2);
    }
    const rowH = availH / shortcuts.length;
    const fs = clamp(Math.floor(rowH * 0.54), 9, 13);
    const keyFs = clamp(fs - 1, 9, 12);
    const keyW = clamp(Math.floor(w * 0.34), 76, 136);
    const keyMaxChars = Math.max(8, Math.floor((keyW - 4) / (keyFs * 0.58)));
    const descX = x + keyW + 10;
    const descMaxChars = Math.max(12, Math.floor((w - keyW - 14) / (fs * 0.58)));

    return (
      <g>
        {showHeading && (
          <text
            x={x}
            y={y + headH / 2 + 4}
            fill={palette.osdAccent}
            fontSize={clamp(Math.floor(headH * 0.62), 11, 13)}
            fontWeight={700}
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            Shortcuts &amp; Precision Keys
          </text>
        )}
        {shortcuts.map(([k, desc], idx) => {
          const ry = curY + idx * rowH;
          const cy = ry + rowH / 2;
          return (
            <g key={k}>
              {idx > 0 && (
                <line
                  x1={x}
                  y1={ry}
                  x2={x + w}
                  y2={ry}
                  stroke={palette.osdPanelBorder}
                  strokeOpacity={0.35}
                  strokeWidth={1}
                />
              )}
              <text
                x={x}
                y={cy + keyFs * 0.35}
                fill={palette.osdAccent}
                fontSize={keyFs}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
              >
                {truncateRight(k, keyMaxChars)}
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
    const headFs = clamp(fs, 10, 13);
    const lblW = clamp(Math.floor(w * 0.3), 72, 120);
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
                    strokeOpacity={0.7}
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
          { id: 'help_tab_2', label: '2. Options & Guide', weight: 1, active: helpTab === 2, onClick: () => onSelectTab(2) },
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
    ? 'Press Esc, h, ? or click outside to close  ·  Customize all hidden options in script-opts/trimmer.conf'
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
          stroke={palette.osdPanelBorder}
          strokeWidth={1.2}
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
