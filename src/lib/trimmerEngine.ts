export type ThemeId = 'amber' | 'cyan' | 'emerald' | 'violet' | 'crimson' | 'light';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  short: string;
  isLight: boolean;
  // Web studio CSS tokens
  webBg: string;
  webStageBg: string;
  webSurface: string;
  webSurfaceAlt: string;
  webBorder: string;
  webText: string;
  webTextStrong: string;
  webTextMuted: string;
  webSubtle: string;
  // mpv OSD SVG tokens (standard #RRGGBB hex)
  osdPanelBg: string;
  osdPanelBorder: string;
  osdTrackBg: string;
  osdText: string;
  osdTextMuted: string;
  osdAccent: string;
  osdAccentHover: string;
  osdActiveText: string;
  osdSegNormal: string;
  osdSegFast: string;
  osdSegSlow: string;
  osdSegExcluded: string;
  osdActiveBorder: string;
  osdPlayhead: string;
  osdKeyframe: string;
  osdBtnBg: string;
  osdBtnHover: string;
  osdDanger: string;
  osdDangerHover: string;
  osdSuccess: string;
}

export const THEME_ORDER: ThemeId[] = [
  'amber',
  'cyan',
  'emerald',
  'violet',
  'crimson',
  'light',
];

export const THEME_PRESETS: Record<ThemeId, ThemePalette> = {
  amber: {
    id: 'amber',
    label: 'Studio Amber',
    short: 'Amb',
    isLight: false,
    webBg: '#0b0e14',
    webStageBg: '#07090d',
    webSurface: '#131822',
    webSurfaceAlt: '#1b2230',
    webBorder: '#232b38',
    webText: '#f1f5f9',
    webTextStrong: '#f8fafc',
    webTextMuted: '#94a3b8',
    webSubtle: '#cbd5e1',
    osdPanelBg: '#0E1318',
    osdPanelBorder: '#28313A',
    osdTrackBg: '#151B22',
    osdText: '#F0F3F5',
    osdTextMuted: '#949EA8',
    osdAccent: '#E59A3C',
    osdAccentHover: '#F2AE54',
    osdActiveText: '#0B0E12',
    osdSegNormal: '#3E5B7A',
    osdSegFast: '#E07B2B',
    osdSegSlow: '#2A8D9E',
    osdSegExcluded: '#22252A',
    osdActiveBorder: '#FFFFFF',
    osdPlayhead: '#EF4444',
    osdKeyframe: '#F0C64E',
    osdBtnBg: '#1D242B',
    osdBtnHover: '#2B343D',
    osdDanger: '#D64248',
    osdDangerHover: '#E6545A',
    osdSuccess: '#16A34A',
  },
  cyan: {
    id: 'cyan',
    label: 'Arctic Cyan',
    short: 'Cyn',
    isLight: false,
    webBg: '#080e16',
    webStageBg: '#05090f',
    webSurface: '#0f1824',
    webSurfaceAlt: '#172334',
    webBorder: '#1e2f44',
    webText: '#f1f5f9',
    webTextStrong: '#f8fafc',
    webTextMuted: '#8ba3b8',
    webSubtle: '#cbd5e1',
    osdPanelBg: '#0B1118',
    osdPanelBorder: '#1E2D3D',
    osdTrackBg: '#111B27',
    osdText: '#F1F5F9',
    osdTextMuted: '#8BA3B8',
    osdAccent: '#38BDF8',
    osdAccentHover: '#67D0FC',
    osdActiveText: '#081018',
    osdSegNormal: '#2B5B7A',
    osdSegFast: '#F59E0B',
    osdSegSlow: '#14B8A6',
    osdSegExcluded: '#1C2530',
    osdActiveBorder: '#FFFFFF',
    osdPlayhead: '#EF4444',
    osdKeyframe: '#FDE047',
    osdBtnBg: '#162230',
    osdBtnHover: '#223449',
    osdDanger: '#D64248',
    osdDangerHover: '#E6545A',
    osdSuccess: '#16A34A',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Cut',
    short: 'Emr',
    isLight: false,
    webBg: '#08100c',
    webStageBg: '#050a07',
    webSurface: '#101a14',
    webSurfaceAlt: '#18261d',
    webBorder: '#233529',
    webText: '#ecfdf5',
    webTextStrong: '#f7fef9',
    webTextMuted: '#86a898',
    webSubtle: '#bbf7d0',
    osdPanelBg: '#0B1410',
    osdPanelBorder: '#1F352B',
    osdTrackBg: '#111F19',
    osdText: '#ECFDF5',
    osdTextMuted: '#86A898',
    osdAccent: '#22C55E',
    osdAccentHover: '#4ADE80',
    osdActiveText: '#05140B',
    osdSegNormal: '#2D5F4E',
    osdSegFast: '#EAB308',
    osdSegSlow: '#0EA5E9',
    osdSegExcluded: '#1B2621',
    osdActiveBorder: '#FFFFFF',
    osdPlayhead: '#EF4444',
    osdKeyframe: '#FACC15',
    osdBtnBg: '#16261F',
    osdBtnHover: '#233A30',
    osdDanger: '#D64248',
    osdDangerHover: '#E6545A',
    osdSuccess: '#16A34A',
  },
  violet: {
    id: 'violet',
    label: 'Ultraviolet',
    short: 'Vio',
    isLight: false,
    webBg: '#0f0a16',
    webStageBg: '#09060e',
    webSurface: '#181124',
    webSurfaceAlt: '#231834',
    webBorder: '#312246',
    webText: '#f5f3ff',
    webTextStrong: '#faf8ff',
    webTextMuted: '#a399ba',
    webSubtle: '#ddd6fe',
    osdPanelBg: '#110E1A',
    osdPanelBorder: '#2E2542',
    osdTrackBg: '#191426',
    osdText: '#F5F3FF',
    osdTextMuted: '#A399BA',
    osdAccent: '#A855F7',
    osdAccentHover: '#C084FC',
    osdActiveText: '#0E0918',
    osdSegNormal: '#4C3B78',
    osdSegFast: '#EC4899',
    osdSegSlow: '#2DD4BF',
    osdSegExcluded: '#221D30',
    osdActiveBorder: '#FFFFFF',
    osdPlayhead: '#FB7185',
    osdKeyframe: '#FDE047',
    osdBtnBg: '#211B33',
    osdBtnHover: '#31284B',
    osdDanger: '#D64248',
    osdDangerHover: '#E6545A',
    osdSuccess: '#16A34A',
  },
  crimson: {
    id: 'crimson',
    label: 'Cinema Rose',
    short: 'Crm',
    isLight: false,
    webBg: '#120b10',
    webStageBg: '#0b0609',
    webSurface: '#1c1218',
    webSurfaceAlt: '#291a23',
    webBorder: '#3a2430',
    webText: '#fff1f2',
    webTextStrong: '#fff8f9',
    webTextMuted: '#b296a0',
    webSubtle: '#fecdd3',
    osdPanelBg: '#140D10',
    osdPanelBorder: '#38222B',
    osdTrackBg: '#1D1317',
    osdText: '#FFF1F2',
    osdTextMuted: '#B296A0',
    osdAccent: '#F43F5E',
    osdAccentHover: '#FB7185',
    osdActiveText: '#FFFFFF',
    osdSegNormal: '#4B5563',
    osdSegFast: '#F59E0B',
    osdSegSlow: '#38BDF8',
    osdSegExcluded: '#261B1F',
    osdActiveBorder: '#FFFFFF',
    osdPlayhead: '#FACC15',
    osdKeyframe: '#38BDF8',
    osdBtnBg: '#24171D',
    osdBtnHover: '#36222B',
    osdDanger: '#B91C1C',
    osdDangerHover: '#DC2626',
    osdSuccess: '#16A34A',
  },
  light: {
    id: 'light',
    label: 'Daylight Paper',
    short: 'Lgt',
    isLight: true,
    webBg: '#f1f5f9',
    webStageBg: '#e2e8f0',
    webSurface: '#ffffff',
    webSurfaceAlt: '#f8fafc',
    webBorder: '#cbd5e1',
    webText: '#0f172a',
    webTextStrong: '#020617',
    webTextMuted: '#475569',
    webSubtle: '#334155',
    osdPanelBg: '#F1F5F9',
    osdPanelBorder: '#CBD5E1',
    osdTrackBg: '#E2E8F0',
    osdText: '#0F172A',
    osdTextMuted: '#475569',
    osdAccent: '#2563EB',
    osdAccentHover: '#3B82F6',
    osdActiveText: '#FFFFFF',
    osdSegNormal: '#93C5FD',
    osdSegFast: '#FB923C',
    osdSegSlow: '#5EEAD4',
    osdSegExcluded: '#CBD5E1',
    osdActiveBorder: '#0F172A',
    osdPlayhead: '#DC2626',
    osdKeyframe: '#D97706',
    osdBtnBg: '#FFFFFF',
    osdBtnHover: '#E2E8F0',
    osdDanger: '#DC2626',
    osdDangerHover: '#EF4444',
    osdSuccess: '#16A34A',
  },
};

export type VideoEncoderId =
  | 'libx264'
  | 'libx265'
  | 'h264_nvenc'
  | 'hevc_nvenc'
  | 'h264_qsv'
  | 'hevc_qsv'
  | 'h264_amf'
  | 'hevc_amf'
  | 'h264_videotoolbox'
  | 'hevc_videotoolbox'
  | 'h264_vaapi'
  | 'hevc_vaapi';

export type SubtitleMode = 'drop' | 'keep' | 'burn';
export type OsdDockPosition = 'bottom' | 'top';

export const TARGET_SIZE_PRESETS = [0, 8, 10, 25, 50, 100] as const;

export interface TrimmerConfig {
  toggleKey: string;
  splitKey: string;
  setStartKey: string;
  setEndKey: string;
  deleteKey: string;
  joinKey: string;
  moveLeftKey: string;
  moveRightKey: string;
  previewExportKey: string;
  speedKey: string;
  helpKey: string;
  themeKey: string;
  avoidOverlapKey: string;
  rippleKey: string;
  exportModeKey: string;
  osdPosKey: string;
  sizePresetKey: string;
  subtitleKey: string;
  saveConfKey: string;
  minSpeed: number;
  maxSpeed: number;
  snapToKeyframes: boolean;
  snapThresholdSec: number;
  skipExcludedInPreview: boolean;
  avoidVideoOverlap: boolean;
  rippleMode: boolean;
  osdPosition: OsdDockPosition;
  autoResolvePortableBins: boolean;
  previewAfterExport: boolean;
  disableDblclickFullscreen: boolean;
  uiScale: number;
  fontName: string;
  debugLayout: boolean;
  theme: ThemeId;
  outputDir: string;
  outputSuffix: string;
  outputFormat: string;
  fallbackFormat: string;
  exportMode: 'auto' | 'copy' | 'reencode';
  subtitleMode: SubtitleMode;
  targetSizeMb: number;
  videoEncoder: VideoEncoderId;
  videoCrf: number;
  videoPreset: string;
  vaapiDevice: string;
  vaapiQp: number;
  audioEncoder: string;
  audioBitrate: string;
}

export const DEFAULT_CONFIG: TrimmerConfig = {
  toggleKey: 'Ctrl+t',
  splitKey: 's',
  setStartKey: '[',
  setEndKey: ']',
  deleteKey: 'DEL',
  joinKey: 'j',
  moveLeftKey: 'Alt+LEFT',
  moveRightKey: 'Alt+RIGHT',
  previewExportKey: 'p',
  speedKey: 'x',
  helpKey: 'h',
  themeKey: 'c',
  avoidOverlapKey: 'o',
  rippleKey: 'r',
  exportModeKey: 'e',
  osdPosKey: 'u',
  sizePresetKey: 'g',
  subtitleKey: 'b',
  saveConfKey: 'Ctrl+s',
  minSpeed: 0.25,
  maxSpeed: 8.0,
  snapToKeyframes: true,
  snapThresholdSec: 0.75,
  skipExcludedInPreview: true,
  avoidVideoOverlap: false,
  rippleMode: false,
  osdPosition: 'bottom',
  autoResolvePortableBins: true,
  previewAfterExport: false,
  disableDblclickFullscreen: true,
  uiScale: 1.0,
  fontName: 'DejaVu Sans Mono',
  debugLayout: false,
  theme: 'amber',
  outputDir: '',
  outputSuffix: '_trimmed',
  outputFormat: '',
  fallbackFormat: 'mp4',
  exportMode: 'auto',
  subtitleMode: 'drop',
  targetSizeMb: 0,
  videoEncoder: 'libx264',
  videoCrf: 18,
  videoPreset: 'medium',
  vaapiDevice: '/dev/dri/renderD128',
  vaapiQp: 20,
  audioEncoder: 'aac',
  audioBitrate: '192k',
};

export interface AudioTrack {
  id: number;
  ffIndex: number;
  lang: string;
  title: string;
}

export interface VideoSource {
  id: number;
  filename: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  url: string | null;
  keyframes: number[];
  audioTracks: AudioTrack[];
}

export interface Section {
  id: number;
  srcIdx?: number;
  startTime: number;
  endTime: number;
  speed: number;
  excluded: boolean;
}

export interface TimelineSlot {
  idx: number;
  sec: Section;
  srcIdx: number;
  dur: number;
  slotStart: number;
  slotEnd: number;
}

export function clamp(val: number, lo: number, hi: number): number {
  if (val < lo) return lo;
  if (val > hi) return hi;
  return val;
}

export function formatTime(sec: number, showMs = false): string {
  const s = Math.max(0, sec || 0);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  let ms = Math.floor((s - Math.floor(s)) * 1000 + 0.5);
  let adjSecs = secs;
  if (ms >= 1000) {
    ms = 0;
    adjSecs += 1;
  }
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  if (hrs > 0) {
    return showMs
      ? `${pad2(hrs)}:${pad2(mins)}:${pad2(adjSecs)}.${pad3(ms)}`
      : `${pad2(hrs)}:${pad2(mins)}:${pad2(adjSecs)}`;
  }
  return showMs
    ? `${pad2(mins)}:${pad2(adjSecs)}.${pad3(ms)}`
    : `${pad2(mins)}:${pad2(adjSecs)}.${pad2(Math.floor(ms / 10))}`;
}

export function formatTimeShort(sec: number): string {
  const s = Math.max(0, sec || 0);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

export function formatSpeed(spd: number): string {
  if (Math.abs(spd - Math.round(spd * 10) / 10) < 0.005) {
    return `${spd.toFixed(1)}x`;
  }
  return `${spd.toFixed(2)}x`;
}

export function getTimelineSlots(sections: Section[]): {
  slots: TimelineSlot[];
  totalDuration: number;
} {
  let cursor = 0;
  const slots: TimelineSlot[] = sections.map((sec, idx) => {
    const dur = Math.max(0.001, sec.endTime - sec.startTime);
    const slotStart = cursor;
    const slotEnd = cursor + dur;
    cursor = slotEnd;
    return {
      idx,
      sec,
      srcIdx: sec.srcIdx ?? 1,
      dur,
      slotStart,
      slotEnd,
    };
  });
  return { slots, totalDuration: cursor };
}

export function findNearestKeyframe(
  t: number,
  keyframes: number[],
  enabled: boolean,
  thresholdSec: number
): { time: number; snapped: boolean } {
  if (!enabled || keyframes.length === 0) {
    return { time: t, snapped: false };
  }
  let best = keyframes[0];
  let bestDiff = Math.abs(best - t);
  for (let i = 1; i < keyframes.length; i++) {
    const diff = Math.abs(keyframes[i] - t);
    if (diff < bestDiff) {
      best = keyframes[i];
      bestDiff = diff;
    }
  }
  if (bestDiff <= thresholdSec) {
    return { time: best, snapped: true };
  }
  return { time: t, snapped: false };
}

const UNMUXABLE_EXTS = new Set([
  'rm', 'rmvb', 'rv', 'bik', 'bk2', 'smk', 'roq', 'nsv', 'nuv',
  'flc', 'fli', 'amv', 'thp', 'str', 'wtv', 'dvr-ms', 'dvr', 'dat',
  '264', 'h264', '265', 'hevc', 'ivf', 'm1v', 'm2v', 'mpv', 'y4m',
  'yuv', 'rgb', 'dv', 'dif', 'mjpg', 'mjpeg', 'swf',
]);

const KNOWN_MUXABLE_EXTS = new Set([
  'mp4', 'm4v', 'f4v', 'mov', '3gp', '3g2', 'mkv', 'mk3d',
  'webm', 'ogv', 'ogg', 'avi', 'divx', 'flv', 'wmv', 'asf',
  'mpg', 'mpeg', 'mpe', 'vob', 'ts', 'm2ts', 'mts', 'trp', 'tp',
  'mxf', 'nut', 'gif', 'webp', 'apng',
]);

function buildAtempoChain(speed: number): string {
  const filters: string[] = [];
  let s = speed;
  while (s > 2.0) {
    filters.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    filters.push('atempo=0.5');
    s /= 0.5;
  }
  filters.push(`atempo=${s.toFixed(4)}`);
  return filters.join(',');
}

export interface ExportPlan {
  mode: 'No Kept Sections' | 'Lossless Copy' | 'Filtergraph';
  keptCount: number;
  sourceExt: string;
  outputExt: string;
  outputPath: string;
  estimatedDuration: number;
  targetVideoKbps: number | null;
  commandString: string;
  filterComplex: string | null;
}

export function computeTargetVideoKbps(
  targetSizeMb: number,
  durationSec: number,
  includeAudio: boolean,
  audioBitrateStr: string
): number | null {
  if (!targetSizeMb || targetSizeMb <= 0 || durationSec <= 0) return null;
  const parsedAudio = parseInt(String(audioBitrateStr || '192').replace(/[^0-9]/g, ''), 10);
  const audioKbps = includeAudio ? (Number.isFinite(parsedAudio) && parsedAudio > 0 ? parsedAudio : 192) : 0;
  // Reserve ~6% container & mux overhead so target file size caps (e.g. 10MB/25MB) are safely met
  const totalKbits = targetSizeMb * 8 * 1024 * 0.94;
  const totalKbps = totalKbits / Math.max(0.5, durationSec);
  return Math.max(100, Math.floor(totalKbps - audioKbps));
}

function mapNvencPreset(preset: string): string {
  const p = preset.trim().toLowerCase();
  const map: Record<string, string> = {
    ultrafast: 'p1',
    superfast: 'p2',
    veryfast: 'p2',
    faster: 'p3',
    fast: 'p3',
    medium: 'p4',
    slow: 'p5',
    slower: 'p6',
    veryslow: 'p7',
  };
  return map[p] ?? (/^p[1-7]$/.test(p) ? p : 'p4');
}

function escapeSubtitlesPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

const MP4_FAMILY_SET = new Set(['mp4', 'm4v', 'f4v', 'mov', '3gp', '3g2']);

export function buildExportPlan(params: {
  sections: Section[];
  inputFile: string;
  sources: VideoSource[];
  activeSourceIdx: number;
  muteAudio: boolean;
  audioTracks: AudioTrack[];
  selectedAid: number;
  config: TrimmerConfig;
}): ExportPlan {
  const { sections, inputFile, sources, muteAudio, audioTracks, selectedAid, config } = params;
  const kept = sections.filter((s) => !s.excluded);
  const parts = inputFile.split('.');
  const rawExt = (parts.length > 1 ? parts[parts.length - 1] : 'mp4').toLowerCase();
  const baseName = parts.length > 1 ? parts.slice(0, -1).join('.') : inputFile;
  const explicitOut = config.outputFormat.replace(/^\./, '').trim().toLowerCase();
  const fallback = config.fallbackFormat.replace(/^\./, '').trim().toLowerCase() || 'mp4';
  const outputExt =
    explicitOut !== ''
      ? explicitOut
      : UNMUXABLE_EXTS.has(rawExt) || !KNOWN_MUXABLE_EXTS.has(rawExt)
        ? fallback
        : rawExt;

  const suffix = sources.length > 1 ? `${config.outputSuffix}_combined` : config.outputSuffix;
  const dirPrefix = config.outputDir.trim()
    ? `${config.outputDir.trim().replace(/[\\/]+$/, '')}/`
    : '';
  const outputPath = `${dirPrefix}${baseName}${suffix}.${outputExt}`;

  const estimatedDuration = kept.reduce(
    (acc, s) => acc + Math.max(0, s.endTime - s.startTime) / s.speed,
    0
  );

  if (kept.length === 0) {
    return {
      mode: 'No Kept Sections',
      keptCount: 0,
      sourceExt: rawExt,
      outputExt,
      outputPath,
      estimatedDuration: 0,
      targetVideoKbps: null,
      commandString: '# All sections are currently cut/dropped. Restore at least one section to export.',
      filterComplex: null,
    };
  }

  const uniqueSrcs = new Set(kept.map((s) => s.srcIdx ?? 1));
  const isImageFmt = outputExt === 'gif' || outputExt === 'webp' || outputExt === 'apng';
  const hasSizeLimit = config.targetSizeMb > 0 && !isImageFmt;
  const singleCopyEligible =
    config.exportMode !== 'reencode' &&
    !isImageFmt &&
    !hasSizeLimit &&
    config.subtitleMode !== 'burn' &&
    kept.length === 1 &&
    uniqueSrcs.size === 1 &&
    Math.abs(kept[0].speed - 1.0) < 0.005 &&
    !UNMUXABLE_EXTS.has(rawExt) &&
    outputExt === rawExt &&
    !muteAudio;

  const trackObj = audioTracks.find((t) => t.id === selectedAid);
  const aFfIdx = trackObj?.ffIndex ?? 0;
  const subKeepArg = MP4_FAMILY_SET.has(outputExt) ? '-map 0:s:0? -c:s mov_text' : '-map 0:s:0? -c:s copy';

  if (singleCopyEligible) {
    const s = kept[0];
    const src = sources[(s.srcIdx ?? 1) - 1] ?? sources[0];
    const subArgs = config.subtitleMode === 'keep' ? subKeepArg : '-sn';
    const cmd = [
      'ffmpeg -hide_banner -y',
      `-ss ${s.startTime.toFixed(4)}`,
      `-to ${s.endTime.toFixed(4)}`,
      `-i "${src.filename}"`,
      '-map 0:v:0?',
      muteAudio ? '-an' : `-map 0:a:${aFfIdx}?`,
      subArgs,
      '-c copy',
      '-avoid_negative_ts make_zero',
      `"${outputPath}"`,
    ].join(' ');
    return {
      mode: 'Lossless Copy',
      keptCount: kept.length,
      sourceExt: rawExt,
      outputExt,
      outputPath,
      estimatedDuration,
      targetVideoKbps: null,
      commandString: cmd,
      filterComplex: null,
    };
  }

  // Filtergraph pipeline
  const stages: string[] = [];
  const concatInputs: string[] = [];
  const targetW = sources[0]?.width ?? 1920;
  const targetH = sources[0]?.height ?? 1080;
  const includeAudio = !muteAudio && !isImageFmt;
  const isVaapi = !isImageFmt && config.videoEncoder.endsWith('_vaapi');
  const targetVideoKbps = !isImageFmt
    ? computeTargetVideoKbps(config.targetSizeMb, estimatedDuration, includeAudio, config.audioBitrate)
    : null;

  kept.forEach((s, i) => {
    const inIdx = Math.max(0, (s.srcIdx ?? 1) - 1);
    const srcObj = sources[inIdx] ?? sources[0];
    const vLbl = `v${i}`;
    const vPts = (1 / s.speed).toFixed(5);
    const burnFilter =
      config.subtitleMode === 'burn' && !isImageFmt && srcObj?.filename
        ? `subtitles='${escapeSubtitlesPath(srcObj.filename)}':si=0,`
        : '';
    const vFilter = [
      `[${inIdx}:v]${burnFilter}trim=start=${s.startTime.toFixed(4)}:end=${s.endTime.toFixed(4)}`,
      'setpts=PTS-STARTPTS',
      `setpts=${vPts}*PTS`,
      `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`,
      `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2`,
      isVaapi ? 'format=nv12,hwupload' : 'format=yuv420p',
    ].join(',') + `[${vLbl}]`;
    stages.push(vFilter);
    concatInputs.push(`[${vLbl}]`);

    if (includeAudio) {
      const aLbl = `a${i}`;
      const atempo = Math.abs(s.speed - 1.0) > 0.005 ? `,${buildAtempoChain(s.speed)}` : '';
      stages.push(
        `[${inIdx}:a:${aFfIdx}]atrim=start=${s.startTime.toFixed(4)}:end=${s.endTime.toFixed(4)},asetpts=PTS-STARTPTS${atempo},aformat=sample_rates=48000:channel_layouts=stereo[${aLbl}]`
      );
      concatInputs.push(`[${aLbl}]`);
    }
  });

  if (kept.length > 1 || includeAudio) {
    stages.push(
      `${concatInputs.join('')}concat=n=${kept.length}:v=1:a=${includeAudio ? 1 : 0}[vout]${includeAudio ? '[aout]' : ''}`
    );
  }

  const filterComplex = stages.join(';');
  const preInputArgs = isVaapi ? `-vaapi_device ${config.vaapiDevice}` : '';
  const inputsArg = sources.map((s) => `-i "${s.filename}"`).join(' ');
  const canKeepSubs =
    config.subtitleMode === 'keep' &&
    !isImageFmt &&
    kept.length === 1 &&
    uniqueSrcs.size === 1 &&
    Math.abs(kept[0].speed - 1.0) < 0.005;
  const mapSub = canKeepSubs ? ` ${subKeepArg}` : ' -sn';
  const mapOut =
    kept.length > 1 || includeAudio
      ? includeAudio
        ? `-map "[vout]" -map "[aout]"${mapSub}`
        : `-map "[vout]"${mapSub}`
      : `-map "[v0]"${mapSub}`;

  const bitrateArgs = targetVideoKbps
    ? `-b:v ${targetVideoKbps}k -maxrate ${Math.floor(targetVideoKbps * 1.5)}k -bufsize ${Math.floor(targetVideoKbps * 2)}k`
    : null;

  let encodeArgs: string;
  const enc = config.videoEncoder;
  if (isImageFmt) {
    encodeArgs = `-f ${outputExt}`;
  } else if (enc.endsWith('_vaapi')) {
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} ${bitrateArgs}`
      : `-c:v ${enc} -qp ${config.vaapiQp}`;
  } else if (enc.endsWith('_nvenc')) {
    const nvPreset = mapNvencPreset(config.videoPreset);
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} -preset ${nvPreset} -rc vbr ${bitrateArgs} -pix_fmt yuv420p`
      : `-c:v ${enc} -preset ${nvPreset} -rc vbr -cq ${config.videoCrf} -b:v 0 -pix_fmt yuv420p`;
  } else if (enc.endsWith('_qsv')) {
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} -preset ${config.videoPreset} ${bitrateArgs} -pix_fmt yuv420p`
      : `-c:v ${enc} -preset ${config.videoPreset} -global_quality ${config.videoCrf} -pix_fmt yuv420p`;
  } else if (enc.endsWith('_amf')) {
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} -rc vbr_peak ${bitrateArgs} -pix_fmt yuv420p`
      : `-c:v ${enc} -rc cqp -qp_i ${config.videoCrf} -qp_p ${config.videoCrf} -pix_fmt yuv420p`;
  } else if (enc.endsWith('_videotoolbox')) {
    const vtQ = clamp(Math.round(100 - config.videoCrf * 1.8), 25, 95);
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} ${bitrateArgs} -pix_fmt yuv420p`
      : `-c:v ${enc} -q:v ${vtQ} -pix_fmt yuv420p`;
  } else {
    encodeArgs = bitrateArgs
      ? `-c:v ${enc} ${bitrateArgs} -preset ${config.videoPreset} -pix_fmt yuv420p`
      : `-c:v ${enc} -crf ${config.videoCrf} -preset ${config.videoPreset} -pix_fmt yuv420p`;
  }

  const audioArgs = includeAudio
    ? `-c:a ${config.audioEncoder} -b:a ${config.audioBitrate}`
    : '-an';

  const commandString = [
    'ffmpeg -hide_banner -y',
    preInputArgs,
    inputsArg,
    `-filter_complex "${filterComplex}"`,
    mapOut,
    encodeArgs,
    audioArgs,
    `"${outputPath}"`,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    mode: 'Filtergraph',
    keptCount: kept.length,
    sourceExt: rawExt,
    outputExt,
    outputPath,
    estimatedDuration,
    targetVideoKbps,
    commandString,
    filterComplex,
  };
}

function luaQuote(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function applyConfigToLua(rawLua: string, config: TrimmerConfig): string {
  let out = rawLua;
  const setStr = (key: string, val: string) => {
    const re = new RegExp(`(^\\s*${key}\\s*=\\s*)"[^"]*"`, 'm');
    out = out.replace(re, `$1${luaQuote(val)}`);
  };
  const setNum = (key: string, val: number) => {
    const re = new RegExp(`(^\\s*${key}\\s*=\\s*)[0-9.]+`, 'm');
    out = out.replace(re, `$1${val}`);
  };
  const setBool = (key: string, val: boolean) => {
    const re = new RegExp(`(^\\s*${key}\\s*=\\s*)(?:true|false)`, 'm');
    out = out.replace(re, `$1${val ? 'true' : 'false'}`);
  };

  setStr('toggle_key', config.toggleKey);
  setStr('split_key', config.splitKey);
  setStr('set_start_key', config.setStartKey);
  setStr('set_end_key', config.setEndKey);
  setStr('delete_key', config.deleteKey);
  setStr('join_key', config.joinKey);
  setStr('move_left_key', config.moveLeftKey);
  setStr('move_right_key', config.moveRightKey);
  setStr('preview_export_key', config.previewExportKey);
  setStr('speed_key', config.speedKey);
  setStr('help_key', config.helpKey);
  setStr('theme_key', config.themeKey);
  setStr('avoid_overlap_key', config.avoidOverlapKey);
  setStr('ripple_key', config.rippleKey);
  setStr('export_mode_key', config.exportModeKey);
  setStr('osd_pos_key', config.osdPosKey);
  setStr('size_preset_key', config.sizePresetKey);
  setStr('subtitle_key', config.subtitleKey);
  setStr('save_conf_key', config.saveConfKey);

  setNum('min_speed', config.minSpeed);
  setNum('max_speed', config.maxSpeed);
  setBool('snap_to_keyframes', config.snapToKeyframes);
  setNum('snap_threshold_sec', config.snapThresholdSec);
  setBool('skip_excluded_in_preview', config.skipExcludedInPreview);
  setBool('avoid_video_overlap', config.avoidVideoOverlap);
  setBool('ripple_mode', config.rippleMode);
  setStr('osd_position', config.osdPosition);
  setBool('auto_resolve_portable_bins', config.autoResolvePortableBins);
  setBool('preview_after_export', config.previewAfterExport);
  setBool('disable_dblclick_fullscreen', config.disableDblclickFullscreen);

  setStr('output_dir', config.outputDir);
  setStr('output_suffix', config.outputSuffix);
  setStr('output_format', config.outputFormat);
  setStr('fallback_format', config.fallbackFormat);
  setStr('export_mode', config.exportMode);
  setStr('subtitle_mode', config.subtitleMode);
  setNum('target_size_mb', config.targetSizeMb);
  setStr('video_encoder', config.videoEncoder);
  setNum('video_crf', config.videoCrf);
  setStr('video_preset', config.videoPreset);
  setStr('vaapi_device', config.vaapiDevice);
  setNum('vaapi_qp', config.vaapiQp);
  setStr('audio_encoder', config.audioEncoder);
  setStr('audio_bitrate', config.audioBitrate);

  setStr('theme', config.theme);
  setNum('ui_scale', config.uiScale);
  setStr('font_name', config.fontName);
  setBool('debug_layout', config.debugLayout);
  return out;
}

export function generateConfFile(config: TrimmerConfig): string {
  const yn = (b: boolean) => (b ? 'yes' : 'no');
  return [
    '# mpv Trimmer Script Options',
    '# Place at: <mpv-portable>/portable_config/script-opts/trimmer.conf',
    '# (or Linux/macOS: ~/.config/mpv/script-opts/trimmer.conf)',
    '',
    '# Keybindings',
    `toggle_key=${config.toggleKey}`,
    `split_key=${config.splitKey}`,
    `set_start_key=${config.setStartKey}`,
    `set_end_key=${config.setEndKey}`,
    `delete_key=${config.deleteKey}`,
    `join_key=${config.joinKey}`,
    `move_left_key=${config.moveLeftKey}`,
    `move_right_key=${config.moveRightKey}`,
    `preview_export_key=${config.previewExportKey}`,
    `speed_key=${config.speedKey}`,
    `help_key=${config.helpKey}`,
    `theme_key=${config.themeKey}`,
    `avoid_overlap_key=${config.avoidOverlapKey}`,
    `ripple_key=${config.rippleKey}`,
    `export_mode_key=${config.exportModeKey}`,
    `osd_pos_key=${config.osdPosKey}`,
    `size_preset_key=${config.sizePresetKey}`,
    `subtitle_key=${config.subtitleKey}`,
    `save_conf_key=${config.saveConfKey}`,
    '',
    '# Speed & Timeline Behavior',
    `min_speed=${config.minSpeed}`,
    `max_speed=${config.maxSpeed}`,
    `snap_to_keyframes=${yn(config.snapToKeyframes)}`,
    `snap_threshold_sec=${config.snapThresholdSec}`,
    `skip_excluded_in_preview=${yn(config.skipExcludedInPreview)}`,
    `avoid_video_overlap=${yn(config.avoidVideoOverlap)}`,
    `ripple_mode=${yn(config.rippleMode)}`,
    `osd_position=${config.osdPosition}`,
    `auto_resolve_portable_bins=${yn(config.autoResolvePortableBins)}`,
    `preview_after_export=${yn(config.previewAfterExport)}`,
    `disable_dblclick_fullscreen=${yn(config.disableDblclickFullscreen)}`,
    '',
    '# Output & FFmpeg Encoders',
    `output_dir=${config.outputDir}`,
    `output_suffix=${config.outputSuffix}`,
    `output_format=${config.outputFormat}`,
    `fallback_format=${config.fallbackFormat}`,
    `export_mode=${config.exportMode}`,
    `subtitle_mode=${config.subtitleMode}`,
    `target_size_mb=${config.targetSizeMb}`,
    `video_encoder=${config.videoEncoder}`,
    `video_crf=${config.videoCrf}`,
    `video_preset=${config.videoPreset}`,
    `vaapi_device=${config.vaapiDevice}`,
    `vaapi_qp=${config.vaapiQp}`,
    `audio_encoder=${config.audioEncoder}`,
    `audio_bitrate=${config.audioBitrate}`,
    '',
    '# Visual Theme & Layout',
    `theme=${config.theme}`,
    `ui_scale=${config.uiScale}`,
    `font_name=${config.fontName}`,
    `debug_layout=${yn(config.debugLayout)}`,
  ].join('\n');
}
