import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileArchive, RotateCcw } from 'lucide-react';
import rawRegisterBat from '../../portable_config/register-portable-mpv.bat?raw';
import rawInputConf from '../../portable_config/input.conf?raw';
import rawWorkflowYaml from '../../.github/workflows/release.yml?raw';
import rawChangelog from '../../CHANGELOG.md?raw';
import { TrimmerConfig } from '../lib/trimmerEngine';
import {
  buildReleaseAssets,
  computeReleaseChecksums,
  createPortableZipBlob,
  DEFAULT_MPV_CONF,
  generateMpvConfFile,
  generateReleaseNotesMarkdown,
  MpvConfOptions,
  ReleaseAssetDescriptor,
} from '../lib/releaseBuilder';

interface ReleaseManagerProps {
  config: TrimmerConfig;
  customizedLua: string;
}

type PreviewDocId = 'mpvconf' | 'inputconf' | 'trimmerconf' | 'workflow' | 'notes' | 'checksums';

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

export function ReleaseManager({ config, customizedLua }: ReleaseManagerProps) {
  const [releaseTag, setReleaseTag] = useState('v1.0.0');
  const [repoSlug, setRepoSlug] = useState('your-user/mpv-trimmer');
  const [mpvOpts, setMpvOpts] = useState<MpvConfOptions>(DEFAULT_MPV_CONF);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocId>('mpvconf');
  const [checksums, setChecksums] = useState<Record<string, string>>({});
  const [sumsText, setSumsText] = useState<string>('Computing SHA-256 digests...');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const sanitizedTag = useMemo(() => {
    const clean = releaseTag.trim().replace(/[^a-zA-Z0-9._-]/g, '');
    return clean || 'v1.0.0';
  }, [releaseTag]);

  const zipFilename = `mpv-trimmer-portable-${sanitizedTag}.zip`;

  const assets = useMemo(
    () =>
      buildReleaseAssets({
        customizedLua,
        config,
        mpvOpts,
        inputConf: rawInputConf,
        registerBat: rawRegisterBat,
        workflowYaml: rawWorkflowYaml,
      }),
    [customizedLua, config, mpvOpts]
  );

  useEffect(() => {
    let active = true;
    computeReleaseChecksums(assets).then((res) => {
      if (!active) return;
      setChecksums(res.map);
      setSumsText(res.sumsText);
    });
    return () => {
      active = false;
    };
  }, [assets]);

  const totalBytes = useMemo(
    () => assets.filter((a) => a.id !== 'workflow').reduce((sum, a) => sum + a.bytes, 0),
    [assets]
  );

  const releaseNotes = useMemo(
    () => generateReleaseNotesMarkdown(sanitizedTag),
    [sanitizedTag]
  );

  const ghCliCommand = useMemo(() => {
    const repo = repoSlug.trim() || 'your-user/mpv-trimmer';
    return [
      `git tag -a ${sanitizedTag} -m "mpv Trimmer ${sanitizedTag}"`,
      `git push origin ${sanitizedTag}`,
      '',
      `# Or publish directly with GitHub CLI after extracting ${zipFilename}:`,
      `gh release create ${sanitizedTag} \\`,
      `  ${zipFilename} \\`,
      `  portable_config/scripts/trimmer.lua \\`,
      `  portable_config/script-opts/trimmer.conf \\`,
      `  portable_config/mpv.conf \\`,
      `  portable_config/input.conf \\`,
      `  SHA256SUMS.txt \\`,
      `  --repo ${repo} \\`,
      `  --title "mpv Trimmer ${sanitizedTag}" \\`,
      `  --notes-file RELEASE_NOTES.md`,
    ].join('\n');
  }, [repoSlug, sanitizedTag, zipFilename]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const triggerDownload = (filename: string, content: string | Blob) => {
    const blob =
      content instanceof Blob
        ? content
        : new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = () => {
    const zipBlob = createPortableZipBlob({
      version: sanitizedTag,
      assets,
      changelog: rawChangelog,
    });
    triggerDownload(zipFilename, zipBlob);
  };

  const activePreviewContent = useMemo(() => {
    if (previewDoc === 'mpvconf') return generateMpvConfFile(mpvOpts);
    if (previewDoc === 'inputconf') {
      return assets.find((a) => a.id === 'inputconf')?.content ?? '';
    }
    if (previewDoc === 'trimmerconf') {
      return assets.find((a) => a.id === 'conf')?.content ?? '';
    }
    if (previewDoc === 'workflow') return rawWorkflowYaml;
    if (previewDoc === 'notes') return releaseNotes;
    return sumsText;
  }, [previewDoc, mpvOpts, assets, releaseNotes, sumsText]);

  const activePreviewFilename = useMemo(() => {
    if (previewDoc === 'mpvconf') return 'mpv.conf';
    if (previewDoc === 'inputconf') return 'input.conf';
    if (previewDoc === 'trimmerconf') return 'trimmer.conf';
    if (previewDoc === 'workflow') return 'release.yml';
    if (previewDoc === 'notes') return 'RELEASE_NOTES.md';
    return 'SHA256SUMS.txt';
  }, [previewDoc]);

  const updateMpv = <K extends keyof MpvConfOptions>(
    key: K,
    val: MpvConfOptions[K]
  ) => {
    setMpvOpts((prev) => ({ ...prev, [key]: val }));
  };

  return (
    <div className="space-y-6">
      {/* Top Release Summary Banner */}
      <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--studio-muted)] font-mono tabular-nums">
              <span>Release {sanitizedTag}</span>
              <span aria-hidden="true">·</span>
              <span>Theme: {config.theme}</span>
              <span aria-hidden="true">·</span>
              <span>
                {assets.filter((a) => a.id !== 'workflow').length} bundle files (
                {formatByteSize(totalBytes)})
              </span>
            </div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--studio-text-strong)]">
              GitHub Release &amp; Portable Config Packager
            </h1>
            <p className="max-w-3xl text-sm leading-relaxed text-[var(--studio-muted)]">
              Bundles your customized <code className="font-mono text-[var(--studio-text)]">trimmer.lua</code>,{' '}
              <code className="font-mono text-[var(--studio-text)]">trimmer.conf</code>, and{' '}
              <code className="font-mono text-[var(--studio-text)]">mpv.conf</code> into a
              ready-to-upload GitHub Release archive with SHA-256 digests and an automated{' '}
              <code className="font-mono text-[var(--studio-text)]">.github/workflows/release.yml</code> pipeline.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => triggerDownload('SHA256SUMS.txt', sumsText)}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-4 py-2.5 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-muted)] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
              SHA256SUMS.txt
            </button>
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--studio-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--studio-accent-fg)] transition-colors hover:bg-[var(--studio-accent-hover)] whitespace-nowrap shrink-0"
            >
              <FileArchive className="h-3.5 w-3.5" />
              Download {zipFilename}
            </button>
          </div>
        </div>
      </section>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left: Release Metadata + mpv.conf Settings + Assets Table */}
        <div className="lg:col-span-7 space-y-6">
          {/* Release Tag & mpv.conf Tuning */}
          <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--studio-text-strong)]">
                  Release Metadata &amp; mpv.conf Profile
                </h2>
                <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                  Configures the generated zip archive, mpv.conf, and GitHub CLI release commands
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReleaseTag('v1.0.0');
                  setMpvOpts(DEFAULT_MPV_CONF);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-muted)] transition-colors hover:text-[var(--studio-text)] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Defaults
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">Release Tag</span>
                  <input
                    type="text"
                    value={releaseTag}
                    onChange={(e) => setReleaseTag(e.target.value)}
                    placeholder="v1.0.0"
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">GitHub Repository</span>
                  <input
                    type="text"
                    value={repoSlug}
                    onChange={(e) => setRepoSlug(e.target.value)}
                    placeholder="owner/mpv-trimmer"
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">Hardware Decoding (hwdec)</span>
                  <select
                    value={mpvOpts.hwdec}
                    onChange={(e) =>
                      updateMpv('hwdec', e.target.value as MpvConfOptions['hwdec'])
                    }
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  >
                    <option value="auto-safe">auto-safe (Recommended)</option>
                    <option value="auto-copy">auto-copy</option>
                    <option value="no">no (Software decode)</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">OSD Font Size</span>
                  <input
                    type="number"
                    min={16}
                    max={64}
                    value={mpvOpts.osdFontSize}
                    onChange={(e) =>
                      updateMpv('osdFontSize', Number(e.target.value) || 32)
                    }
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono tabular-nums text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">Max Window Autofit</span>
                  <input
                    type="text"
                    value={mpvOpts.autofitLarger}
                    onChange={(e) => updateMpv('autofitLarger', e.target.value)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs text-[var(--studio-muted)]">Screenshot Directory</span>
                  <input
                    type="text"
                    value={mpvOpts.screenshotDir}
                    onChange={(e) => updateMpv('screenshotDir', e.target.value)}
                    className="w-full rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-2 font-mono text-xs text-[var(--studio-text)] focus:border-[var(--studio-accent)] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-6 border-t border-[var(--studio-border)] pt-4">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mpvOpts.keepOpen}
                    onChange={(e) => updateMpv('keepOpen', e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                  />
                  keep-open=yes (hold frame at end)
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mpvOpts.hrSeek}
                    onChange={(e) => updateMpv('hrSeek', e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                  />
                  hr-seek=yes (frame-exact scrubbing)
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--studio-subtle)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mpvOpts.osc}
                    onChange={(e) => updateMpv('osc', e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--studio-border)] bg-[var(--studio-bg)] accent-[var(--studio-accent)]"
                  />
                  osc=yes (on-screen controller)
                </label>
              </div>
            </div>
          </section>

          {/* Release Assets Manifest Table */}
          <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="border-b border-[var(--studio-border)] px-5 py-4">
              <h2 className="text-sm font-semibold text-[var(--studio-text-strong)]">
                Individual Release Assets
              </h2>
              <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                Download standalone files to attach alongside {zipFilename} in GitHub Releases
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="px-5 py-3 font-medium">Asset</th>
                    <th className="px-3 py-3 font-medium">Target Path</th>
                    <th className="px-3 py-3 font-medium text-right">Size</th>
                    <th className="px-3 py-3 font-medium">SHA-256</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)]">
                  {assets.map((asset: ReleaseAssetDescriptor) => {
                    const hash = checksums[asset.id] ?? '...';
                    const isCopied = copiedKey === `asset-${asset.id}`;
                    return (
                      <tr key={asset.id} className="hover:bg-[var(--studio-surface-2)]/60">
                        <td className="px-5 py-3 font-mono font-semibold text-[var(--studio-text-strong)] whitespace-nowrap">
                          {asset.filename}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-[var(--studio-muted)] whitespace-nowrap">
                          {asset.bundlePath}
                        </td>
                        <td className="px-3 py-3 font-mono tabular-nums text-right text-[var(--studio-subtle)] whitespace-nowrap">
                          {formatByteSize(asset.bytes)}
                        </td>
                        <td
                          className="px-3 py-3 font-mono tabular-nums text-[11px] text-[var(--studio-muted)] whitespace-nowrap"
                          title={hash}
                        >
                          {hash.slice(0, 12)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => copyText(`asset-${asset.id}`, asset.content)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)]"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3 text-[#4ADE80]" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3 text-[var(--studio-muted)]" />
                                  Copy
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerDownload(asset.filename, asset.content)}
                              className="inline-flex items-center gap-1 rounded bg-[var(--studio-bg)] border border-[var(--studio-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--studio-accent)] hover:border-[var(--studio-accent)]"
                            >
                              <Download className="h-3 w-3" />
                              Get
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right: Preview Inspector + Git / gh release commands */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--studio-border)] px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-1 rounded-md bg-[var(--studio-bg)] p-1">
                {(
                  [
                    ['mpvconf', 'mpv.conf'],
                    ['inputconf', 'input.conf'],
                    ['trimmerconf', 'trimmer.conf'],
                    ['workflow', 'release.yml'],
                    ['notes', 'Notes'],
                    ['checksums', 'SHA256'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewDoc(id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      previewDoc === id
                        ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                        : 'text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText('preview', activePreviewContent)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
                >
                  {copiedKey === 'preview' ? (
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
                <button
                  type="button"
                  onClick={() => triggerDownload(activePreviewFilename, activePreviewContent)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                  Save
                </button>
              </div>
            </div>

            <div className="p-5">
              <pre className="max-h-[380px] overflow-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 font-mono text-[11.5px] leading-5 text-[var(--studio-subtle)]">
                {activePreviewContent}
              </pre>
            </div>
          </section>

          {/* GitHub Publish Commands */}
          <section className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--studio-text-strong)]">
                  Publish to GitHub Releases
                </h2>
                <p className="mt-0.5 text-xs text-[var(--studio-muted)]">
                  Push a version tag for automatic GitHub Actions builds or publish via gh CLI
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText('ghcli', ghCliCommand)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3 py-1.5 text-xs font-medium text-[var(--studio-text)] hover:border-[var(--studio-muted)] whitespace-nowrap shrink-0"
              >
                {copiedKey === 'ghcli' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                    Copy CLI
                  </>
                )}
              </button>
            </div>

            <div className="p-5">
              <pre className="overflow-x-auto rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] p-4 font-mono text-[11.5px] leading-5 text-[var(--studio-subtle)]">
                {ghCliCommand}
              </pre>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
