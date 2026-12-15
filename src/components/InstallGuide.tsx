import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { TrimmerConfig } from '../lib/trimmerEngine';

interface InstallGuideProps {
  config: TrimmerConfig;
}

const PORTABLE_TREE = `mpv-portable/
├── mpv.exe
├── ffmpeg.exe
├── ffprobe.exe
├── ffplay.exe
├── register-portable-mpv.bat   (optional: double-click video files)
└── portable_config/
    ├── mpv.conf
    ├── script-opts/
    │   └── trimmer.conf        (optional)
    └── scripts/
        └── trimmer.lua`;

const PORTABLE_MPV_CONF = `# Place at mpv-portable/portable_config/mpv.conf
keep-open=yes
osc=yes
osd-font-size=32`;

const WINDOWS_REGISTER_BAT = `@echo off
setlocal
set "MPV_EXE=%~dp0mpv.exe"
if not exist "%MPV_EXE%" (
  echo mpv.exe not found next to this script!
  pause
  exit /b 1
)

echo Registering portable mpv for double-click video playback (current user)...
reg add "HKCU\\Software\\Classes\\mpv.portable\\shell\\open\\command" /ve /d "\\"%MPV_EXE%\\" -- \\"%%1\\"" /f >nul

for %%E in (.mp4 .mkv .webm .mov .avi .m4v .ts .flv .wmv) do (
  reg add "HKCU\\Software\\Classes\\%%E\\OpenWithProgids" /v "mpv.portable" /t REG_NONE /d "" /f >nul
)

echo Done! Right-click any video -> Open with -> Choose another app -> mpv (Always).
pause`;

export function InstallGuide({ config }: InstallGuideProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const downloadBat = () => {
    const blob = new Blob([WINDOWS_REGISTER_BAT.replace(/\n/g, '\r\n') + '\r\n'], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'register-portable-mpv.bat';
    a.click();
    URL.revokeObjectURL(url);
  };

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
    { key: config.previewExportKey, scope: 'Editor Open', action: 'Preview last exported video in portable ffplay' },
    { key: 'Esc', scope: 'Editor Open', action: 'Close trimmer OSD and restore normal mpv keybinds' },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-6 space-y-6">
        <section className="rounded-lg border border-[#232B38] bg-[#131822] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            01. Portable Folder Layout (No System PATH Required)
          </h2>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Create a folder named <code className="font-mono text-[#F1F5F9]">portable_config</code>{' '}
            directly next to <code className="font-mono text-[#F1F5F9]">mpv.exe</code>.{' '}
            <code className="font-mono text-[#F1F5F9]">trimmer.lua</code> automatically detects{' '}
            <code className="font-mono text-[#F1F5F9]">ffmpeg.exe</code>,{' '}
            <code className="font-mono text-[#F1F5F9]">ffprobe.exe</code>, and{' '}
            <code className="font-mono text-[#F1F5F9]">ffplay.exe</code> in the same directory as{' '}
            <code className="font-mono text-[#F1F5F9]">mpv.exe</code> via{' '}
            <code className="font-mono text-[#F1F5F9]">~~exe_dir/</code> and parent config paths.
          </p>

          <pre className="overflow-x-auto rounded-md border border-[#1E2633] bg-[#0B0E14] p-4 font-mono text-xs leading-6 text-[#E2E8F0]">
            {PORTABLE_TREE}
          </pre>
        </section>

        <section className="rounded-lg border border-[#232B38] bg-[#131822] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              02. Double-Click Video Files in Windows Explorer
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText('bat', WINDOWS_REGISTER_BAT)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0B0E14] px-2.5 py-1 text-xs font-medium text-[#E2E8F0] hover:border-[#334155] whitespace-nowrap"
              >
                {copiedId === 'bat' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                    Copy .bat
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={downloadBat}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#E59A3C] px-2.5 py-1 text-xs font-semibold text-[#0B0E14] hover:bg-[#F0AD56] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download .bat
              </button>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[#94A3B8]">
            When you double-click a video anywhere on your PC, Windows launches{' '}
            <code className="font-mono text-[#F1F5F9]">mpv.exe</code> with a different working
            directory. <code className="font-mono text-[#F1F5F9]">trimmer.lua</code> resolves
            absolute media paths automatically and saves trimmed outputs right next to the video you
            double-clicked (or into <code className="font-mono text-[#F1F5F9]">~~exe_dir/exports</code>{' '}
            if configured).
          </p>

          <pre className="overflow-x-auto rounded-md border border-[#1E2633] bg-[#0B0E14] p-4 font-mono text-[11.5px] leading-5 text-[#CBD5E1]">
            {WINDOWS_REGISTER_BAT}
          </pre>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#E2E8F0]">
                Recommended portable_config/mpv.conf (keeps window open at clip end)
              </span>
              <button
                type="button"
                onClick={() => copyText('mpvconf', PORTABLE_MPV_CONF)}
                className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                {copiedId === 'mpvconf' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-md border border-[#1E2633] bg-[#0B0E14] p-3 font-mono text-xs leading-5 text-[#CBD5E1]">
              {PORTABLE_MPV_CONF}
            </pre>
          </div>
        </section>
      </div>

      {/* Right Keybindings Reference Table */}
      <div className="lg:col-span-6 space-y-6">
        <div className="rounded-lg border border-[#232B38] bg-[#131822]">
          <div className="border-b border-[#232B38] px-5 py-4">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Keybind Lifecycle Reference
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Forced bindings attach only while the OSD is open and cleanly detach on close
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

        <section className="rounded-lg border border-[#232B38] bg-[#131822] p-6 space-y-3">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            03. Smart Export & Portable Binary Resolution Order
          </h2>
          <ol className="list-decimal list-inside space-y-2 text-sm text-[#CBD5E1]">
            <li>
              Checks <code className="font-mono text-xs text-[#F1F5F9]">~~exe_dir/</code> (exact
              folder containing <code className="font-mono text-xs">mpv.exe</code>) for{' '}
              <code className="font-mono text-xs">ffmpeg.exe</code>,{' '}
              <code className="font-mono text-xs">ffprobe.exe</code>, and{' '}
              <code className="font-mono text-xs">ffplay.exe</code>.
            </li>
            <li>
              Checks parent of <code className="font-mono text-xs text-[#F1F5F9]">portable_config/</code>,
              script ancestor folders, and <code className="font-mono text-xs">bin/</code> or{' '}
              <code className="font-mono text-xs">ffmpeg/bin/</code> subfolders.
            </li>
            <li>
              Falls back automatically to system <code className="font-mono text-xs">PATH</code> if
              run on a non-portable system.
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}
