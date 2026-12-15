import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, RotateCcw } from 'lucide-react';
import {
  DEFAULT_CONFIG,
  generateConfFile,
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
      <div className="lg:col-span-7 rounded-lg border border-[#232B38] bg-[#131822]">
        <div className="flex items-center justify-between border-b border-[#232B38] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Options Table Configuration
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Changes update the live simulator, FFmpeg command builder, and downloaded trimmer.lua
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CONFIG)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition-colors hover:text-[#F1F5F9] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Defaults
          </button>
        </div>

        <div className="divide-y divide-[#1E2633]">
          {/* Encoding & Output */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[#E2E8F0]">
              Video Encoder & Output
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">Video Encoder</span>
                <select
                  value={config.videoEncoder}
                  onChange={(e) =>
                    update(
                      'videoEncoder',
                      e.target.value as TrimmerConfig['videoEncoder']
                    )
                  }
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                >
                  <option value="libx264">libx264 (CPU H.264)</option>
                  <option value="libx265">libx265 (CPU HEVC)</option>
                  <option value="h264_vaapi">h264_vaapi (Hardware VAAPI)</option>
                  <option value="hevc_vaapi">hevc_vaapi (Hardware HEVC VAAPI)</option>
                </select>
              </label>

              {isVaapi ? (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#94A3B8]">VAAPI Quality (QP)</span>
                  <input
                    type="number"
                    min={10}
                    max={40}
                    value={config.vaapiQp}
                    onChange={(e) => update('vaapiQp', Number(e.target.value) || 20)}
                    className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono tabular-nums text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                  />
                </label>
              ) : (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#94A3B8]">CRF Quality (lower = better)</span>
                  <input
                    type="number"
                    min={0}
                    max={51}
                    value={config.videoCrf}
                    onChange={(e) => update('videoCrf', Number(e.target.value) || 18)}
                    className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono tabular-nums text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                  />
                </label>
              )}

              {isVaapi ? (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#94A3B8]">VAAPI Device Path</span>
                  <input
                    type="text"
                    value={config.vaapiDevice}
                    onChange={(e) => update('vaapiDevice', e.target.value)}
                    className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                  />
                </label>
              ) : (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#94A3B8]">Encoder Preset</span>
                  <select
                    value={config.videoPreset}
                    onChange={(e) => update('videoPreset', e.target.value)}
                    className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                  >
                    <option value="ultrafast">ultrafast</option>
                    <option value="veryfast">veryfast</option>
                    <option value="fast">fast</option>
                    <option value="medium">medium</option>
                    <option value="slow">slow</option>
                  </select>
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">Audio Bitrate ({config.audioEncoder})</span>
                <select
                  value={config.audioBitrate}
                  onChange={(e) => update('audioBitrate', e.target.value)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                >
                  <option value="128k">128k</option>
                  <option value="192k">192k</option>
                  <option value="256k">256k</option>
                  <option value="320k">320k</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">Output Filename Suffix</span>
                <input
                  type="text"
                  value={config.outputSuffix}
                  onChange={(e) => update('outputSuffix', e.target.value)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">
                  Output Directory (blank = next to video, or ~~exe_dir/exports)
                </span>
                <input
                  type="text"
                  value={config.outputDir}
                  placeholder="~~exe_dir/exports"
                  onChange={(e) => update('outputDir', e.target.value)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] placeholder-[#475569] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Portable Binaries & Preview */}
          <div className="p-5 space-y-3">
            <h3 className="text-xs font-semibold text-[#E2E8F0]">
              Portable Folder & ffplay Preview
            </h3>
            <p className="text-xs text-[#94A3B8]">
              Resolves ffmpeg, ffprobe, and ffplay directly from the folder containing mpv.exe
              before falling back to system PATH. Works when double-clicking video files from any
              drive or folder.
            </p>
            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoResolvePortableBins}
                  onChange={(e) => update('autoResolvePortableBins', e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0B0E14] accent-[#E59A3C]"
                />
                Auto-detect ffmpeg / ffprobe / ffplay next to mpv
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.previewAfterExport}
                  onChange={(e) => update('previewAfterExport', e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0B0E14] accent-[#E59A3C]"
                />
                Auto-open exported clip in ffplay on completion
              </label>
            </div>
          </div>

          {/* Speed & Snapping */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[#E2E8F0]">
              Speed & Timeline Behavior
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">UI Scale (0.5–2.5)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.5}
                  max={2.5}
                  value={config.uiScale}
                  onChange={(e) => update('uiScale', Number(e.target.value) || 1.0)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono tabular-nums text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">Speed Step</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={1}
                  value={config.speedStep}
                  onChange={(e) => update('speedStep', Number(e.target.value) || 0.25)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono tabular-nums text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">Speed Presets</span>
                <input
                  type="text"
                  value={config.speedPresets}
                  onChange={(e) => update('speedPresets', e.target.value)}
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-[#94A3B8]">KF Snap (sec)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={3}
                  value={config.snapThresholdSec}
                  onChange={(e) =>
                    update('snapThresholdSec', Number(e.target.value) || 0.75)
                  }
                  className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono tabular-nums text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.snapToKeyframes}
                  onChange={(e) => update('snapToKeyframes', e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0B0E14] accent-[#E59A3C]"
                />
                Enable Snap to Keyframes by default
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipExcludedInPreview}
                  onChange={(e) => update('skipExcludedInPreview', e.target.checked)}
                  className="h-4 w-4 rounded border-[#334155] bg-[#0B0E14] accent-[#E59A3C]"
                />
                Skip excluded sections during live preview
              </label>
            </div>
          </div>

          {/* Hotkeys */}
          <div className="p-5 space-y-4">
            <h3 className="text-xs font-semibold text-[#E2E8F0]">Primary Hotkeys</h3>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
              {(
                [
                  ['toggleKey', 'Toggle UI'],
                  ['splitKey', 'Split'],
                  ['setStartKey', 'Set In'],
                  ['setEndKey', 'Set Out'],
                  ['deleteKey', 'Cut/Drop'],
                  ['previewExportKey', 'ffplay'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="block space-y-1.5">
                  <span className="text-xs text-[#94A3B8]">{label}</span>
                  <input
                    type="text"
                    value={config[field]}
                    onChange={(e) => update(field, e.target.value)}
                    className="w-full rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#E59A3C] focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right script-opts/trimmer.conf Output */}
      <div className="lg:col-span-5 flex flex-col rounded-lg border border-[#232B38] bg-[#131822]">
        <div className="flex items-center justify-between border-b border-[#232B38] px-5 py-4">
          <div>
            <h2 className="font-mono text-sm font-semibold text-[#F1F5F9]">
              script-opts/trimmer.conf
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Optional mpv override file read by mp.options
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyConf}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] whitespace-nowrap shrink-0"
          >
            {copiedConf ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                Copy
              </>
            )}
          </button>
        </div>

        <div className="flex-1 p-5 flex flex-col justify-between gap-4">
          <pre className="overflow-x-auto rounded-md border border-[#1E2633] bg-[#0B0E14] p-4 font-mono text-xs leading-6 text-[#CBD5E1]">
            {confText}
          </pre>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadConf}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-md border border-[#232B38] bg-[#0B0E14] px-4 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#94A3B8]" />
              Download trimmer.conf
            </button>
            <button
              type="button"
              onClick={onDownloadLua}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-[#E59A3C] px-4 py-2 text-xs font-semibold text-[#0B0E14] transition-colors hover:bg-[#F0AD56] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download trimmer.lua
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
