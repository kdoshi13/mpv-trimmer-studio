import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, RefreshCw } from 'lucide-react';
import rawSetupPs1 from '../../portable_config/setup-trimmer.ps1?raw';
import rawSetupSh from '../../portable_config/setup-trimmer.sh?raw';
import { TrimmerConfig } from '../lib/trimmerEngine';
import {
  detectClientPlatform,
  DownloadEntry,
  fetchLatestGitHubRelease,
  GitHubRepoId,
  PLATFORM_DOWNLOADS,
  PlatformId,
  ResolvedReleaseInfo,
  resolveEntryDownloadUrl,
} from '../lib/downloads';

interface InstallGuideProps {
  config: TrimmerConfig;
}

interface PlatformSetupGuide {
  normalTitle: string;
  normalPath: string;
  normalSummary: string;
  normalTree: string;
  normalSteps: string[];
  portableTitle: string;
  portableSummary: string;
  portableTree: string;
  portableSteps: string[];
  platformTipTitle: string;
  platformTipBody: string;
  platformCommand?: { label: string; command: string };
}

const PLATFORM_GUIDES: Record<PlatformId, PlatformSetupGuide> = {
  windows: {
    normalTitle: 'Windows — Standard Installation',
    normalPath: '%APPDATA%\\mpv\\',
    normalSummary:
      'Use this when mpv and FFmpeg are installed normally (via WinGet, Scoop, or system PATH).',
    normalTree: `%APPDATA%\\mpv\\
├── mpv.conf
├── input.conf
├── script-opts\\
│   └── trimmer.conf        (optional)
└── scripts\\
    └── trimmer.lua`,
    normalSteps: [
      'Install mpv and FFmpeg (WinGet / Scoop puts mpv, ffmpeg, ffprobe, and ffplay on PATH automatically).',
      'Press Win+R, open %APPDATA%\\mpv\\, and copy trimmer.lua into scripts\\ plus mpv.conf, input.conf, and script-opts\\trimmer.conf.',
      'Double-click any video file or open with mpv, then press Ctrl+t to open the trimmer.',
    ],
    portableTitle: 'Windows — Portable Folder',
    portableSummary:
      'Keep mpv.exe, ffmpeg.exe, ffprobe.exe, ffplay.exe, and portable_config\\ together in one folder on any drive or USB.',
    portableTree: `mpv-portable\\
├── mpv.exe
├── ffmpeg.exe
├── ffprobe.exe
├── ffplay.exe
├── register-portable-mpv.bat   (optional: double-click video files)
└── portable_config\\
    ├── mpv.conf
    ├── input.conf                (disables mouse double-click fullscreen)
    ├── script-opts\\
    │   └── trimmer.conf        (optional)
    └── scripts\\
        └── trimmer.lua`,
    portableSteps: [
      'Extract mpv.exe, ffmpeg.exe, ffprobe.exe, and ffplay.exe into the same mpv-portable\\ folder.',
      'Place portable_config\\ directly beside mpv.exe. trimmer.lua auto-detects FFmpeg binaries via ~~exe_dir/.',
      'Run register-portable-mpv.bat once if you want Windows Explorer double-clicks to launch portable mpv.',
    ],
    platformTipTitle: 'Double-Click Video Files & Portable Config (Windows)',
    platformTipBody:
      'Windows launches mpv.exe with a different working directory when double-clicking videos. trimmer.lua resolves absolute paths automatically and saves exports beside the source video (or ~~exe_dir/exports).',
  },
  macos: {
    normalTitle: 'macOS — Standard Installation',
    normalPath: '~/.config/mpv/',
    normalSummary:
      'Use this with Homebrew or a standard mpv.app install in /Applications when FFmpeg is on your shell PATH.',
    normalTree: `~/.config/mpv/
├── mpv.conf
├── input.conf
├── script-opts/
│   └── trimmer.conf        (optional)
└── scripts/
    └── trimmer.lua`,
    normalSteps: [
      'Run brew install mpv ffmpeg (installs mpv, ffmpeg, ffprobe, and ffplay onto /opt/homebrew/bin or /usr/local/bin).',
      'Copy trimmer.lua to ~/.config/mpv/scripts/trimmer.lua and put mpv.conf, input.conf, and script-opts/trimmer.conf in ~/.config/mpv/.',
      'Open any video with mpv or mpv.app and press Ctrl+t to launch the visual trimmer.',
    ],
    portableTitle: 'macOS — Portable Folder or Self-Contained mpv.app',
    portableSummary:
      'Place portable_config/ and the static ffmpeg, ffprobe, and ffplay binaries directly inside mpv.app/Contents/MacOS/ or a portable folder.',
    portableTree: `mpv.app/Contents/MacOS/     (or mpv-portable/)
├── mpv
├── ffmpeg
├── ffprobe
├── ffplay
└── portable_config/
    ├── mpv.conf
    ├── input.conf            (disables mouse double-click fullscreen)
    ├── script-opts/
    │   └── trimmer.conf    (optional)
    └── scripts/
        └── trimmer.lua`,
    portableSteps: [
      'Copy static ffmpeg, ffprobe, and ffplay binaries next to the mpv binary inside mpv.app/Contents/MacOS/ (or your portable folder).',
      'Make binaries executable and clear macOS Gatekeeper quarantine with the terminal command below.',
      'Place portable_config/ next to mpv; trimmer.lua auto-resolves binaries from ~~exe_dir/ without Homebrew.',
    ],
    platformTipTitle: 'macOS Permissions & Gatekeeper Note',
    platformTipBody:
      'Downloaded static macOS zip binaries are quarantined by Gatekeeper until cleared and marked executable. Also check mpv.conf (keep-open=yes) so finished clips stay open for trimming.',
    platformCommand: {
      label: 'Allow portable macOS ffmpeg / ffprobe / ffplay binaries',
      command: 'chmod +x ffmpeg ffprobe ffplay && xattr -dr com.apple.quarantine .',
    },
  },
  linux: {
    normalTitle: 'Linux — Standard Installation or Flatpak',
    normalPath: '~/.config/mpv/',
    normalSummary:
      'Use this with distro packages (apt, dnf, pacman) or Flatpak mpv.',
    normalTree: `~/.config/mpv/              (Flatpak: ~/.var/app/io.mpv.Mpv/config/mpv/)
├── mpv.conf
├── input.conf
├── script-opts/
│   └── trimmer.conf        (optional)
├── scripts/
│   └── trimmer.lua
└── bin/                    (optional Flatpak/custom ffmpeg location)`,
    normalSteps: [
      'Install mpv and ffmpeg from your distro repository (apt, dnf, or pacman), or install Flatpak io.mpv.Mpv.',
      'Copy trimmer.lua into ~/.config/mpv/scripts/ (or ~/.var/app/io.mpv.Mpv/config/mpv/scripts/ for Flatpak) along with mpv.conf, input.conf, and script-opts/trimmer.conf.',
      'For Flatpak sandboxed mpv, drop static ffmpeg, ffprobe, and ffplay inside its config/mpv/bin/ folder if host PATH is isolated.',
    ],
    portableTitle: 'Linux — Portable Folder Setup',
    portableSummary:
      'Bundle static ffmpeg, ffprobe, ffplay, and portable_config/ beside a portable mpv executable (or launch system mpv with --config-dir).',
    portableTree: `mpv-portable/
├── mpv                     (or launch system mpv with --config-dir=./portable_config)
├── ffmpeg
├── ffprobe
├── ffplay
└── portable_config/
    ├── mpv.conf
    ├── input.conf            (disables mouse double-click fullscreen)
    ├── script-opts/
    │   └── trimmer.conf    (optional)
    └── scripts/
        └── trimmer.lua`,
    portableSteps: [
      'Extract static ffmpeg, ffprobe, and ffplay binaries into mpv-portable/ beside mpv (or into portable_config/../bin/).',
      'Mark binaries executable (chmod +x) so mpv can spawn ffprobe keyframes and ffmpeg exports.',
      'Run ./mpv video.mp4 (or mpv --config-dir=./portable_config video.mp4); trimmer.lua auto-detects nearby binaries.',
    ],
    platformTipTitle: 'Linux Portable Launch Tip',
    platformTipBody:
      'On Linux portable setups using system mpv instead of a standalone mpv binary, pass --config-dir=./portable_config so mpv loads portable_config/ and trimmer.lua resolves binaries beside it.',
    platformCommand: {
      label: 'Make portable binaries executable & run portable config',
      command: 'chmod +x ffmpeg ffprobe ffplay && mpv --config-dir=./portable_config video.mp4',
    },
  },
};

const PORTABLE_MPV_CONF = `# Place in <mpv-config-dir>/mpv.conf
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

for %%E in (.mp4 .mkv .webm .mov .avi .m4v .flv .wmv .asf .mpg .mpeg .vob .ts .m2ts .mts .ogv .3gp .mxf .rmvb .wtv .dv .gif .webp) do (
  reg add "HKCU\\Software\\Classes\\%%E\\OpenWithProgids" /v "mpv.portable" /t REG_NONE /d "" /f >nul
)

echo Done! Right-click any video -> Open with -> Choose another app -> mpv (Always).
pause`;

const PLATFORM_ORDER: PlatformId[] = ['windows', 'macos', 'linux'];
const RELEASE_STALE_MS = 60_000;

interface DownloadEntryListProps {
  title: string;
  subtitle: string;
  entries: DownloadEntry[];
  releases: Partial<Record<GitHubRepoId, ResolvedReleaseInfo>>;
  resolvingId: string | null;
  onLiveClick: (e: React.MouseEvent<HTMLAnchorElement>, entry: DownloadEntry) => void;
}

function DownloadEntryList({
  title,
  subtitle,
  entries,
  releases,
  resolvingId,
  onLiveClick,
}: DownloadEntryListProps) {
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-display text-sm font-semibold text-[var(--studio-text-strong)]">
          {title}
        </h3>
        <p className="mt-0.5 text-xs text-[var(--studio-muted)]">{subtitle}</p>
      </div>
      <div className="divide-y divide-[var(--studio-border)] border-y border-[var(--studio-border)]">
        {entries.map((entry) => {
          const { href, tag, isDirectAsset } = resolveEntryDownloadUrl(entry, releases);
          const isResolving = resolvingId === entry.id;
          return (
            <div
              key={entry.id}
              className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-[var(--studio-text-strong)]">
                  {entry.label}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--studio-muted)]">
                  <span>{entry.arch}</span>
                  <span aria-hidden="true">·</span>
                  <span>{entry.format}</span>
                  {tag && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--studio-accent)]">{tag}</span>
                    </>
                  )}
                </div>
                <p className="text-xs leading-snug text-[var(--studio-muted)]">
                  {entry.note}
                </p>
              </div>

              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => onLiveClick(e, entry)}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  entry.recommended
                    ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)]'
                    : 'border border-[var(--studio-border)] bg-[var(--studio-bg)] text-[var(--studio-text)] hover:border-[var(--studio-muted)]'
                }`}
              >
                {isDirectAsset ? (
                  <Download className="h-3.5 w-3.5" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5" />
                )}
                {isResolving ? 'Resolving...' : 'Download Latest'}
              </a>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InstallGuide({ config }: InstallGuideProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [platform, setPlatform] = useState<PlatformId>(() => detectClientPlatform());
  const [releases, setReleases] = useState<Partial<Record<GitHubRepoId, ResolvedReleaseInfo>>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const lastFetchedRef = useRef<Partial<Record<GitHubRepoId, number>>>({});

  const refreshReleases = useCallback(async () => {
    setRefreshing(true);
    const [official, shinchiro] = await Promise.all([
      fetchLatestGitHubRelease('mpv-official'),
      fetchLatestGitHubRelease('mpv-shinchiro'),
    ]);
    const now = Date.now();
    setReleases((prev) => {
      const next = { ...prev };
      if (official) {
        next['mpv-official'] = official;
        lastFetchedRef.current['mpv-official'] = now;
      }
      if (shinchiro) {
        next['mpv-shinchiro'] = shinchiro;
        lastFetchedRef.current['mpv-shinchiro'] = now;
      }
      return next;
    });
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void refreshReleases();
  }, [refreshReleases]);

  const handleLiveDownloadClick = async (
    e: React.MouseEvent<HTMLAnchorElement>,
    entry: DownloadEntry
  ) => {
    if (!entry.githubAsset || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    const repo = entry.githubAsset.repo;
    const lastFetched = lastFetchedRef.current[repo] ?? 0;
    const isFresh = Boolean(releases[repo]) && Date.now() - lastFetched < RELEASE_STALE_MS;
    if (isFresh) return;

    e.preventDefault();
    setResolvingId(entry.id);
    const latest = await fetchLatestGitHubRelease(repo);
    setResolvingId(null);

    let targetUrl = entry.githubAsset.fallbackUrl;
    if (latest) {
      lastFetchedRef.current[repo] = Date.now();
      setReleases((prev) => ({ ...prev, [repo]: latest }));
      targetUrl = resolveEntryDownloadUrl(entry, { [repo]: latest }).href;
    }
    window.location.assign(targetUrl);
  };

  const activeDownloads = PLATFORM_DOWNLOADS[platform];
  const activeGuide = PLATFORM_GUIDES[platform];

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const downloadTextFile = (filename: string, content: string, useCrlf = false) => {
    const normalized = useCrlf
      ? content.replace(/\r?\n/g, '\r\n')
      : content.replace(/\r\n/g, '\n');
    const blob = new Blob([normalized.endsWith('\n') ? normalized : normalized + (useCrlf ? '\r\n' : '\n')], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadBat = () => downloadTextFile('register-portable-mpv.bat', WINDOWS_REGISTER_BAT, true);

  const autoScriptName = platform === 'windows' ? 'setup-trimmer.ps1' : 'setup-trimmer.sh';
  const autoScriptContent = platform === 'windows' ? rawSetupPs1 : rawSetupSh;
  const autoScriptRunCmd =
    platform === 'windows'
      ? 'powershell -ExecutionPolicy Bypass -File .\\setup-trimmer.ps1'
      : 'chmod +x setup-trimmer.sh && ./setup-trimmer.sh';

  const hotkeys = [
    { key: config.toggleKey, scope: 'Global', action: 'Toggle visual trimmer OSD on or off' },
    { key: config.splitKey, scope: 'Editor Open', action: 'Split section under playhead into two adjacent sections' },
    { key: config.setStartKey, scope: 'Editor Open', action: 'Set active section start boundary to current playhead' },
    { key: config.setEndKey, scope: 'Editor Open', action: 'Set active section end boundary to current playhead' },
    { key: config.deleteKey, scope: 'Editor Open', action: 'Cut/Drop section (or Ripple Delete when Ripple mode is ON)' },
    { key: `Shift+${config.deleteKey}`, scope: 'Editor Open', action: 'Force Ripple Delete active section and collapse timeline' },
    { key: config.rippleKey, scope: 'Editor Open', action: 'Toggle Ripple Edit mode (edits close gaps instead of CUT blocks)' },
    { key: 'Ctrl+z / Ctrl+y', scope: 'Editor Open', action: 'Undo / Redo timeline edits (up to 50 steps)' },
    { key: '= / - / 0 / Alt+Wheel', scope: 'Editor Open', action: 'Zoom timeline in (up to 64x), out, or reset 1.0x' },
    { key: config.speedKey, scope: 'Editor Open', action: 'Type custom numeric section speed (0-9, ., Enter)' },
    { key: config.joinKey, scope: 'Editor Open', action: 'Add / combine another video clip onto the timeline (file picker or playlist)' },
    { key: `${config.moveLeftKey} / ${config.moveRightKey}`, scope: 'Editor Open', action: 'Move active section earlier or later (or drag section horizontally)' },
    { key: 'Space', scope: 'Editor Open', action: 'Play / Pause preview across combined clips' },
    { key: 'Left / Right', scope: 'Editor Open', action: 'Step -1f / +1f (Shift: +-1ms, Ctrl: +-10ms)' },
    { key: 'Up / Down', scope: 'Editor Open', action: 'Jump to previous or next timeline section' },
    { key: 'Wheel / Shift+Wheel', scope: 'Editor Open', action: 'Scroll 1s, Shift=1f, Ctrl=1ms, Alt=Zoom timeline' },
    { key: 'k', scope: 'Editor Open', action: 'Toggle Snap to Keyframes on/off' },
    { key: 'l', scope: 'Editor Open', action: 'Toggle A-B loop across the active section' },
    { key: 'm', scope: 'Editor Open', action: 'Toggle Mute Audio (-an) for preview and export' },
    { key: 'a', scope: 'Editor Open', action: 'Cycle active audio track (aid) for preview and export' },
    { key: config.exportModeKey, scope: 'Editor Open', action: 'Cycle export pipeline mode (auto / copy / reencode)' },
    { key: config.sizePresetKey, scope: 'Editor Open', action: 'Cycle Discord / share target file-size cap (Off, 8, 10, 25, 50, 100 MB)' },
    { key: config.subtitleKey, scope: 'Editor Open', action: 'Cycle subtitle handling (drop / keep / burn-in)' },
    { key: config.osdPosKey, scope: 'Editor Open', action: 'Toggle OSD dock between Top and Bottom (or drag header bar)' },
    { key: config.avoidOverlapKey, scope: 'Editor Open', action: 'Toggle No-Overlap video margin beside Top/Bottom OSD dock' },
    { key: config.saveConfKey, scope: 'Editor Open', action: 'Save current live UI & export settings back to script-opts/trimmer.conf' },
    { key: 'Enter', scope: 'Editor Open', action: 'Run asynchronous FFmpeg export (combines clips & arranged order)' },
    { key: config.previewExportKey, scope: 'Editor Open', action: 'Preview last exported video in portable ffplay' },
    { key: config.themeKey, scope: 'Editor Open', action: 'Cycle OSD color theme (Amber, Cyan, Emerald, Violet, Rose, Light)' },
    { key: `${config.helpKey} / ? / F1`, scope: 'Editor Open', action: 'Open or close the built-in in-OSD Help & Reference page' },
    { key: '1 / 2 / Tab', scope: 'Help Open', action: 'Switch Help tabs on compact or small windows' },
    { key: 'MBTN_LEFT_DBL', scope: 'Disabled', action: 'Left mouse double-click fullscreen is disabled (press f for fullscreen)' },
    { key: 'Esc', scope: 'Editor Open', action: 'Close Help page first, or close trimmer OSD and restore mpv keybinds' },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Full-width Platform Downloads Card */}
      <section className="lg:col-span-12 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
              Download mpv &amp; FFmpeg
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Every link resolves dynamically to the newest upstream build or rolling server redirect whenever clicked.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Operating System"
              className="inline-flex rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-1"
            >
              {PLATFORM_ORDER.map((id) => {
                const active = platform === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPlatform(id)}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)] font-semibold'
                        : 'text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                    }`}
                  >
                    {PLATFORM_DOWNLOADS[id].label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void refreshReleases()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] disabled:opacity-60 whitespace-nowrap"
              title="Re-fetch latest release tags from GitHub"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <DownloadEntryList
            title={`mpv Player (${activeDownloads.label})`}
            subtitle="Live-resolved from official mpv-player/mpv & rolling maintainer mirrors"
            entries={activeDownloads.mpv}
            releases={releases}
            resolvingId={resolvingId}
            onLiveClick={handleLiveDownloadClick}
          />
          <DownloadEntryList
            title={`FFmpeg Suite (${activeDownloads.label})`}
            subtitle="ffmpeg, ffprobe (keyframe snap), and ffplay (clip preview) via rolling latest URLs"
            entries={activeDownloads.ffmpeg}
            releases={releases}
            resolvingId={resolvingId}
            onLiveClick={handleLiveDownloadClick}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-[var(--studio-border)] pt-4 md:grid-cols-2">
          {activeDownloads.packageManagers.map((pm) => {
            const copyKey = `pm-${platform}-${pm.label}`;
            return (
              <div
                key={copyKey}
                className="flex items-center justify-between gap-3 py-1"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--studio-muted)]">
                    {pm.label}
                  </div>
                  <code className="mt-0.5 block truncate font-mono text-xs text-[var(--studio-text)]">
                    {pm.command}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(copyKey, pm.command)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
                >
                  {copiedId === copyKey ? (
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
            );
          })}
        </div>
      </section>

      <div className="lg:col-span-6 space-y-6">
        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
          <div className="p-6 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
                {activeGuide.normalTitle}
              </h2>
              <code className="font-mono text-xs text-[var(--studio-accent)]">
                {activeGuide.normalPath}
              </code>
            </div>
            <p className="text-sm leading-relaxed text-[var(--studio-muted)]">
              {activeGuide.normalSummary}
            </p>
          </div>
          <pre className="overflow-x-auto border-y border-[var(--studio-border)] bg-[var(--studio-stage)] px-6 py-4 font-mono text-xs leading-6 text-[var(--studio-text)]">
            {activeGuide.normalTree}
          </pre>
          <ol className="list-decimal list-inside space-y-1.5 p-6 text-xs leading-relaxed text-[var(--studio-subtle)]">
            {activeGuide.normalSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
          <div className="p-6 space-y-2">
            <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
              {activeGuide.portableTitle}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--studio-muted)]">
              {activeGuide.portableSummary}
            </p>
          </div>
          <pre className="overflow-x-auto border-y border-[var(--studio-border)] bg-[var(--studio-stage)] px-6 py-4 font-mono text-xs leading-6 text-[var(--studio-text)]">
            {activeGuide.portableTree}
          </pre>
          <ol className="list-decimal list-inside space-y-1.5 p-6 text-xs leading-relaxed text-[var(--studio-subtle)]">
            {activeGuide.portableSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 p-6">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
                Automated Setup Script ({autoScriptName})
              </h2>
              <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                Automatically backs up existing configs and installs Normal, Portable, or Flatpak setups
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText('autoscript', autoScriptContent)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
              >
                {copiedId === 'autoscript' ? (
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
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(autoScriptName, autoScriptContent, platform === 'windows')
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--studio-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download {autoScriptName}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--studio-border)] px-6 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--studio-muted)]">
                Run inside the extracted release folder or repository
              </div>
              <code className="mt-0.5 block truncate font-mono text-xs text-[var(--studio-text)]">
                {autoScriptRunCmd}
              </code>
            </div>
            <button
              type="button"
              onClick={() => copyText('autoscript-cmd', autoScriptRunCmd)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
            >
              {copiedId === 'autoscript-cmd' ? (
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

          <pre className="max-h-64 overflow-auto border-t border-[var(--studio-border)] bg-[var(--studio-stage)] px-6 py-4 font-mono text-[11px] leading-5 text-[var(--studio-subtle)]">
            {autoScriptContent}
          </pre>
        </section>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
          <div className="p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
                {activeGuide.platformTipTitle}
              </h2>
              {platform === 'windows' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('bat', WINDOWS_REGISTER_BAT)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
                  >
                    {copiedId === 'bat' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                        Copy .bat
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={downloadBat}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--studio-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .bat
                  </button>
                </div>
              )}
            </div>

            <p className="text-sm leading-relaxed text-[var(--studio-muted)]">
              {activeGuide.platformTipBody}
            </p>
          </div>

          {platform === 'windows' && (
            <pre className="overflow-x-auto border-t border-[var(--studio-border)] bg-[var(--studio-stage)] px-6 py-4 font-mono text-[11.5px] leading-5 text-[var(--studio-subtle)]">
              {WINDOWS_REGISTER_BAT}
            </pre>
          )}

          {activeGuide.platformCommand && (
            <div className="flex items-center justify-between gap-3 border-t border-[var(--studio-border)] px-6 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--studio-muted)]">
                  {activeGuide.platformCommand.label}
                </div>
                <code className="mt-0.5 block truncate font-mono text-xs text-[var(--studio-text)]">
                  {activeGuide.platformCommand.command}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('platform-cmd', activeGuide.platformCommand!.command)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
              >
                {copiedId === 'platform-cmd' ? (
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
          )}

          <div className="border-t border-[var(--studio-border)]">
            <div className="flex items-center justify-between px-6 py-3">
              <span className="text-xs font-medium text-[var(--studio-text)]">
                Recommended mpv.conf (keeps window open at clip end)
              </span>
              <button
                type="button"
                onClick={() => copyText('mpvconf', PORTABLE_MPV_CONF)}
                className="inline-flex items-center gap-1 text-xs text-[var(--studio-muted)] hover:text-[var(--studio-text)] whitespace-nowrap"
              >
                {copiedId === 'mpvconf' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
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
            <pre className="overflow-x-auto border-t border-[var(--studio-border)] bg-[var(--studio-stage)] px-6 py-4 font-mono text-xs leading-5 text-[var(--studio-subtle)]">
              {PORTABLE_MPV_CONF}
            </pre>
          </div>
        </section>
      </div>

      {/* Right Keybindings Reference Table */}
      <div className="lg:col-span-6 space-y-6">
        <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="border-b border-[var(--studio-border)] px-6 py-4">
            <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
              Keybind Lifecycle Reference
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Forced bindings attach only while the OSD is open and cleanly detach on close
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="px-6 py-3 font-medium">Key</th>
                  <th className="px-3 py-3 font-medium">Scope</th>
                  <th className="px-6 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {hotkeys.map((row) => (
                  <tr key={row.key} className="hover:bg-[var(--studio-surface-2)]/70">
                    <td className="px-6 py-2.5 font-mono font-semibold text-[var(--studio-accent)] whitespace-nowrap">
                      {row.key}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--studio-muted)] whitespace-nowrap">
                      {row.scope}
                    </td>
                    <td className="px-6 py-2.5 text-[var(--studio-text)]">{row.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-[var(--studio-text-strong)]">
            Smart Export &amp; Portable Binary Resolution
          </h2>
          <ol className="list-decimal list-inside space-y-2 text-sm text-[var(--studio-subtle)]">
            <li>
              Checks <code className="font-mono text-xs text-[var(--studio-text)]">~~exe_dir/</code>{' '}
              (exact folder containing{' '}
              <code className="font-mono text-xs">mpv.exe</code>) for{' '}
              <code className="font-mono text-xs">ffmpeg.exe</code>,{' '}
              <code className="font-mono text-xs">ffprobe.exe</code>, and{' '}
              <code className="font-mono text-xs">ffplay.exe</code>.
            </li>
            <li>
              Checks parent of{' '}
              <code className="font-mono text-xs text-[var(--studio-text)]">portable_config/</code>,
              script ancestor folders, and{' '}
              <code className="font-mono text-xs">bin/</code> or{' '}
              <code className="font-mono text-xs">ffmpeg/bin/</code> subfolders.
            </li>
            <li>
              Falls back automatically to system{' '}
              <code className="font-mono text-xs">PATH</code> if run on a non-portable system.
            </li>
            <li>
              Trims virtually any video format by matching codecs to{' '}
              <code className="font-mono text-xs">mp4/mkv/webm/avi/wmv/ogv/mpg/ts/mxf/gif</code>,
              supporting hardware GPU encoders (<code className="font-mono text-xs">NVENC / QSV / AMF / VideoToolbox / VAAPI</code>),
              target file-size bitrate caps, subtitle drop/keep/burn-in, and auto-retrying failed
              stream copies via Filtergraph (remuxing read-only{' '}
              <code className="font-mono text-xs">rmvb/wtv/bik/dv/h264</code> inputs to{' '}
              <code className="font-mono text-xs">fallback_format</code>).
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}
