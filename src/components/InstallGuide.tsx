import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, RefreshCw } from 'lucide-react';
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

const PORTABLE_TREE = `mpv-portable/
├── mpv.exe
├── ffmpeg.exe
├── ffprobe.exe
├── ffplay.exe
├── register-portable-mpv.bat   (optional: double-click video files)
└── portable_config/
    ├── mpv.conf
    ├── input.conf                (disables mouse double-click fullscreen)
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
    <div className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--studio-text-strong)]">{title}</h3>
        <p className="mt-0.5 text-xs text-[var(--studio-muted)]">{subtitle}</p>
      </div>
      <div className="space-y-2.5">
        {entries.map((entry) => {
          const { href, tag, isDirectAsset } = resolveEntryDownloadUrl(entry, releases);
          const isResolving = resolvingId === entry.id;
          return (
            <div
              key={entry.id}
              className="flex flex-col gap-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-[var(--studio-text-strong)]">
                    {entry.label}
                  </span>
                  <span className="rounded bg-[var(--studio-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--studio-subtle)]">
                    {entry.arch}
                  </span>
                  <span className="rounded bg-[var(--studio-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--studio-muted)]">
                    {entry.format}
                  </span>
                  {tag && (
                    <span className="rounded border border-[var(--studio-accent)]/40 bg-[var(--studio-accent)]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--studio-accent)]">
                      {tag}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] leading-snug text-[var(--studio-muted)]">
                  {entry.note}
                </p>
              </div>

              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => onLiveClick(e, entry)}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
    { key: config.joinKey, scope: 'Editor Open', action: 'Add / combine another video clip onto the timeline (file picker or playlist)' },
    { key: `${config.moveLeftKey} / ${config.moveRightKey}`, scope: 'Editor Open', action: 'Move active section earlier or later (or drag section horizontally)' },
    { key: 'Space', scope: 'Editor Open', action: 'Play / Pause preview across combined clips' },
    { key: 'Left / Right', scope: 'Editor Open', action: 'Step backward or forward exactly 1 frame' },
    { key: 'Up / Down', scope: 'Editor Open', action: 'Jump to previous or next timeline section' },
    { key: 'Wheel / Shift+Wheel', scope: 'Editor Open', action: 'Scroll 1s through video, or step 1 frame with Shift' },
    { key: 'k', scope: 'Editor Open', action: 'Toggle Snap to Keyframes on/off' },
    { key: 'l', scope: 'Editor Open', action: 'Toggle A-B loop across the active section' },
    { key: 'm', scope: 'Editor Open', action: 'Toggle Mute Audio (-an) for preview and export' },
    { key: 'a', scope: 'Editor Open', action: 'Cycle active audio track (aid) for preview and export' },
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
      <section className="lg:col-span-12 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--studio-text-strong)]">
              00. Download Latest mpv &amp; FFmpeg (Always Up-to-Date)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
              Every link resolves dynamically to the newest upstream build or rolling server redirect whenever clicked.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Operating System"
              className="inline-flex rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-0.5"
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
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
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
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] disabled:opacity-60 whitespace-nowrap"
              title="Re-fetch latest release tags from GitHub"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {activeDownloads.packageManagers.map((pm) => {
            const copyKey = `pm-${platform}-${pm.label}`;
            return (
              <div
                key={copyKey}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[var(--studio-muted)]">
                    {pm.label}
                  </div>
                  <code className="block truncate font-mono text-xs text-[var(--studio-text)]">
                    {pm.command}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(copyKey, pm.command)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)]"
                >
                  {copiedId === copyKey ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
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
        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[var(--studio-text-strong)]">
            01. Portable Folder Layout (No System PATH Required)
          </h2>
          <p className="text-sm leading-relaxed text-[var(--studio-muted)]">
            Create a folder named{' '}
            <code className="font-mono text-[var(--studio-text)]">portable_config</code>{' '}
            directly next to{' '}
            <code className="font-mono text-[var(--studio-text)]">mpv.exe</code>.{' '}
            <code className="font-mono text-[var(--studio-text)]">trimmer.lua</code>{' '}
            automatically detects{' '}
            <code className="font-mono text-[var(--studio-text)]">ffmpeg.exe</code>,{' '}
            <code className="font-mono text-[var(--studio-text)]">ffprobe.exe</code>, and{' '}
            <code className="font-mono text-[var(--studio-text)]">ffplay.exe</code> in the same
            directory as <code className="font-mono text-[var(--studio-text)]">mpv.exe</code> via{' '}
            <code className="font-mono text-[var(--studio-text)]">~~exe_dir/</code> and parent
            config paths.
          </p>

          <pre className="overflow-x-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 font-mono text-xs leading-6 text-[var(--studio-text)]">
            {PORTABLE_TREE}
          </pre>
        </section>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[var(--studio-text-strong)]">
              02. Double-Click Video Files in Windows Explorer
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyText('bat', WINDOWS_REGISTER_BAT)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-1 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
              >
                {copiedId === 'bat' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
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
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--studio-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--studio-accent-fg)] hover:bg-[var(--studio-accent-hover)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download .bat
              </button>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[var(--studio-muted)]">
            When you double-click a video anywhere on your PC, Windows launches{' '}
            <code className="font-mono text-[var(--studio-text)]">mpv.exe</code> with a different
            working directory.{' '}
            <code className="font-mono text-[var(--studio-text)]">trimmer.lua</code> resolves
            absolute media paths automatically and saves trimmed outputs right next to the video
            you double-clicked (or into{' '}
            <code className="font-mono text-[var(--studio-text)]">~~exe_dir/exports</code> if
            configured).
          </p>

          <pre className="overflow-x-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 font-mono text-[11.5px] leading-5 text-[var(--studio-subtle)]">
            {WINDOWS_REGISTER_BAT}
          </pre>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--studio-text)]">
                Recommended portable_config/mpv.conf (keeps window open at clip end)
              </span>
              <button
                type="button"
                onClick={() => copyText('mpvconf', PORTABLE_MPV_CONF)}
                className="inline-flex items-center gap-1 text-xs text-[var(--studio-muted)] hover:text-[var(--studio-text)]"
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
            <pre className="overflow-x-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-3 font-mono text-xs leading-5 text-[var(--studio-subtle)]">
              {PORTABLE_MPV_CONF}
            </pre>
          </div>
        </section>
      </div>

      {/* Right Keybindings Reference Table */}
      <div className="lg:col-span-6 space-y-6">
        <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="border-b border-[var(--studio-border)] px-5 py-4">
            <h2 className="text-base font-semibold text-[var(--studio-text-strong)]">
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
                  <th className="px-5 py-3 font-medium">Key</th>
                  <th className="px-3 py-3 font-medium">Scope</th>
                  <th className="px-5 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {hotkeys.map((row) => (
                  <tr key={row.key} className="hover:bg-[var(--studio-surface-2)]/70">
                    <td className="px-5 py-2.5 font-mono font-semibold text-[var(--studio-accent)] whitespace-nowrap">
                      {row.key}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--studio-muted)] whitespace-nowrap">
                      {row.scope}
                    </td>
                    <td className="px-5 py-2.5 text-[var(--studio-text)]">{row.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
          <h2 className="text-base font-semibold text-[var(--studio-text-strong)]">
            03. Smart Export & Portable Binary Resolution Order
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
              normalizing odd dimensions/10-bit pixel formats, and auto-retrying failed stream
              copies via Filtergraph (remuxing read-only{' '}
              <code className="font-mono text-xs">rmvb/wtv/bik/dv/h264</code> inputs to{' '}
              <code className="font-mono text-xs">fallback_format</code>).
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}
