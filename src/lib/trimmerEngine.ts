export interface Section {
  id: number;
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

export interface TrimmerConfig {
  toggleKey: string;
  splitKey: string;
  setStartKey: string;
  setEndKey: string;
  deleteKey: string;
  previewExportKey: string;
  speedStep: number;
  speedPresets: string;
  snapToKeyframes: boolean;
  snapThresholdSec: number;
  skipExcludedInPreview: boolean;
  autoResolvePortableBins: boolean;
  previewAfterExport: boolean;
  outputDir: string;
  outputSuffix: string;
  outputFormat: string;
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
  toggleKey: 't',
  splitKey: 's',
  setStartKey: '[',
  setEndKey: ']',
  deleteKey: 'DEL',
  previewExportKey: 'p',
  speedStep: 0.25,
  speedPresets: '0.5,1.0,1.5,2.0,4.0',
  snapToKeyframes: true,
  snapThresholdSec: 0.75,
  skipExcludedInPreview: true,
  autoResolvePortableBins: true,
  previewAfterExport: false,
  outputDir: '',
  outputSuffix: '_trimmed',
  outputFormat: '',
  videoEncoder: 'libx264',
  videoCrf: 18,
  videoPreset: 'medium',
  vaapiDevice: '/dev/dri/renderD128',
  vaapiQp: 20,
  audioEncoder: 'aac',
  audioBitrate: '192k',
  uiScale: 1.0,
};

export interface ExportPlan {
  mode: 'Lossless Copy' | 'Filtergraph' | 'None';
  args: string[];
  commandString: string;
  filterComplex: string | null;
  outputPath: string;
  keptCount: number;
  estimatedDuration: number;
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

export function buildExportPlan(params: {
  sections: Section[];
  inputFile: string;
  muteAudio: boolean;
  audioTracks: AudioTrack[];
  selectedAid: number | null;
  config: TrimmerConfig;
}): ExportPlan {
  const { sections, inputFile, muteAudio, audioTracks, selectedAid, config } = params;
  const kept = sections.filter((s) => !s.excluded && s.endTime - s.startTime >= 0.05);

  const extMatch = inputFile.match(/^(.*)\.([^.]+)$/);
  const baseName = extMatch ? extMatch[1] : inputFile;
  const srcExt = extMatch ? extMatch[2] : 'mp4';
  const outExt = config.outputFormat.trim().replace(/^\./, '') || srcExt;
  const dirPrefix = config.outputDir.trim()
    ? `${config.outputDir.trim().replace(/\/+$/, '')}/`
    : '';
  const outputPath = `${dirPrefix}${baseName}${config.outputSuffix}.${outExt}`;

  if (kept.length === 0) {
    return {
      mode: 'None',
      args: [],
      commandString: '# No kept sections available for export.',
      filterComplex: null,
      outputPath,
      keptCount: 0,
      estimatedDuration: 0,
    };
  }

  const estimatedDuration = kept.reduce(
    (sum, s) => sum + (s.endTime - s.startTime) / s.speed,
    0
  );
  const hasAudio = !muteAudio && audioTracks.length > 0;
  const audioTrack =
    audioTracks.find((t) => t.id === selectedAid) ?? audioTracks[0] ?? null;
  const audioIdx = audioTrack ? audioTrack.ffIndex : 0;

  // Fast path: single kept section at 1.0x speed
  if (kept.length === 1 && Math.abs(kept[0].speed - 1.0) < 0.0005) {
    const sec = kept[0];
    const args = [
      'ffmpeg',
      '-y',
      '-ss',
      sec.startTime.toFixed(6),
      '-to',
      sec.endTime.toFixed(6),
      '-i',
      inputFile,
      '-map',
      '0:v:0',
    ];
    if (hasAudio) {
      args.push('-map', `0:a:${audioIdx}?`);
    } else {
      args.push('-an');
    }
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero', outputPath);

    return {
      mode: 'Lossless Copy',
      args,
      commandString: args.map(shellQuote).join(' '),
      filterComplex: null,
      outputPath,
      keptCount: 1,
      estimatedDuration,
    };
  }

  // Filtergraph path
  const chains: string[] = [];
  const concatInputs: string[] = [];

  kept.forEach((sec, idx) => {
    chains.push(
      `[0:v:0]trim=start=${sec.startTime.toFixed(6)}:end=${sec.endTime.toFixed(
        6
      )},setpts=(PTS-STARTPTS)/${sec.speed.toFixed(6)}[v${idx}]`
    );
    if (hasAudio) {
      const atempo = buildAtempoChain(sec.speed);
      chains.push(
        `[0:a:${audioIdx}]atrim=start=${sec.startTime.toFixed(
          6
        )}:end=${sec.endTime.toFixed(6)},asetpts=PTS-STARTPTS${atempo}[a${idx}]`
      );
      concatInputs.push(`[v${idx}][a${idx}]`);
    } else {
      concatInputs.push(`[v${idx}]`);
    }
  });

  const isVaapi = config.videoEncoder.endsWith('_vaapi');
  const concatLine = hasAudio
    ? `${concatInputs.join('')}concat=n=${kept.length}:v=1:a=1[outv][outa]`
    : `${concatInputs.join('')}concat=n=${kept.length}:v=1:a=0[outv]`;
  chains.push(concatLine);

  let vOutLabel = '[outv]';
  if (isVaapi) {
    chains.push('[outv]format=nv12,hwupload[outv_hw]');
    vOutLabel = '[outv_hw]';
  }

  const filterComplex = chains.join(';');
  const args = ['ffmpeg', '-y'];
  if (isVaapi) {
    args.push('-vaapi_device', config.vaapiDevice);
  }
  args.push('-i', inputFile, '-filter_complex', filterComplex, '-map', vOutLabel);

  if (hasAudio) {
    args.push('-map', '[outa]');
  } else {
    args.push('-an');
  }

  args.push('-c:v', config.videoEncoder);
  if (isVaapi) {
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

  if (hasAudio) {
    args.push('-c:a', config.audioEncoder, '-b:a', config.audioBitrate);
  }

  args.push('-movflags', '+faststart', outputPath);

  return {
    mode: 'Filtergraph',
    args,
    commandString: args.map(shellQuote).join(' '),
    filterComplex,
    outputPath,
    keptCount: kept.length,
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
    `speed_step=${cfg.speedStep}`,
    `speed_presets=${cfg.speedPresets}`,
    `snap_to_keyframes=${cfg.snapToKeyframes ? 'yes' : 'no'}`,
    `snap_threshold_sec=${cfg.snapThresholdSec}`,
    `skip_excluded_in_preview=${cfg.skipExcludedInPreview ? 'yes' : 'no'}`,
    `auto_resolve_portable_bins=${cfg.autoResolvePortableBins ? 'yes' : 'no'}`,
    `preview_after_export=${cfg.previewAfterExport ? 'yes' : 'no'}`,
    `output_dir=${cfg.outputDir}`,
    `output_suffix=${cfg.outputSuffix}`,
    `output_format=${cfg.outputFormat}`,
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
    [/speed_step\s*=\s*[\d.]+/, `speed_step        = ${cfg.speedStep}`],
    [/speed_presets\s*=\s*"[^"]*"/, `speed_presets     = "${esc(cfg.speedPresets)}"`],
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
    [/output_dir\s*=\s*"[^"]*"/, `output_dir        = "${esc(cfg.outputDir)}"`],
    [/output_suffix\s*=\s*"[^"]*"/, `output_suffix     = "${esc(cfg.outputSuffix)}"`],
    [/output_format\s*=\s*"[^"]*"/, `output_format     = "${esc(cfg.outputFormat)}"`],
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
