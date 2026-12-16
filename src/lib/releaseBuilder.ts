import { generateConfFile, TrimmerConfig } from './trimmerEngine';
import { buildZipArchive, sha256Hex } from './zipBuilder';

export interface MpvConfOptions {
  keepOpen: boolean;
  hrSeek: boolean;
  hwdec: 'auto-safe' | 'auto-copy' | 'no';
  osc: boolean;
  osdFontSize: number;
  autofitLarger: string;
  screenshotDir: string;
}

export const DEFAULT_MPV_CONF: MpvConfOptions = {
  keepOpen: true,
  hrSeek: true,
  hwdec: 'auto-safe',
  osc: true,
  osdFontSize: 32,
  autofitLarger: '88%x88%',
  screenshotDir: '~~exe_dir/screenshots',
};

export interface ReleaseAssetDescriptor {
  id: 'lua' | 'conf' | 'mpvconf' | 'inputconf' | 'bat' | 'workflow';
  filename: string;
  bundlePath: string;
  role: string;
  content: string;
  bytes: number;
}

export function generateInputConfFile(disableDblclickFullscreen: boolean): string {
  if (!disableDblclickFullscreen) {
    return [
      '# Portable mpv Input Bindings',
      '# Double-click fullscreen remains enabled (mpv default)',
    ].join('\n');
  }
  return [
    '# Disable left mouse double-click fullscreen toggle (press \'f\' for fullscreen)',
    'MBTN_LEFT_DBL ignore',
  ].join('\n');
}

export function generateMpvConfFile(mpvOpts: MpvConfOptions): string {
  return [
    '# Portable mpv Configuration for Visual Trimming & Playback',
    '# Place at: <mpv-portable>/portable_config/mpv.conf',
    '# (or Linux/macOS: ~/.config/mpv/mpv.conf | Windows: %APPDATA%\\mpv\\mpv.conf)',
    '',
    '# Keep player open after playback reaches the end so trims & A-B previews stay active',
    `keep-open=${mpvOpts.keepOpen ? 'yes' : 'no'}`,
    '',
    '# Frame-accurate seeking for boundary scrubbing & frame stepping',
    `hr-seek=${mpvOpts.hrSeek ? 'yes' : 'no'}`,
    'hr-seek-framedrop=no',
    '',
    '# Hardware decoding mode (auto-safe avoids frame-step regressions)',
    `hwdec=${mpvOpts.hwdec}`,
    '',
    '# On-screen controller & crisp OSD typography',
    `osc=${mpvOpts.osc ? 'yes' : 'no'}`,
    'osd-font=sans-serif',
    `osd-font-size=${mpvOpts.osdFontSize}`,
    'osd-bar=yes',
    'osd-duration=2000',
    '',
    '# Portable window sizing',
    `autofit-larger=${mpvOpts.autofitLarger || '88%x88%'}`,
    'autofit-smaller=640x360',
    'keepaspect-window=yes',
    '',
    '# Portable screenshot output',
    'screenshot-format=png',
    `screenshot-directory=${mpvOpts.screenshotDir || '~~exe_dir/screenshots'}`,
  ].join('\n');
}

export function generateReleaseNotesMarkdown(version: string): string {
  const cleanTag = version.trim() || 'v1.0.0';
  return [
    `## mpv Trimmer ${cleanTag}`,
    '',
    'Visual multi-segment video editor & trimmer for `mpv` with portable `ffmpeg`/`ffprobe`/`ffplay` resolution and universal container export.',
    '',
    '### Included Release Assets',
    `- **\`mpv-trimmer-portable-${cleanTag}.zip\`** — Complete \`portable_config/\` bundle (\`scripts/trimmer.lua\`, \`script-opts/trimmer.conf\`, \`mpv.conf\`, \`input.conf\`, \`register-portable-mpv.bat\`).`,
    '- **`trimmer.lua`** — Drop into `portable_config/scripts/trimmer.lua` (or `~/.config/mpv/scripts/trimmer.lua`).',
    '- **`trimmer.conf`** — Script configuration (`portable_config/script-opts/trimmer.conf`).',
    '- **`mpv.conf`** — Recommended player config (`keep-open=yes`, `hr-seek=yes`, `hwdec=auto-safe`).',
    '- **`input.conf`** — Disables mouse double-click fullscreen toggle (`MBTN_LEFT_DBL ignore`).',
    '- **`SHA256SUMS.txt`** — Verification digests for every asset.',
    '',
    '### Portable Install',
    `1. Extract \`mpv-trimmer-portable-${cleanTag}.zip\` next to \`mpv.exe\`, \`ffmpeg.exe\`, \`ffprobe.exe\`, and \`ffplay.exe\`.`,
    '2. (Optional Windows) Run `register-portable-mpv.bat` so double-clicked video files open directly in portable `mpv`.',
    '3. Open any video and press `t` to launch the trimmer (`h` for Help, `c` to switch themes).',
  ].join('\n');
}

export function buildReleaseAssets(params: {
  customizedLua: string;
  config: TrimmerConfig;
  mpvOpts: MpvConfOptions;
  inputConf?: string;
  registerBat: string;
  workflowYaml: string;
}): ReleaseAssetDescriptor[] {
  const encoder = new TextEncoder();
  const confText = generateConfFile(params.config) + '\n';
  const mpvConfText = generateMpvConfFile(params.mpvOpts) + '\n';
  const inputConfText =
    (params.inputConf && params.config.disableDblclickFullscreen
      ? params.inputConf.trimEnd()
      : generateInputConfFile(params.config.disableDblclickFullscreen)) + '\n';
  const luaText = params.customizedLua.endsWith('\n')
    ? params.customizedLua
    : params.customizedLua + '\n';
  const batText = params.registerBat.replace(/\r?\n/g, '\r\n') + '\r\n';
  const workflowText = params.workflowYaml.endsWith('\n')
    ? params.workflowYaml
    : params.workflowYaml + '\n';

  const items: Array<Omit<ReleaseAssetDescriptor, 'bytes'>> = [
    {
      id: 'lua',
      filename: 'trimmer.lua',
      bundlePath: 'portable_config/scripts/trimmer.lua',
      role: 'Main mpv Lua OSD editor & async FFmpeg exporter',
      content: luaText,
    },
    {
      id: 'conf',
      filename: 'trimmer.conf',
      bundlePath: 'portable_config/script-opts/trimmer.conf',
      role: 'User overrides read by mp.options (theme, hotkeys, codecs)',
      content: confText,
    },
    {
      id: 'mpvconf',
      filename: 'mpv.conf',
      bundlePath: 'portable_config/mpv.conf',
      role: 'Portable mpv settings (keep-open, hr-seek, hwdec, OSD font)',
      content: mpvConfText,
    },
    {
      id: 'inputconf',
      filename: 'input.conf',
      bundlePath: 'portable_config/input.conf',
      role: 'Disables mouse double-click fullscreen toggle (MBTN_LEFT_DBL ignore)',
      content: inputConfText,
    },
    {
      id: 'bat',
      filename: 'register-portable-mpv.bat',
      bundlePath: 'register-portable-mpv.bat',
      role: 'Optional Windows Explorer double-click association helper',
      content: batText,
    },
    {
      id: 'workflow',
      filename: 'release.yml',
      bundlePath: '.github/workflows/release.yml',
      role: 'GitHub Actions workflow triggered on git tag push (v*)',
      content: workflowText,
    },
  ];

  return items.map((item) => ({
    ...item,
    bytes: encoder.encode(item.content).byteLength,
  }));
}

export async function computeReleaseChecksums(
  assets: ReleaseAssetDescriptor[]
): Promise<{ map: Record<string, string>; sumsText: string }> {
  const map: Record<string, string> = {};
  const lines: string[] = [];
  for (const asset of assets) {
    const digest = await sha256Hex(asset.content);
    map[asset.id] = digest;
    lines.push(`${digest}  ${asset.filename}`);
  }
  return { map, sumsText: lines.join('\n') + '\n' };
}

export function createPortableZipBlob(params: {
  version: string;
  assets: ReleaseAssetDescriptor[];
  changelog: string;
}): Blob {
  const coreAssets = params.assets.filter((a) => a.id !== 'workflow');
  const installTxt = [
    `mpv Trimmer Portable Bundle (${params.version.trim() || 'v1.0.0'})`,
    '================================================',
    '1. Copy the portable_config/ folder directly next to mpv.exe, ffmpeg.exe, ffprobe.exe, and ffplay.exe.',
    '2. (Optional Windows) Place register-portable-mpv.bat next to mpv.exe and run it for double-click playback.',
    '3. Open any video in mpv and press `t` to toggle the trimmer UI (`h` or `?` for help, `c` to switch themes).',
    '',
  ].join('\n');

  const entries = [
    ...coreAssets.map((a) => ({
      path: a.bundlePath,
      content: a.content,
    })),
    {
      path: 'INSTALL.txt',
      content: installTxt,
    },
    {
      path: 'CHANGELOG.md',
      content: params.changelog,
    },
  ];

  return buildZipArchive(entries);
}
