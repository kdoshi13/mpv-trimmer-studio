export type PlatformId = 'windows' | 'macos' | 'linux';
export type GitHubRepoId = 'mpv-official' | 'mpv-shinchiro';

export interface DownloadEntry {
  id: string;
  label: string;
  arch: string;
  format: string;
  note: string;
  recommended?: boolean;
  url: string;
  githubAsset?: {
    repo: GitHubRepoId;
    assetPattern: RegExp;
    fallbackUrl: string;
  };
}

export interface PlatformDownloads {
  label: string;
  mpv: DownloadEntry[];
  ffmpeg: DownloadEntry[];
  packageManagers: Array<{ label: string; command: string }>;
}

export interface ResolvedReleaseInfo {
  tag: string;
  assets: Array<{ name: string; browser_download_url: string }>;
}

const GITHUB_RELEASE_URLS: Record<GitHubRepoId, string> = {
  'mpv-official': 'https://api.github.com/repos/mpv-player/mpv/releases/latest',
  'mpv-shinchiro': 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest',
};

export const PLATFORM_DOWNLOADS: Record<PlatformId, PlatformDownloads> = {
  windows: {
    label: 'Windows',
    mpv: [
      {
        id: 'win-mpv-x64',
        label: 'mpv Windows x86_64 (shinchiro)',
        arch: 'x86_64',
        format: '.7z portable',
        note: 'Official recommended Windows portable build with LuaJIT and VAAPI/D3D11.',
        recommended: true,
        url: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        githubAsset: {
          repo: 'mpv-shinchiro',
          assetPattern: /mpv-x86_64-\d{8}.*\.7z$/i,
          fallbackUrl: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        },
      },
      {
        id: 'win-mpv-v3',
        label: 'mpv Windows x86_64-v3',
        arch: 'x86_64 AVX2',
        format: '.7z portable',
        note: 'Optimized for modern Intel/AMD CPUs (Haswell / Zen+ or newer).',
        url: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        githubAsset: {
          repo: 'mpv-shinchiro',
          assetPattern: /mpv-x86_64-v3-\d{8}.*\.7z$/i,
          fallbackUrl: 'https://github.com/shinchiro/mpv-winbuild-cmake/releases/latest',
        },
      },
    ],
    ffmpeg: [
      {
        id: 'win-ffmpeg-gyan',
        label: 'FFmpeg Full Release (gyan.dev)',
        arch: 'x86_64',
        format: '.7z / .zip',
        note: 'Includes ffmpeg.exe, ffprobe.exe, and ffplay.exe in bin/ for portable mpv.',
        recommended: true,
        url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
      },
      {
        id: 'win-ffmpeg-btbn',
        label: 'FFmpeg Master GPL (BtbN)',
        arch: 'win64',
        format: '.zip',
        note: 'Rolling daily GitHub builds with full libx264, libx265, and NVENC/AMF support.',
        url: 'https://github.com/BtbN/FFmpeg-Builds/releases/latest',
      },
    ],
    packageManagers: [
      { label: 'WinGet', command: 'winget install mpv.net Gyan.FFmpeg' },
      { label: 'Scoop', command: 'scoop install mpv ffmpeg' },
    ],
  },
  macos: {
    label: 'macOS',
    mpv: [
      {
        id: 'mac-mpv-stolendata',
        label: 'mpv macOS App Bundle (stolendata)',
        arch: 'Apple Silicon + Intel',
        format: '.tar.gz / .app',
        note: 'Standard macOS builds maintained for Apple Silicon and Intel Macs.',
        recommended: true,
        url: 'https://laboratory.stolendata.net/~djinn/mpv_osx/',
      },
      {
        id: 'mac-mpv-upstream',
        label: 'mpv Upstream Releases',
        arch: 'Source / Releases',
        format: 'GitHub',
        note: 'Upstream mpv release tags and changelog.',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          assetPattern: /mpv.*\.tar\.gz$/i,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
    ],
    ffmpeg: [
      {
        id: 'mac-ffmpeg-evermeet',
        label: 'FFmpeg Static macOS (evermeet.cx)',
        arch: 'macOS 64-bit / arm64',
        format: '.zip / .7z',
        note: 'Standalone ffmpeg, ffprobe, and ffplay static binaries for mpv.app.',
        recommended: true,
        url: 'https://evermeet.cx/ffmpeg/',
      },
    ],
    packageManagers: [
      { label: 'Homebrew', command: 'brew install mpv ffmpeg' },
      { label: 'MacPorts', command: 'sudo port install mpv ffmpeg' },
    ],
  },
  linux: {
    label: 'Linux',
    mpv: [
      {
        id: 'linux-mpv-flatpak',
        label: 'mpv Flatpak (Flathub)',
        arch: 'x86_64 / aarch64',
        format: 'Flatpak',
        note: 'Official sandboxed desktop package (io.mpv.Mpv).',
        recommended: true,
        url: 'https://flathub.org/apps/io.mpv.Mpv',
      },
      {
        id: 'linux-mpv-github',
        label: 'mpv Upstream Releases',
        arch: 'Source',
        format: 'tar.gz',
        note: 'Upstream release archive and documentation.',
        url: 'https://github.com/mpv-player/mpv/releases/latest',
        githubAsset: {
          repo: 'mpv-official',
          assetPattern: /\.tar\.gz$/i,
          fallbackUrl: 'https://github.com/mpv-player/mpv/releases/latest',
        },
      },
    ],
    ffmpeg: [
      {
        id: 'linux-ffmpeg-btbn',
        label: 'FFmpeg Static Linux (BtbN)',
        arch: 'linux64 / linuxarm64',
        format: '.tar.xz',
        note: 'Self-contained ffmpeg, ffprobe, and ffplay static binaries.',
        recommended: true,
        url: 'https://github.com/BtbN/FFmpeg-Builds/releases/latest',
      },
      {
        id: 'linux-ffmpeg-john',
        label: 'FFmpeg Static Builds (John Van Sickle)',
        arch: 'amd64 / arm64',
        format: '.tar.xz',
        note: 'Static Linux builds ready to place in ~/.config/mpv/bin/.',
        url: 'https://johnvansickle.com/ffmpeg/',
      },
    ],
    packageManagers: [
      { label: 'Debian / Ubuntu', command: 'sudo apt update && sudo apt install -y mpv ffmpeg' },
      { label: 'Arch Linux', command: 'sudo pacman -S --needed mpv ffmpeg' },
    ],
  },
};

export function detectClientPlatform(): PlatformId {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  return 'linux';
}

export async function fetchLatestGitHubRelease(
  repo: GitHubRepoId
): Promise<ResolvedReleaseInfo | null> {
  try {
    const res = await fetch(GITHUB_RELEASE_URLS[repo], {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      tag_name?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const assets = (json.assets ?? [])
      .filter((a) => a.name && a.browser_download_url)
      .map((a) => ({
        name: a.name as string,
        browser_download_url: a.browser_download_url as string,
      }));
    return {
      tag: json.tag_name ?? 'latest',
      assets,
    };
  } catch {
    return null;
  }
}

export function resolveEntryDownloadUrl(
  entry: DownloadEntry,
  releases: Partial<Record<GitHubRepoId, ResolvedReleaseInfo>>
): { href: string; tag?: string; isDirectAsset: boolean } {
  if (!entry.githubAsset) {
    return { href: entry.url, isDirectAsset: false };
  }
  const rel = releases[entry.githubAsset.repo];
  if (!rel) {
    return { href: entry.githubAsset.fallbackUrl, isDirectAsset: false };
  }
  const match = rel.assets.find((a) => entry.githubAsset!.assetPattern.test(a.name));
  if (match) {
    return {
      href: match.browser_download_url,
      tag: rel.tag,
      isDirectAsset: true,
    };
  }
  return {
    href: entry.githubAsset.fallbackUrl,
    tag: rel.tag,
    isDirectAsset: false,
  };
}
