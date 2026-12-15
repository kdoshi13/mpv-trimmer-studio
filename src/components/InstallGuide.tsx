import React from 'react';
import { TrimmerConfig } from '../lib/trimmerEngine';

interface InstallGuideProps {
  config: TrimmerConfig;
}

export function InstallGuide({ config }: InstallGuideProps) {
  const hotkeys = [
    { key: config.toggleKey, scope: 'Global', action: 'Toggle visual trimmer OSD on or off' },
    { key: config.splitKey, scope: 'Editor Open', action: 'Split section under playhead into two adjacent sections' },
    { key: config.setStartKey, scope: 'Editor Open', action: 'Set active section start boundary to current playhead' },
    { key: config.setEndKey, scope: 'Editor Open', action: 'Set active section end boundary to current playhead' },
    { key: config.deleteKey, scope: 'Editor Open', action: 'Toggle Exclude / Restore on the active section' },
    { key: 'Space', scope: 'Editor Open', action: 'Play / Pause preview' },
    { key: 'Left / Right', scope: 'Editor Open', action: 'Step backward or forward exactly 1 frame' },
    { key: 'Up / Down', scope: 'Editor Open', action: 'Jump to previous or next timeline section' },
    { key: 'k', scope: 'Editor Open', action: 'Toggle Snap to Keyframes on/off' },
    { key: 'l', scope: 'Editor Open', action: 'Toggle A-B loop across the active section' },
    { key: 'm', scope: 'Editor Open', action: 'Toggle Mute Audio (-an) for preview and export' },
    { key: 'a', scope: 'Editor Open', action: 'Cycle active audio track (aid) for preview and export' },
    { key: 'Enter', scope: 'Editor Open', action: 'Run asynchronous FFmpeg export (auto Copy vs Filtergraph)' },
    { key: 'Esc', scope: 'Editor Open', action: 'Close trimmer OSD and restore normal mpv keybinds' },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-6 space-y-6">
        <section className="rounded-lg border border-[#232B38] bg-[#131822] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            01. Install the Lua Script
          </h2>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Place <code className="font-mono text-[#F1F5F9]">trimmer.lua</code> inside your mpv
            scripts directory. mpv loads every Lua file in this folder automatically on startup.
          </p>

          <div className="space-y-3 font-mono text-xs">
            <div className="rounded-md border border-[#1E2633] bg-[#0B0E14] p-3.5">
              <div className="mb-1 text-[#94A3B8] font-sans font-medium">Linux & macOS</div>
              <div className="text-[#E2E8F0]">~/.config/mpv/scripts/trimmer.lua</div>
            </div>
            <div className="rounded-md border border-[#1E2633] bg-[#0B0E14] p-3.5">
              <div className="mb-1 text-[#94A3B8] font-sans font-medium">Windows</div>
              <div className="text-[#E2E8F0]">%APPDATA%\mpv\scripts\trimmer.lua</div>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[#232B38] bg-[#131822] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            02. Prerequisites & Smart Export Rules
          </h2>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Ensure <code className="font-mono text-[#F1F5F9]">ffmpeg</code> and{' '}
            <code className="font-mono text-[#F1F5F9]">ffprobe</code> are available on your system{' '}
            <code className="font-mono text-[#F1F5F9]">PATH</code> (or point{' '}
            <code className="font-mono text-[#F1F5F9]">ffmpeg_path</code> /{' '}
            <code className="font-mono text-[#F1F5F9]">ffprobe_path</code> to their absolute paths
            in <code className="font-mono text-[#F1F5F9]">script-opts/trimmer.conf</code>).
          </p>
          <ul className="space-y-2.5 text-sm text-[#CBD5E1]">
            <li>
              <span className="font-medium text-[#F1F5F9]">Lossless Stream Copy:</span> Selected
              automatically when exporting a single kept section at{' '}
              <span className="font-mono tabular-nums">1.0x</span> speed. Completes near-instantly
              without re-encoding.
            </li>
            <li>
              <span className="font-medium text-[#F1F5F9]">Filtergraph Pipeline:</span> Selected
              automatically whenever multiple kept sections are stitched or any section uses custom
              speed. Chains <code className="font-mono text-xs">atempo=2.0</code> or{' '}
              <code className="font-mono text-xs">atempo=0.5</code> filters so pitch remains intact
              across speeds from <span className="font-mono tabular-nums">0.25x</span> to{' '}
              <span className="font-mono tabular-nums">8.0x</span>.
            </li>
            <li>
              <span className="font-medium text-[#F1F5F9]">Hardware Acceleration:</span> Switch{' '}
              <code className="font-mono text-xs">video_encoder</code> to{' '}
              <code className="font-mono text-xs">h264_vaapi</code> or{' '}
              <code className="font-mono text-xs">hevc_vaapi</code> in Options Config to enable
              automatic <code className="font-mono text-xs">format=nv12,hwupload</code> and{' '}
              <code className="font-mono text-xs">-vaapi_device</code> wiring.
            </li>
          </ul>
        </section>
      </div>

      {/* Right Keybindings Reference Table */}
      <div className="lg:col-span-6 rounded-lg border border-[#232B38] bg-[#131822]">
        <div className="border-b border-[#232B38] px-5 py-4">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            Keybind Lifecycle Reference
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Forced bindings are attached only while the OSD is open and cleanly removed on close
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#232B38] text-[#94A3B8]">
                <th className="px-5 py-3 font-medium">Key</th>
                <th className="px-3 py-3 font-medium">Scope</th>
                <th className="px-5 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2633]">
              {hotkeys.map((row) => (
                <tr key={row.key} className="hover:bg-[#1A212E]/70">
                  <td className="px-5 py-2.5 font-mono font-semibold text-[#E59A3C] whitespace-nowrap">
                    {row.key}
                  </td>
                  <td className="px-3 py-2.5 text-[#94A3B8] whitespace-nowrap">
                    {row.scope}
                  </td>
                  <td className="px-5 py-2.5 text-[#E2E8F0]">{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
