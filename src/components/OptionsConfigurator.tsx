import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, RotateCcw } from 'lucide-react';
import {
  DEFAULT_CONFIG,
  generateConfFile,
  TARGET_SIZE_PRESETS,
  THEME_ORDER,
  THEME_PRESETS,
  TrimmerConfig,
} from '../lib/trimmerEngine';

interface OptionsConfiguratorProps {
  config: TrimmerConfig;
  onChange: (next: TrimmerConfig) => void;
  onDownloadLua: () => void;
}

export function OptionsConfigurator({
  config,
  onChange,
  onDownloadLua,
}: OptionsConfiguratorProps) {
  const [copiedConf, setCopiedConf] = useState(false);

  const confText = useMemo(() => generateConfFile(config), [config]);
  const isVaapi = config.videoEncoder.endsWith('_vaapi');
  const isNvenc = config.videoEncoder.endsWith('_nvenc');
  const isQsv = config.videoEncoder.endsWith('_qsv');
  const isAmf = config.videoEncoder.endsWith('_amf');
  const isVt = config.videoEncoder.endsWith('_videotoolbox');
  const qualityLabel = isNvenc
    ? 'NVENC CQ Quality (lower = better)'
    : isQsv
    ? 'QSV Global Quality (lower = better)'
    : isAmf
    ? 'AMF CQP QP (lower = better)'
    : isVt
    ? 'Quality Scale Reference (lower = higher)'
    : 'CRF Quality (lower = better)';

  const update = <K extends keyof TrimmerConfig>(key: K, val: TrimmerConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  const handleCopyConf = () => {
    navigator.clipboard.writeText(confText);
    setCopiedConf(true);
    setTimeout(() => setCopiedConf(false), 1800);
  };

  const handleDownloadConf = () => {
    const blob = new Blob([confText + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trimmer.conf';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Configuration Form */}
      <div className="lg:col-span-7 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-[var(--studio-text-strong)]">
              Options Table Configuration
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Changes update the live simulator, FFmpeg command builder, and downloaded trimmer.lua
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CONFIG)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2 text-xs font-medium text-[var(--studio-muted)] transition-colors hover:text-[var(--studio-text)] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Defaults
          </button>
        </div>

        <div className="divide-y divide-[var(--studio-border)]">
          {/* Theme Preset Picker */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-[var(--studio-text)]">
                  OSD & Studio Color Theme
                </h3>
                <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                  Applies to both mpv&apos;s OSD overlay (also switchable live with{' '}
                  <code className="font-mono text-[var(--studio-text)]">{config.themeKey}</code>) and
                  this studio.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {THEME_ORDER.map((id) => {
                const t = THEME_PRESETS[id];
                const selected = config.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => update('theme', id)}
                    className={`flex items-center justify-between gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--studio-accent)] bg-[var(--studio-surface-2)]'
                        : 'border-[var(--studio-border)] bg-[var(--studio-bg)] hover:border-[var(--studio-muted)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                        {t.label}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--studio-muted)]">
                        theme={id}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                      <span
                        className="h-3.5 w-3.5 rounded-sm border border-black/20"
                        style={{ backgroundColor: t.osdPanelBg }}
                      />
                      <span
                        className="h-3.5 w-3.5 rounded-sm"
                        style={{ backgroundColor: t.osdAccent }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Encoding & Output */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[var(--studio-text)]">
              Video Encoder & Output
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">Video Encoder</span>
                <select
                  value={config.videoEncoder}
                  onChange={(e) =>
                    update(
                      'videoEncoder',
                      e.target.value as TrimmerConfig['videoEncoder']
                    )
                  }
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="libx264">libx264 (CPU H.264)</option>
                  <option value="libx265">libx265 (CPU HEVC)</option>
                  <option value="h264_nvenc">h264_nvenc (NVIDIA NVENC H.264)</option>
                  <option value="hevc_nvenc">hevc_nvenc (NVIDIA NVENC HEVC)</option>
                  <option value="h264_qsv">h264_qsv (Intel QuickSync H.264)</option>
                  <option value="hevc_qsv">hevc_qsv (Intel QuickSync HEVC)</option>
                  <option value="h264_amf">h264_amf (AMD AMF H.264)</option>
                  <option value="hevc_amf">hevc_amf (AMD AMF HEVC)</option>
                  <option value="h264_videotoolbox">h264_videotoolbox (Apple VideoToolbox H.264)</option>
                  <option value="hevc_videotoolbox">hevc_videotoolbox (Apple VideoToolbox HEVC)</option>
                  <option value="h264_vaapi">h264_vaapi (Linux Hardware VAAPI H.264)</option>
                  <option value="hevc_vaapi">hevc_vaapi (Linux Hardware VAAPI HEVC)</option>
                </select>
              </label>

              {isVaapi ? (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">VAAPI Quality (QP)</span>
                  <input
                    type="number"
                    min={10}
                    max={40}
                    value={config.vaapiQp}
                    onChange={(e) => update('vaapiQp', Number(e.target.value) || 20)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>
              ) : (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">{qualityLabel}</span>
                  <input
                    type="number"
                    min={0}
                    max={51}
                    value={config.videoCrf}
                    onChange={(e) => update('videoCrf', Number(e.target.value) || 18)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>
              )}

              {isVaapi ? (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">VAAPI Device Path</span>
                  <input
                    type="text"
                    value={config.vaapiDevice}
                    onChange={(e) => update('vaapiDevice', e.target.value)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>
              ) : !isAmf && !isVt ? (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">
                    Encoder Preset {isNvenc ? '(mapped to p1–p7)' : ''}
                  </span>
                  <select
                    value={config.videoPreset}
                    onChange={(e) => update('videoPreset', e.target.value)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  >
                    <option value="ultrafast">ultrafast</option>
                    <option value="veryfast">veryfast</option>
                    <option value="fast">fast</option>
                    <option value="medium">medium</option>
                    <option value="slow">slow</option>
                  </select>
                </label>
              ) : null}

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Target File Size Preset ({config.sizePresetKey})
                </span>
                <select
                  value={config.targetSizeMb}
                  onChange={(e) => update('targetSizeMb', Number(e.target.value) || 0)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  {TARGET_SIZE_PRESETS.map((mb) => (
                    <option key={mb} value={mb}>
                      {mb === 0
                        ? '0 MB (Unlimited · use CRF/QP)'
                        : mb === 8
                        ? '8 MB (Discord Legacy Cap)'
                        : mb === 10
                        ? '10 MB (Discord Free Cap)'
                        : mb === 25
                        ? '25 MB (Discord Boost / Share)'
                        : `${mb} MB (Target Size Cap)`}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Subtitle Handling ({config.subtitleKey})
                </span>
                <select
                  value={config.subtitleMode}
                  onChange={(e) =>
                    update('subtitleMode', e.target.value as TrimmerConfig['subtitleMode'])
                  }
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="drop">drop (-sn · omit subtitles)</option>
                  <option value="keep">keep (remux/mov_text on single lossless cut)</option>
                  <option value="burn">burn (hardcode subtitles into Filtergraph)</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Audio Bitrate ({config.audioEncoder})
                </span>
                <select
                  value={config.audioBitrate}
                  onChange={(e) => update('audioBitrate', e.target.value)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="128k">128k</option>
                  <option value="192k">192k</option>
                  <option value="256k">256k</option>
                  <option value="320k">320k</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Export Mode ({config.exportModeKey})
                </span>
                <select
                  value={config.exportMode}
                  onChange={(e) =>
                    update('exportMode', e.target.value as TrimmerConfig['exportMode'])
                  }
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="auto">auto (Copy 1.0x + Filtergraph fallback)</option>
                  <option value="copy">copy (Prefer -c copy lossless cut)</option>
                  <option value="reencode">reencode (Always Filtergraph)</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Output Format (blank = keep source format)
                </span>
                <input
                  type="text"
                  value={config.outputFormat}
                  placeholder="auto (mp4, mkv, webm, avi, gif...)"
                  onChange={(e) => update('outputFormat', e.target.value)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] placeholder-[var(--studio-muted)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  Fallback Format (for rmvb, wtv, bik, dv, raw)
                </span>
                <select
                  value={config.fallbackFormat}
                  onChange={(e) => update('fallbackFormat', e.target.value)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="mp4">mp4 (Universal H.264/AAC)</option>
                  <option value="mkv">mkv (Matroska all-codec)</option>
                  <option value="mov">mov (QuickTime)</option>
                  <option value="webm">webm (VP9/Opus)</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">Output Filename Suffix</span>
                <input
                  type="text"
                  value={config.outputSuffix}
                  onChange={(e) => update('outputSuffix', e.target.value)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs text-[var(--studio-muted)]">
                  Output Directory (blank = next to video, or ~~exe_dir/exports)
                </span>
                <input
                  type="text"
                  value={config.outputDir}
                  placeholder="~~exe_dir/exports"
                  onChange={(e) => update('outputDir', e.target.value)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] placeholder-[var(--studio-muted)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Portable Binaries & Preview */}
          <div className="p-5 space-y-3">
            <h3 className="text-xs font-semibold text-[var(--studio-text)]">
              Portable Folder & ffplay Preview
            </h3>
            <p className="text-xs text-[var(--studio-muted)]">
              Resolves ffmpeg, ffprobe, and ffplay directly from the folder containing mpv.exe
              before falling back to system PATH. Works when double-clicking video files from any
              drive or folder.
            </p>
            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoResolvePortableBins}
                  onChange={(e) => update('autoResolvePortableBins', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Auto-detect ffmpeg / ffprobe / ffplay next to mpv
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.previewAfterExport}
                  onChange={(e) => update('previewAfterExport', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Auto-open exported clip in ffplay on completion
              </label>
            </div>
          </div>

          {/* Speed & Snapping */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[var(--studio-text)]">
              Speed & Timeline Behavior
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">UI Scale (0.5–2.5)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.5}
                  max={2.5}
                  value={config.uiScale}
                  onChange={(e) => update('uiScale', Number(e.target.value) || 1.0)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">Min Speed (x)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={2}
                  value={config.minSpeed}
                  onChange={(e) => update('minSpeed', Number(e.target.value) || 0.25)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">Max Speed (x)</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={100}
                  value={config.maxSpeed}
                  onChange={(e) => update('maxSpeed', Number(e.target.value) || 8.0)}
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">KF Snap (sec)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={3}
                  value={config.snapThresholdSec}
                  onChange={(e) =>
                    update('snapThresholdSec', Number(e.target.value) || 0.75)
                  }
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs text-[var(--studio-muted)]">
                  OSD Dock Position ({config.osdPosKey} or drag header)
                </span>
                <select
                  value={config.osdPosition}
                  onChange={(e) =>
                    update('osdPosition', e.target.value as TrimmerConfig['osdPosition'])
                  }
                  className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                >
                  <option value="bottom">bottom (default)</option>
                  <option value="top">top</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.rippleMode}
                  onChange={(e) => update('rippleMode', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Ripple edit mode ({config.rippleKey} — collapse gaps instead of keeping CUT segments)
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.snapToKeyframes}
                  onChange={(e) => update('snapToKeyframes', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Enable Snap to Keyframes by default
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipExcludedInPreview}
                  onChange={(e) => update('skipExcludedInPreview', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Skip excluded sections during live preview
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.avoidVideoOverlap}
                  onChange={(e) => update('avoidVideoOverlap', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Shrink video away from OSD dock so they never overlap
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.disableDblclickFullscreen}
                  onChange={(e) => update('disableDblclickFullscreen', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                />
                Disable mouse double-click fullscreen (use f key)
              </label>
            </div>
          </div>

          {/* Hotkeys */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[var(--studio-text)]">Primary Hotkeys</h3>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
              {(
                [
                  ['toggleKey', 'Toggle UI'],
                  ['splitKey', 'Split'],
                  ['setStartKey', 'Set In'],
                  ['setEndKey', 'Set Out'],
                  ['deleteKey', 'Cut/Drop'],
                  ['joinKey', '+ Combine'],
                  ['moveLeftKey', 'Move Left'],
                  ['moveRightKey', 'Move Right'],
                  ['previewExportKey', 'ffplay'],
                  ['speedKey', 'Speed Input'],
                  ['helpKey', 'Help'],
                  ['themeKey', 'Theme'],
                  ['avoidOverlapKey', 'No Overlap'],
                  ['rippleKey', 'Ripple'],
                  ['exportModeKey', 'Export Mode'],
                  ['osdPosKey', 'Dock Top/Bot'],
                  ['sizePresetKey', 'Size Cap'],
                  ['subtitleKey', 'Subtitles'],
                  ['saveConfKey', 'Save Conf'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">{label}</span>
                  <input
                    type="text"
                    value={config[field]}
                    onChange={(e) => update(field, e.target.value)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right script-opts/trimmer.conf Output */}
      <div className="lg:col-span-5 flex flex-col rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--studio-border)] px-5 py-4">
          <div>
            <h2 className="font-mono text-sm font-semibold text-[var(--studio-text-strong)]">
              script-opts/trimmer.conf
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Optional mpv override file read by mp.options
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyConf}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-muted)] whitespace-nowrap shrink-0"
          >
            {copiedConf ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                Copy
              </>
            )}
          </button>
        </div>

        <pre className="flex-1 overflow-x-auto bg-[var(--studio-stage)] p-5 font-mono text-xs leading-6 text-[var(--studio-subtle)]">
          {confText}
        </pre>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--studio-border)] p-5">
          <button
            type="button"
            onClick={handleDownloadConf}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-4 py-2 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-muted)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
            Download trimmer.conf
          </button>
          <button
            type="button"
            onClick={onDownloadLua}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-[var(--studio-accent)] px-4 py-2 text-xs font-semibold text-[var(--studio-accent-fg)] transition-colors hover:bg-[var(--studio-accent-hover)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download trimmer.lua
          </button>
        </div>
      </div>
    </div>
  );
}
