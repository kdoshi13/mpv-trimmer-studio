export interface Section {
  id: number;
  srcIdx?: number;
  startTime: number;
  endTime: number;
  speed: number;
  excluded: boolean;
}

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
  url?: string | null;
  keyframes: number[];
  audioTracks: AudioTrack[];
}

export interface TimelineSlot {
  idx: number;
  sec: Section;
  srcIdx: number;
  slotStart: number;
  slotEnd: number;
  dur: number;
}

export type ThemeId = 'amber' | 'cyan' | 'emerald' | 'violet' | 'crimson' | 'light';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  short: string;
  isLight: boolean;
  // Web Studio workbench palette
  webBg: string;
  webStageBg: string;
  webSurface: string;
  webSurfaceAlt: string;
  webBorder: string;
  webText: string;
  webTextStrong: string;
  webTextMuted: string;
  webSubtle: string;
  // OSD Simulator & Lua palette (standard #RRGGBB for web/SVG)
  osdPanelBg: string;
  osdPanelAlpha: string;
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
    webBg: '#0B0E14',
    webStageBg: '#07090D',
    webSurface: '#131822',
    webSurfaceAlt: '#1B2230',
    webBorder: '#232B38',
    webText: '#F1F5F9',
    webTextStrong: '#F8FAFC',
    webTextMuted: '#94A3B8',
    webSubtle: '#CBD5E1',
    osdPanelBg: '#0E1318',
    osdPanelAlpha: '18',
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
    webBg: '#070C12',
    webStageBg: '#05080D',
    webSurface: '#0E1722',
    webSurfaceAlt: '#162333',
    webBorder: '#1E2D3D',
    webText: '#F1F5F9',
    webTextStrong: '#F8FAFC',
    webTextMuted: '#8BA3B8',
    webSubtle: '#CBD5E1',
    osdPanelBg: '#0B1118',
    osdPanelAlpha: '16',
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
    webBg: '#070F0B',
    webStageBg: '#040906',
    webSurface: '#0E1B15',
    webSurfaceAlt: '#15281F',
    webBorder: '#1F352B',
    webText: '#ECFDF5',
    webTextStrong: '#FFFFFF',
    webTextMuted: '#86A898',
    webSubtle: '#A7F3D0',
    osdPanelBg: '#0B1410',
    osdPanelAlpha: '16',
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
    webBg: '#0B0912',
    webStageBg: '#07050B',
    webSurface: '#141022',
    webSurfaceAlt: '#1E1833',
    webBorder: '#2E2542',
    webText: '#F5F3FF',
    webTextStrong: '#FFFFFF',
    webTextMuted: '#A399BA',
    webSubtle: '#DDD6FE',
    osdPanelBg: '#110E1A',
    osdPanelAlpha: '16',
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
    webBg: '#0E090B',
    webStageBg: '#080506',
    webSurface: '#181014',
    webSurfaceAlt: '#24171D',
    webBorder: '#38222B',
    webText: '#FFF1F2',
    webTextStrong: '#FFFFFF',
    webTextMuted: '#B296A0',
    webSubtle: '#FECDD3',
    osdPanelBg: '#140D10',
    osdPanelAlpha: '16',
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
    webBg: '#F1F5F9',
    webStageBg: '#E2E8F0',
    webSurface: '#FFFFFF',
    webSurfaceAlt: '#E2E8F0',
    webBorder: '#CBD5E1',
    webText: '#0F172A',
    webTextStrong: '#020617',
    webTextMuted: '#475569',
    webSubtle: '#334155',
    osdPanelBg: '#F1F5F9',
    osdPanelAlpha: '0E',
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

export interface TrimmerConfig {
  toggleKey: string;
  splitKey: string;
  setStartKey: string;
  setEndKey: string;
  deleteKey: string;
  previewExportKey: string;
  joinKey: string;
  moveLeftKey: string;
  moveRightKey: string;
  helpKey: string;
  themeKey: string;
  speedKey: string;
  theme: ThemeId;
  minSpeed: number;
  maxSpeed: number;
  snapToKeyframes: boolean;
  snapThresholdSec: number;
  skipExcludedInPreview: boolean;
  autoResolvePortableBins: boolean;
  previewAfterExport: boolean;
  disableDblclickFullscreen: boolean;
  outputDir: string;
  outputSuffix: string;
  outputFormat: string;
  fallbackFormat: string;
  exportMode: 'auto' | 'copy' | 'reencode';
  videoEncoder: 'libx264' | 'libx265' | 'h264_vaapi' | 'hevc_vaapi';
  videoCrf: number;
  videoPreset: string;
  vaapiDevice: string;
  vaapiQp: number;
  audioEncoder: string;
  audioBitrate: string;
  uiScale: number;
}

export const DEFAULT_CONFIG: TrimmerConfig = {
  toggleKey: 'Ctrl+t',
  splitKey: 's',
  setStartKey: '[',
  setEndKey: ']',
  deleteKey: 'DEL',
  previewExportKey: 'p',
  joinKey: 'j',
  moveLeftKey: 'Alt+LEFT',
  moveRightKey: 'Alt+RIGHT',
  helpKey: 'h',
  themeKey: 'c',
  speedKey: 'x',
  theme: 'amber',
  minSpeed: 0.25,
  maxSpeed: 8.0,
  snapToKeyframes: true,
  snapThresholdSec: 0.75,
  skipExcludedInPreview: true,
  autoResolvePortableBins: true,
  previewAfterExport: false,
  disableDblclickFullscreen: true,
  outputDir: '',
  outputSuffix: '_trimmed',
  outputFormat: '',
  fallbackFormat: 'mp4',
  exportMode: 'auto',
  videoEncoder: 'libx264',
  videoCrf: 18,
  videoPreset: 'medium',
  vaapiDevice: '/dev/dri/renderD128',
  vaapiQp: 20,
  audioEncoder: 'aac',
  audioBitrate: '192k',
  uiScale: 1.0,
};

export interface ContainerProfile {
  allowCopy: boolean;
  isImage?: boolean;
  stripAudio?: boolean;
  evenDims?: boolean;
  movflags?: string;
  videoCodec?: string;
  videoMode?: 'vp9' | 'qscale' | 'gif_palette' | 'webp' | 'apng';
  videoQ?: string;
  audioCodec?: string;
  audioMode?: 'vorbis_q' | 'pcm';
  audioQ?: string;
  audioRate?: number;
  audioChannels?: number;
}

export const UNMUXABLE_INPUT_EXTS = new Set([
  'rm', 'rmvb', 'rv',
  'bik', 'bk2', 'smk', 'roq', 'nsv', 'nuv',
  'flc', 'fli', 'amv', 'thp', 'str',
  'wtv', 'dvr-ms', 'dvr', 'dat',
  '264', 'h264', '265', 'hevc', 'ivf',
  'm1v', 'm2v', 'mpv', 'y4m', 'yuv', 'rgb',
  'dv', 'dif', 'mjpg', 'mjpeg', 'swf',
]);

const MP4_FAMILY_EXTS = new Set(['mp4', 'm4v', 'f4v', 'mov', '3gp', '3g2']);

export const CONTAINER_PROFILES: Record<string, ContainerProfile> = {
  mp4: { allowCopy: true, movflags: '+faststart', evenDims: true },
  m4v: { allowCopy: true, movflags: '+faststart', evenDims: true },
  f4v: { allowCopy: true, movflags: '+faststart', evenDims: true },
  mov: { allowCopy: true, movflags: '+faststart', evenDims: true },
  '3gp': { allowCopy: true, movflags: '+faststart', evenDims: true, videoCodec: 'libx264', audioCodec: 'aac', audioRate: 44100, audioChannels: 2 },
  '3g2': { allowCopy: true, movflags: '+faststart', evenDims: true, videoCodec: 'libx264', audioCodec: 'aac', audioRate: 44100, audioChannels: 2 },
  mkv: { allowCopy: true, evenDims: true },
  mk3d: { allowCopy: true, evenDims: true },
  webm: { allowCopy: true, evenDims: true, videoCodec: 'libvpx-vp9', videoMode: 'vp9', audioCodec: 'libopus', audioRate: 48000, audioChannels: 2 },
  ogv: { allowCopy: true, evenDims: true, videoCodec: 'libtheora', videoMode: 'qscale', videoQ: '7', audioCodec: 'libvorbis', audioMode: 'vorbis_q', audioQ: '5', audioRate: 44100, audioChannels: 2 },
  ogg: { allowCopy: true, evenDims: true, videoCodec: 'libtheora', videoMode: 'qscale', videoQ: '7', audioCodec: 'libvorbis', audioMode: 'vorbis_q', audioQ: '5', audioRate: 44100, audioChannels: 2 },
  avi: { allowCopy: true, evenDims: true, videoCodec: 'libx264', audioCodec: 'libmp3lame', audioRate: 44100, audioChannels: 2 },
  divx: { allowCopy: true, evenDims: true, videoCodec: 'libx264', audioCodec: 'libmp3lame', audioRate: 44100, audioChannels: 2 },
  flv: { allowCopy: true, evenDims: true, videoCodec: 'libx264_only', audioCodec: 'aac', audioRate: 44100, audioChannels: 2 },
  wmv: { allowCopy: true, evenDims: true, videoCodec: 'wmv2', videoMode: 'qscale', videoQ: '4', audioCodec: 'wmav2', audioRate: 44100, audioChannels: 2 },
  asf: { allowCopy: true, evenDims: true, videoCodec: 'wmv2', videoMode: 'qscale', videoQ: '4', audioCodec: 'wmav2', audioRate: 44100, audioChannels: 2 },
  mpg: { allowCopy: true, evenDims: true, videoCodec: 'mpeg2video', videoMode: 'qscale', videoQ: '3', audioCodec: 'mp2', audioRate: 48000, audioChannels: 2 },
  mpeg: { allowCopy: true, evenDims: true, videoCodec: 'mpeg2video', videoMode: 'qscale', videoQ: '3', audioCodec: 'mp2', audioRate: 48000, audioChannels: 2 },
  mpe: { allowCopy: true, evenDims: true, videoCodec: 'mpeg2video', videoMode: 'qscale', videoQ: '3', audioCodec: 'mp2', audioRate: 48000, audioChannels: 2 },
  vob: { allowCopy: true, evenDims: true, videoCodec: 'mpeg2video', videoMode: 'qscale', videoQ: '3', audioCodec: 'mp2', audioRate: 48000, audioChannels: 2 },
  ts: { allowCopy: true, evenDims: true, audioCodec: 'aac', audioRate: 48000 },
  m2ts: { allowCopy: true, evenDims: true, audioCodec: 'aac', audioRate: 48000 },
  mts: { allowCopy: true, evenDims: true, audioCodec: 'aac', audioRate: 48000 },
  trp: { allowCopy: true, evenDims: true, audioCodec: 'aac', audioRate: 48000 },
  tp: { allowCopy: true, evenDims: true, audioCodec: 'aac', audioRate: 48000 },
  mxf: { allowCopy: true, evenDims: true, videoCodec: 'mpeg2video', videoMode: 'qscale', videoQ: '2', audioCodec: 'pcm_s16le', audioMode: 'pcm', audioRate: 48000, audioChannels: 2 },
  nut: { allowCopy: true, evenDims: true },
  gif: { allowCopy: false, isImage: true, stripAudio: true, evenDims: false, videoCodec: 'gif', videoMode: 'gif_palette' },
  webp: { allowCopy: false, isImage: true, stripAudio: true, evenDims: false, videoCodec: 'libwebp', videoMode: 'webp' },
  apng: { allowCopy: false, isImage: true, stripAudio: true, evenDims: false, videoCodec: 'apng', videoMode: 'apng' },
};

export interface ExportPlan {
  mode: 'Lossless Copy' | 'Filtergraph' | 'None';
  args: string[];
  commandString: string;
  filterComplex: string | null;
  outputPath: string;
  sourceExt: string;
  outputExt: string;
  keptCount: number;
  sourceCount: number;
  estimatedDuration: number;
}

export function getTimelineSlots(sections: Section[]): {
  slots: TimelineSlot[];
  totalDuration: number;
} {
  let cursor = 0;
  const slots: TimelineSlot[] = sections.map((sec, idx) => {
    const dur = Math.max(0.05, sec.endTime - sec.startTime);
    const slot: TimelineSlot = {
      idx,
      sec,
      srcIdx: sec.srcIdx ?? 1,
      slotStart: cursor,
      slotEnd: cursor + dur,
      dur,
    };
    cursor += dur;
    return slot;
  });
  return { slots, totalDuration: cursor };
}

export function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

export function formatTime(sec: number, showMs = false): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  let ms = Math.round((safe - Math.floor(safe)) * 1000);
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
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad2(mins)}:${pad2(secs)}` : `${pad2(mins)}:${pad2(secs)}`;
}

export function formatSpeed(spd: number): string {
  const rounded1 = Math.round(spd * 10) / 10;
  if (Math.abs(spd - rounded1) < 0.005) {
    return `${rounded1.toFixed(1)}x`;
  }
  return `${spd.toFixed(2)}x`;
}

export function findNearestKeyframe(
  t: number,
  keyframes: number[],
  snapEnabled: boolean,
  thresholdSec: number
): { time: number; snapped: boolean } {
  if (!snapEnabled || keyframes.length === 0) {
    return { time: t, snapped: false };
  }
  let lo = 0;
  let hi = keyframes.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (keyframes[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  let best = keyframes[lo];
  let bestDiff = Math.abs(best - t);
  if (lo > 0) {
    const prev = keyframes[lo - 1];
    const prevDiff = Math.abs(prev - t);
    if (prevDiff < bestDiff) {
      best = prev;
      bestDiff = prevDiff;
    }
  }
  if (bestDiff <= thresholdSec) {
    return { time: best, snapped: true };
  }
  return { time: t, snapped: false };
}

export function buildAtempoChain(speed: number): string {
  if (Math.abs(speed - 1.0) < 0.0005) return '';
  const parts: string[] = [];
  let rem = speed;
  while (rem > 2.0001) {
    parts.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.4999) {
    parts.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 0.0005) {
    parts.push(`atempo=${rem.toFixed(6)}`);
  }
  return parts.length > 0 ? `,${parts.join(',')}` : '';
}

function shellQuote(arg: string): string {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

export function resolveOutputFormat(
  srcExt: string,
  outputFormat: string,
  fallbackFormat: string
): { srcExt: string; outExt: string } {
  const cleanSrc = (srcExt || 'mp4').replace(/^\./, '').toLowerCase();
  const explicit = (outputFormat || '').trim().replace(/^\./, '').toLowerCase();
  if (explicit) {
    return { srcExt: cleanSrc, outExt: explicit };
  }
  const fallback = (fallbackFormat || 'mp4').trim().replace(/^\./, '').toLowerCase() || 'mp4';
  if (UNMUXABLE_INPUT_EXTS.has(cleanSrc) || !CONTAINER_PROFILES[cleanSrc]) {
    return { srcExt: cleanSrc, outExt: fallback };
  }
  return { srcExt: cleanSrc, outExt: cleanSrc };
}

export function canUseFastCopy(
  kept: Section[],
  srcExt: string,
  outExt: string,
  exportMode: TrimmerConfig['exportMode']
): boolean {
  if (exportMode === 'reencode') return false;
  if (kept.length !== 1) return false;
  const uniqueSources = new Set(kept.map((s) => s.srcIdx ?? 1));
  if (uniqueSources.size > 1) return false;
  if (Math.abs(kept[0].speed - 1.0) >= 0.0005) return false;

  const profile = CONTAINER_PROFILES[outExt];
  if (profile && !profile.allowCopy) return false;
  if (exportMode === 'copy') return true;
  if (UNMUXABLE_INPUT_EXTS.has(srcExt)) return false;

  if (srcExt === outExt) return true;
  if (MP4_FAMILY_EXTS.has(srcExt) && MP4_FAMILY_EXTS.has(outExt)) return true;
  if (outExt === 'mkv') return true;
  return false;
}

export function buildExportPlan(params: {
  sections: Section[];
  inputFile: string;
  sources?: VideoSource[];
  activeSourceIdx?: number;
  muteAudio: boolean;
  audioTracks: AudioTrack[];
  selectedAid: number | null;
  config: TrimmerConfig;
}): ExportPlan {
  const {
    sections,
    inputFile,
    sources,
    activeSourceIdx = 1,
    muteAudio,
    audioTracks,
    selectedAid,
    config,
  } = params;

  const sourceList: VideoSource[] =
    sources && sources.length > 0
      ? sources
      : [
          {
            id: 1,
            filename: inputFile,
            duration: 60,
            width: 1920,
            height: 1080,
            fps: 30,
            keyframes: [],
            audioTracks,
          },
        ];

  const kept = sections.filter((s) => !s.excluded && s.endTime - s.startTime >= 0.05);
  const primaryFile = sourceList[0]?.filename || inputFile;

  const extMatch = primaryFile.match(/^(.*)\.([^.]+)$/);
  const baseName = extMatch ? extMatch[1] : primaryFile;
  const rawExt = extMatch ? extMatch[2] : 'mp4';
  const { srcExt, outExt } = resolveOutputFormat(
    rawExt,
    config.outputFormat,
    config.fallbackFormat
  );
  const profile = CONTAINER_PROFILES[outExt] ?? CONTAINER_PROFILES.mp4;

  const dirPrefix = config.outputDir.trim()
    ? `${config.outputDir.trim().replace(/\/+$/, '')}/`
    : '';
  const suffix =
    sourceList.length > 1 ? `${config.outputSuffix}_combined` : config.outputSuffix;
  const outputPath = `${dirPrefix}${baseName}${suffix}.${outExt}`;

  const usedSourceSet = new Set(kept.map((s) => s.srcIdx ?? 1));

  if (kept.length === 0) {
    return {
      mode: 'None',
      args: [],
      commandString: '# No kept sections available for export.',
      filterComplex: null,
      outputPath,
      sourceExt: srcExt,
      outputExt: outExt,
      keptCount: 0,
      sourceCount: sourceList.length,
      estimatedDuration: 0,
    };
  }

  const estimatedDuration = kept.reduce(
    (sum, s) => sum + (s.endTime - s.startTime) / s.speed,
    0
  );

  // Fast path: single kept section from single video at 1.0x speed -> lossless stream copy
  if (canUseFastCopy(kept, srcExt, outExt, config.exportMode)) {
    const sec = kept[0];
    const sIdx = sec.srcIdx ?? 1;
    const secSrc = sourceList[sIdx - 1] ?? sourceList[0];
    const inFile = secSrc?.filename || primaryFile;
    const srcAudioTracks = secSrc?.audioTracks ?? audioTracks;
    const hasAudio = !profile.stripAudio && !muteAudio && srcAudioTracks.length > 0;
    const audioTrack =
      (sIdx === activeSourceIdx
        ? srcAudioTracks.find((t) => t.id === selectedAid)
        : undefined) ??
      srcAudioTracks[0] ??
      null;
    const audioIdx = audioTrack ? audioTrack.ffIndex : 0;

    const dur = Math.max(0.01, sec.endTime - sec.startTime);
    const args = [
      'ffmpeg',
      '-y',
      '-fflags',
      '+genpts',
      '-ss',
      sec.startTime.toFixed(6),
      '-i',
      inFile,
      '-t',
      dur.toFixed(6),
      '-map',
      '0:v:0',
    ];
    if (hasAudio) {
      args.push('-map', `0:a:${audioIdx}?`);
    } else {
      args.push('-an');
    }
    args.push('-sn', '-dn', '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-max_muxing_queue_size', '4096');
    if (profile.movflags) {
      args.push('-movflags', profile.movflags);
    }
    args.push(outputPath);

    return {
      mode: 'Lossless Copy',
      args,
      commandString: args.map(shellQuote).join(' '),
      filterComplex: null,
      outputPath,
      sourceExt: srcExt,
      outputExt: outExt,
      keptCount: 1,
      sourceCount: usedSourceSet.size,
      estimatedDuration,
    };
  }

  // Multi-input deduplication: collect unique input files referenced by kept sections
  const inputFiles: string[] = [];
  const srcToInIdx = new Map<number, number>();
  let anyAudio = false;

  for (const sec of kept) {
    const sIdx = sec.srcIdx ?? 1;
    const secSrc = sourceList[sIdx - 1] ?? sourceList[0];
    if (!srcToInIdx.has(sIdx)) {
      srcToInIdx.set(sIdx, inputFiles.length);
      inputFiles.push(secSrc?.filename || primaryFile);
    }
    const aList = secSrc?.audioTracks ?? [];
    if (!profile.stripAudio && !muteAudio && aList.length > 0) {
      anyAudio = true;
    }
  }

  const multiInput = inputFiles.length > 1;
  const refSrc = sourceList[(kept[0].srcIdx ?? 1) - 1] ?? sourceList[0];
  const targetW = Math.max(2, Math.floor((refSrc?.width || 1920) / 2) * 2);
  const targetH = Math.max(2, Math.floor((refSrc?.height || 1080) / 2) * 2);
  const targetFps = clamp(refSrc?.fps || 30, 1, 120);

  // Filtergraph path (supports multi-video combine, drag-reordered cuts, speeds, and universal containers)
  const chains: string[] = [];
  const concatInputs: string[] = [];

  kept.forEach((sec, idx) => {
    const sIdx = sec.srcIdx ?? 1;
    const inIdx = srcToInIdx.get(sIdx) ?? 0;
    const secSrc = sourceList[sIdx - 1] ?? sourceList[0];
    const aList = secSrc?.audioTracks ?? [];
    const audioTrack =
      (sIdx === activeSourceIdx
        ? aList.find((t) => t.id === selectedAid)
        : undefined) ??
      aList[0] ??
      null;
    const audioIdx = audioTrack ? audioTrack.ffIndex : 0;

    const normV = multiInput
      ? `,scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${targetFps.toFixed(
          3
        )},format=yuv420p`
      : '';

    chains.push(
      `[${inIdx}:v:0]trim=start=${sec.startTime.toFixed(6)}:end=${sec.endTime.toFixed(
        6
      )},setpts=(PTS-STARTPTS)/${sec.speed.toFixed(6)}${normV}[v${idx}]`
    );

    if (anyAudio) {
      if (aList.length > 0) {
        const atempo = buildAtempoChain(sec.speed);
        const normA = multiInput
          ? ',aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo'
          : '';
        chains.push(
          `[${inIdx}:a:${audioIdx}]atrim=start=${sec.startTime.toFixed(
            6
          )}:end=${sec.endTime.toFixed(6)},asetpts=PTS-STARTPTS${atempo}${normA}[a${idx}]`
        );
      } else {
        const adjD = Math.max(0.01, (sec.endTime - sec.startTime) / sec.speed);
        chains.push(
          `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${adjD.toFixed(6)}[a${idx}]`
        );
      }
      concatInputs.push(`[v${idx}][a${idx}]`);
    } else {
      concatInputs.push(`[v${idx}]`);
    }
  });

  let vCodec: string = config.videoEncoder;
  if (profile.videoCodec === 'libx264_only') {
    vCodec = config.videoEncoder === 'h264_vaapi' ? 'h264_vaapi' : 'libx264';
  } else if (profile.videoCodec) {
    vCodec = profile.videoCodec;
  }

  const isVaapi = vCodec.endsWith('_vaapi');
  const concatLine = anyAudio
    ? `${concatInputs.join('')}concat=n=${kept.length}:v=1:a=1[outv][outa]`
    : `${concatInputs.join('')}concat=n=${kept.length}:v=1:a=0[outv]`;
  chains.push(concatLine);

  let vOutLabel = '[outv]';
  if (profile.videoMode === 'gif_palette') {
    chains.push(
      '[outv]split[g0][g1];[g0]palettegen=stats_mode=diff[pal];[g1][pal]paletteuse=dither=bayer:bayer_scale=5[outv_gif]'
    );
    vOutLabel = '[outv_gif]';
  } else if (isVaapi) {
    chains.push('[outv]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=nv12,hwupload[outv_hw]');
    vOutLabel = '[outv_hw]';
  } else if (profile.evenDims !== false) {
    chains.push('[outv]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[outv_fmt]');
    vOutLabel = '[outv_fmt]';
  }

  const filterComplex = chains.join(';');
  const args = ['ffmpeg', '-y', '-fflags', '+genpts'];
  if (isVaapi) {
    args.push('-vaapi_device', config.vaapiDevice);
  }
  for (const ipath of inputFiles) {
    args.push('-i', ipath);
  }
  args.push('-filter_complex', filterComplex, '-map', vOutLabel);

  if (anyAudio) {
    args.push('-map', '[outa]');
  } else {
    args.push('-an');
  }

  args.push('-c:v', vCodec);
  if (profile.videoMode === 'gif_palette') {
    args.push('-loop', '0');
  } else if (profile.videoMode === 'webp') {
    args.push('-lossless', '0', '-q:v', '75', '-loop', '0');
  } else if (profile.videoMode === 'apng') {
    args.push('-plays', '0');
  } else if (profile.videoMode === 'vp9') {
    args.push(
      '-crf',
      String(config.videoCrf),
      '-b:v',
      '0',
      '-deadline',
      'good',
      '-row-mt',
      '1',
      '-pix_fmt',
      'yuv420p'
    );
  } else if (profile.videoMode === 'qscale') {
    args.push('-q:v', profile.videoQ ?? '4', '-pix_fmt', 'yuv420p');
  } else if (isVaapi) {
    args.push('-qp', String(config.vaapiQp));
  } else {
    args.push(
      '-crf',
      String(config.videoCrf),
      '-preset',
      config.videoPreset,
      '-pix_fmt',
      'yuv420p'
    );
  }

  if (anyAudio) {
    const aCodec = profile.audioCodec ?? config.audioEncoder;
    args.push('-c:a', aCodec);
    if (profile.audioMode === 'vorbis_q') {
      args.push('-q:a', profile.audioQ ?? '5');
    } else if (profile.audioMode !== 'pcm' && aCodec !== 'pcm_s16le') {
      args.push('-b:a', config.audioBitrate);
    }
    if (profile.audioRate) {
      args.push('-ar', String(profile.audioRate));
    }
    if (profile.audioChannels) {
      args.push('-ac', String(profile.audioChannels));
    }
  }

  if (!profile.isImage) {
    args.push('-max_muxing_queue_size', '4096');
  }
  if (profile.movflags) {
    args.push('-movflags', profile.movflags);
  }
  args.push(outputPath);

  return {
    mode: 'Filtergraph',
    args,
    commandString: args.map(shellQuote).join(' '),
    filterComplex,
    outputPath,
    sourceExt: srcExt,
    outputExt: outExt,
    keptCount: kept.length,
    sourceCount: inputFiles.length,
    estimatedDuration,
  };
}

export function generateConfFile(cfg: TrimmerConfig): string {
  return [
    '# Place at <mpv-portable>/portable_config/script-opts/trimmer.conf',
    `toggle_key=${cfg.toggleKey}`,
    `split_key=${cfg.splitKey}`,
    `set_start_key=${cfg.setStartKey}`,
    `set_end_key=${cfg.setEndKey}`,
    `delete_key=${cfg.deleteKey}`,
    `preview_export_key=${cfg.previewExportKey}`,
    `join_key=${cfg.joinKey}`,
    `move_left_key=${cfg.moveLeftKey}`,
    `move_right_key=${cfg.moveRightKey}`,
    `help_key=${cfg.helpKey}`,
    `theme_key=${cfg.themeKey}`,
    `speed_key=${cfg.speedKey}`,
    `theme=${cfg.theme}`,
    `min_speed=${cfg.minSpeed}`,
    `max_speed=${cfg.maxSpeed}`,
    `snap_to_keyframes=${cfg.snapToKeyframes ? 'yes' : 'no'}`,
    `snap_threshold_sec=${cfg.snapThresholdSec}`,
    `skip_excluded_in_preview=${cfg.skipExcludedInPreview ? 'yes' : 'no'}`,
    `auto_resolve_portable_bins=${cfg.autoResolvePortableBins ? 'yes' : 'no'}`,
    `preview_after_export=${cfg.previewAfterExport ? 'yes' : 'no'}`,
    `disable_dblclick_fullscreen=${cfg.disableDblclickFullscreen ? 'yes' : 'no'}`,
    `output_dir=${cfg.outputDir}`,
    `output_suffix=${cfg.outputSuffix}`,
    `output_format=${cfg.outputFormat}`,
    `fallback_format=${cfg.fallbackFormat}`,
    `export_mode=${cfg.exportMode}`,
    `video_encoder=${cfg.videoEncoder}`,
    `video_crf=${cfg.videoCrf}`,
    `video_preset=${cfg.videoPreset}`,
    `vaapi_device=${cfg.vaapiDevice}`,
    `vaapi_qp=${cfg.vaapiQp}`,
    `audio_encoder=${cfg.audioEncoder}`,
    `audio_bitrate=${cfg.audioBitrate}`,
    `ui_scale=${cfg.uiScale}`,
  ].join('\n');
}

export function applyConfigToLua(baseLua: string, cfg: TrimmerConfig): string {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const replacements: Array<[RegExp, string]> = [
    [/toggle_key\s*=\s*"[^"]*"/, `toggle_key        = "${esc(cfg.toggleKey)}"`],
    [/split_key\s*=\s*"[^"]*"/, `split_key         = "${esc(cfg.splitKey)}"`],
    [/set_start_key\s*=\s*"[^"]*"/, `set_start_key     = "${esc(cfg.setStartKey)}"`],
    [/set_end_key\s*=\s*"[^"]*"/, `set_end_key       = "${esc(cfg.setEndKey)}"`],
    [/delete_key\s*=\s*"[^"]*"/, `delete_key        = "${esc(cfg.deleteKey)}"`],
    [
      /preview_export_key\s*=\s*"[^"]*"/,
      `preview_export_key = "${esc(cfg.previewExportKey)}"`,
    ],
    [/join_key\s*=\s*"[^"]*"/, `join_key          = "${esc(cfg.joinKey)}"`],
    [/move_left_key\s*=\s*"[^"]*"/, `move_left_key     = "${esc(cfg.moveLeftKey)}"`],
    [/move_right_key\s*=\s*"[^"]*"/, `move_right_key    = "${esc(cfg.moveRightKey)}"`],
    [/help_key\s*=\s*"[^"]*"/, `help_key          = "${esc(cfg.helpKey)}"`],
    [/theme_key\s*=\s*"[^"]*"/, `theme_key         = "${esc(cfg.themeKey)}"`],
    [/speed_key\s*=\s*"[^"]*"/, `speed_key         = "${esc(cfg.speedKey)}"`],
    [/theme\s*=\s*"[^"]*"/, `theme              = "${esc(cfg.theme)}"`],
    [/min_speed\s*=\s*[\d.]+/, `min_speed         = ${cfg.minSpeed}`],
    [/max_speed\s*=\s*[\d.]+/, `max_speed         = ${cfg.maxSpeed}`],
    [
      /snap_to_keyframes\s*=\s*(true|false)/,
      `snap_to_keyframes        = ${cfg.snapToKeyframes ? 'true' : 'false'}`,
    ],
    [
      /snap_threshold_sec\s*=\s*[\d.]+/,
      `snap_threshold_sec       = ${cfg.snapThresholdSec}`,
    ],
    [
      /skip_excluded_in_preview\s*=\s*(true|false)/,
      `skip_excluded_in_preview = ${cfg.skipExcludedInPreview ? 'true' : 'false'}`,
    ],
    [
      /auto_resolve_portable_bins\s*=\s*(true|false)/,
      `auto_resolve_portable_bins = ${cfg.autoResolvePortableBins ? 'true' : 'false'}`,
    ],
    [
      /preview_after_export\s*=\s*(true|false)/,
      `preview_after_export     = ${cfg.previewAfterExport ? 'true' : 'false'}`,
    ],
    [
      /disable_dblclick_fullscreen\s*=\s*(true|false)/,
      `disable_dblclick_fullscreen = ${cfg.disableDblclickFullscreen ? 'true' : 'false'}`,
    ],
    [/output_dir\s*=\s*"[^"]*"/, `output_dir        = "${esc(cfg.outputDir)}"`],
    [/output_suffix\s*=\s*"[^"]*"/, `output_suffix     = "${esc(cfg.outputSuffix)}"`],
    [/output_format\s*=\s*"[^"]*"/, `output_format     = "${esc(cfg.outputFormat)}"`],
    [/fallback_format\s*=\s*"[^"]*"/, `fallback_format   = "${esc(cfg.fallbackFormat)}"`],
    [/export_mode\s*=\s*"[^"]*"/, `export_mode       = "${esc(cfg.exportMode)}"`],
    [/video_encoder\s*=\s*"[^"]*"/, `video_encoder     = "${esc(cfg.videoEncoder)}"`],
    [/video_crf\s*=\s*\d+/, `video_crf         = ${cfg.videoCrf}`],
    [/video_preset\s*=\s*"[^"]*"/, `video_preset      = "${esc(cfg.videoPreset)}"`],
    [/vaapi_device\s*=\s*"[^"]*"/, `vaapi_device      = "${esc(cfg.vaapiDevice)}"`],
    [/vaapi_qp\s*=\s*\d+/, `vaapi_qp          = ${cfg.vaapiQp}`],
    [/audio_encoder\s*=\s*"[^"]*"/, `audio_encoder     = "${esc(cfg.audioEncoder)}"`],
    [/audio_bitrate\s*=\s*"[^"]*"/, `audio_bitrate     = "${esc(cfg.audioBitrate)}"`],
    [/ui_scale\s*=\s*[\d.]+/, `ui_scale           = ${cfg.uiScale}`],
  ];

  return replacements.reduce((acc, [pattern, rep]) => acc.replace(pattern, rep), baseLua);
}
