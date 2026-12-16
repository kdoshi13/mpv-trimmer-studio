export type PlatformId = 'windows' | 'macos' | 'linux';

export type GitHubRepoId = 'mpv-official' | 'mpv-shinchiro';

export interface GitHubAssetMatcher {
  repo: GitHubRepoId;
  pattern: RegExp;
  fallbackUrl: string;
}

export interface DownloadEntry {
  id: string;
  tool: 'mpv' | 'ffmpeg';
  label: string;
  arch: string;
  format: string;
  note: string;
  recommended?: boolean;
  /** Permanent rolling URL (always redirects to latest) or fallback page URL */
  url: string;
  /** Optional live GitHub Releases resolver to get the exact latest asset URL */
  githubAsset?: GitHubAssetMatcher;
}

export interface PlatformDownloads {
  id: PlatformId;
  label: string;
  mpv: DownloadEntry[];
  ffmpeg: DownloadEntry[];
  packageManagers: Array<{ label: string; command: string }>;
}

export interface ResolvedReleaseInfo {
  tag: string;
  assets: Array<{ name: string; url: string }>;
}

const GITHUB_REPOS: Record<GitHubRepoId, { apiUrl: string; fallbackUrl: string }> = {
  'mpv-official': {
    apiUrl: 'https://api.github.com/repos/mpv-player/mpv/releases/latest',
    fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
  },
  'mpv-shinchiro': {
    apiUrl: 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest',
    fallbackUrl: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
  },
};

export function detectClientPlatform(): PlatformId {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux') && !ua.includes('android')) return 'linux';
  return 'windows';
}

export const PLATFORM_DOWNLOADS: Record<PlatformId, PlatformDownloads> = {
  windows: {
    id: 'windows',
    label: 'Windows',
    mpv: [
      {
        id: 'win-mpv-shinchiro-v3',
        tool: 'mpv',
        label: 'mpv Portable (shinchiro x64-v3)',
        arch: 'x86_64-v3',
        format: '.7z',
        note: 'Recommended portable git build for modern CPUs; includes mpv.exe ready for portable_config/.',
        recommended: true,
        url: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        githubAsset: {
          repo: 'mpv-shinchiro',
          pattern: /^mpv-x86_64-v3-\d+-git-.*\.7z$/,
          fallbackUrl: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        },
      },
      {
        id: 'win-mpv-official-x64',
        tool: 'mpv',
        label: 'mpv Official Release (x64)',
        arch: 'x86_64',
        format: '.zip',
        note: 'Official mpv-player/mpv Windows release archive (no 7-Zip required).',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          pattern: /^mpv-.*-x86_64-w64-mingw32-full\.zip$/,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
      {
        id: 'win-mpv-official-arm64',
        tool: 'mpv',
        label: 'mpv Official Release (ARM64)',
        arch: 'arm64',
        format: '.zip',
        note: 'Official Windows on ARM build.',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          pattern: /^mpv-.*-aarch64-w64-mingw32-full\.zip$/,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
    ],
    ffmpeg: [
      {
        id: 'win-ffmpeg-gyan-essentials',
        tool: 'ffmpeg',
        label: 'FFmpeg Release Essentials (gyan.dev)',
        arch: 'x86_64',
        format: '.zip',
        note: 'Rolling redirect to latest stable release; includes ffmpeg.exe, ffprobe.exe, and ffplay.exe.',
        recommended: true,
        url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
      },
      {
        id: 'win-ffmpeg-btbn-master',
        tool: 'ffmpeg',
        label: 'FFmpeg Latest Master GPL (BtbN)',
        arch: 'x86_64',
        format: '.zip',
        note: 'Rolling GitHub latest build with full GPL codecs (libx264, libx265, etc.).',
        url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip',
      },
      {
        id: 'win-ffmpeg-btbn-arm64',
        tool: 'ffmpeg',
        label: 'FFmpeg Latest Master GPL (ARM64)',
        arch: 'arm64',
        format: '.zip',
        note: 'Rolling Windows ARM64 build from FFmpeg-Builds.',
        url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-winarm64-gpl.zip',
      },
    ],
    packageManagers: [
      {
        label: 'WinGet (mpv + FFmpeg)',
        command: 'winget install -e --id shinchiro.mpv && winget install -e --id Gyan.FFmpeg',
      },
      {
        label: 'Scoop',
        command: 'scoop install mpv ffmpeg',
      },
    ],
  },

  macos: {
    id: 'macos',
    label: 'macOS',
    mpv: [
      {
        id: 'mac-mpv-official-arm64',
        tool: 'mpv',
        label: 'mpv Official Release (Apple Silicon)',
        arch: 'arm64',
        format: '.zip',
        note: 'Official mpv.app bundle for M1/M2/M3/M4 Macs from mpv-player/mpv.',
        recommended: true,
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          pattern: /^mpv-.*-macos-\d+-arm\.zip$/,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
      {
        id: 'mac-mpv-official-intel',
        tool: 'mpv',
        label: 'mpv Official Release (Intel)',
        arch: 'x86_64',
        format: '.zip',
        note: 'Official mpv.app bundle for Intel Macs from mpv-player/mpv.',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          pattern: /^mpv-.*-macos-\d+-intel\.zip$/,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
      {
        id: 'mac-mpv-stolendata-arm64',
        tool: 'mpv',
        label: 'mpv stolendata Bundle (Apple Silicon)',
        arch: 'arm64',
        format: '.tar.gz',
        note: 'Rolling server redirect to latest stolendata arm64 .app bundle.',
        url: 'https://laboratory.stolendata.net/~djinn/mpv_osx/mpv-arm64-latest.tar.gz',
      },
      {
        id: 'mac-mpv-stolendata-intel',
        tool: 'mpv',
        label: 'mpv stolendata Bundle (Intel)',
        arch: 'x86_64',
        format: '.tar.gz',
        note: 'Rolling server redirect to latest stolendata Intel .app bundle.',
        url: 'https://laboratory.stolendata.net/~djinn/mpv_osx/mpv-latest.tar.gz',
      },
    ],
    ffmpeg: [
      {
        id: 'mac-ffmpeg-arm64-ffmpeg',
        tool: 'ffmpeg',
        label: 'ffmpeg Static Snapshot (Apple Silicon)',
        arch: 'arm64',
        format: '.zip',
        note: 'Rolling redirect to latest native arm64 ffmpeg binary (martin-riedl.de).',
        recommended: true,
        url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/snapshot/ffmpeg.zip',
      },
      {
        id: 'mac-ffmpeg-arm64-ffprobe',
        tool: 'ffmpeg',
        label: 'ffprobe Static Snapshot (Apple Silicon)',
        arch: 'arm64',
        format: '.zip',
        note: 'Required for keyframe snapping in trimmer.lua.',
        url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/snapshot/ffprobe.zip',
      },
      {
        id: 'mac-ffmpeg-arm64-ffplay',
        tool: 'ffmpeg',
        label: 'ffplay Static Snapshot (Apple Silicon)',
        arch: 'arm64',
        format: '.zip',
        note: 'Optional; enables in-editor exported clip preview.',
        url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/snapshot/ffplay.zip',
      },
      {
        id: 'mac-ffmpeg-intel-ffmpeg',
        tool: 'ffmpeg',
        label: 'ffmpeg / ffprobe / ffplay (Intel)',
        arch: 'x86_64',
        format: '.zip',
        note: 'Rolling redirect to latest macOS Intel static ffmpeg snapshot (also on martin-riedl.de).',
        url: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/snapshot/ffmpeg.zip',
      },
    ],
    packageManagers: [
      {
        label: 'Homebrew (easiest — installs mpv, ffmpeg, ffprobe, ffplay)',
        command: 'brew install mpv ffmpeg',
      },
      {
        label: 'Clear macOS Gatekeeper quarantine for manual .zip binaries',
        command: 'xattr -dr com.apple.quarantine ~/Downloads/ffmpeg*',
      },
    ],
  },

  linux: {
    id: 'linux',
    label: 'Linux',
    mpv: [
      {
        id: 'linux-mpv-flatpak',
        tool: 'mpv',
        label: 'mpv Flathub Package (.flatpakref)',
        arch: 'x64 / arm64',
        format: '.flatpakref',
        note: 'Always up-to-date sandboxed mpv package across Ubuntu, Fedora, Arch, and SteamOS.',
        recommended: true,
        url: 'https://dl.flathub.org/repo/appstream/io.mpv.Mpv.flatpakref',
      },
      {
        id: 'linux-mpv-official-page',
        tool: 'mpv',
        label: 'mpv Official Linux Packages & Repos',
        arch: 'All',
        format: 'guide',
        note: 'Official mpv.io installation matrix for distro repositories and mpv-build.',
        url: 'https://mpv.io/installation/',
      },
      {
        id: 'linux-mpv-source-latest',
        tool: 'mpv',
        label: 'mpv Latest GitHub Release',
        arch: 'Source',
        format: 'release',
        note: 'Latest tagged mpv release notes and source tarball.',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
      },
    ],
    ffmpeg: [
      {
        id: 'linux-ffmpeg-btbn-x64',
        tool: 'ffmpeg',
        label: 'FFmpeg Latest Master GPL (x64)',
        arch: 'x86_64',
        format: '.tar.xz',
        note: 'Rolling GitHub latest build; includes ffmpeg, ffprobe, and ffplay.',
        recommended: true,
        url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linux64-gpl.tar.xz',
      },
      {
        id: 'linux-ffmpeg-btbn-arm64',
        tool: 'ffmpeg',
        label: 'FFmpeg Latest Master GPL (ARM64)',
        arch: 'arm64',
        format: '.tar.xz',
        note: 'Rolling Linux ARM64 build from FFmpeg-Builds.',
        url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linuxarm64-gpl.tar.xz',
      },
      {
        id: 'linux-ffmpeg-jvs-x64',
        tool: 'ffmpeg',
        label: 'FFmpeg Static Release (johnvansickle x64)',
        arch: 'x86_64',
        format: '.tar.xz',
        note: 'Rolling stable release static build (ffmpeg + ffprobe).',
        url: 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz',
      },
      {
        id: 'linux-ffmpeg-jvs-arm64',
        tool: 'ffmpeg',
        label: 'FFmpeg Static Release (johnvansickle ARM64)',
        arch: 'arm64',
        format: '.tar.xz',
        note: 'Rolling stable release static build for ARM64.',
        url: 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz',
      },
    ],
    packageManagers: [
      {
        label: 'Ubuntu / Debian',
        command: 'sudo apt update && sudo apt install mpv ffmpeg',
      },
      {
        label: 'Fedora',
        command: 'sudo dnf install mpv ffmpeg',
      },
      {
        label: 'Arch Linux',
        command: 'sudo pacman -S mpv ffmpeg',
      },
      {
        label: 'Flatpak (mpv)',
        command: 'flatpak install flathub io.mpv.Mpv',
      },
    ],
  },
};

export async function fetchLatestGitHubRelease(
  repo: GitHubRepoId
): Promise<ResolvedReleaseInfo | null> {
  const cfg = GITHUB_REPOS[repo];
  try {
    const res = await fetch(cfg.apiUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const assets = (data.assets ?? [])
      .filter((a): a is { name: string; browser_download_url: string } =>
        Boolean(a.name && a.browser_download_url)
      )
      .map((a) => ({ name: a.name, url: a.browser_download_url }));
    return {
      tag: data.tag_name ?? 'latest',
      assets,
    };
  } catch {
    return null;
  }
}

export function resolveEntryDownloadUrl(
  entry: DownloadEntry,
  releases: Partial<Record<GitHubRepoId, ResolvedReleaseInfo>>
): { href: string; tag: string | null; isDirectAsset: boolean } {
  if (!entry.githubAsset) {
    return { href: entry.url, tag: null, isDirectAsset: true };
  }
  const rel = releases[entry.githubAsset.repo];
  if (rel) {
    const match = rel.assets.find((a) => entry.githubAsset!.pattern.test(a.name));
    if (match) {
      return { href: match.url, tag: rel.tag, isDirectAsset: true };
    }
  }
  return {
    href: entry.githubAsset.fallbackUrl,
    tag: rel?.tag ?? null,
    isDirectAsset: false,
  };
}
