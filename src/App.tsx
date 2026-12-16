import React, { useEffect, useMemo, useState } from 'react';
import rawTrimmerLua from '../trimmer.lua?raw';
import {
  applyConfigToLua,
  DEFAULT_CONFIG,
  THEME_ORDER,
  THEME_PRESETS,
  ThemeId,
  TrimmerConfig,
} from './lib/trimmerEngine';
import { MpvSimulator } from './components/MpvSimulator';
import { SourceInspector } from './components/SourceInspector';
import { OptionsConfigurator } from './components/OptionsConfigurator';
import { InstallGuide } from './components/InstallGuide';
import { ReleaseManager } from './components/ReleaseManager';

type TabId = 'simulator' | 'source' | 'config' | 'install' | 'releases';

const NAV_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'simulator', label: 'Interactive Simulator' },
  { id: 'source', label: 'trimmer.lua Source' },
  { id: 'config', label: 'Options Config' },
  { id: 'install', label: 'Install Guide' },
  { id: 'releases', label: 'GitHub Releases' },
];

const THEME_STORAGE_KEY = 'mpv-trimmer-theme';

function loadInitialTheme(): ThemeId {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    if (saved && saved in THEME_PRESETS) return saved;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_CONFIG.theme;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('simulator');
  const [config, setConfig] = useState<TrimmerConfig>(() => ({
    ...DEFAULT_CONFIG,
    theme: loadInitialTheme(),
  }));

  const palette = THEME_PRESETS[config.theme] ?? THEME_PRESETS.amber;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--studio-bg', palette.webBg);
    root.style.setProperty('--studio-stage', palette.webStageBg);
    root.style.setProperty('--studio-surface', palette.webSurface);
    root.style.setProperty('--studio-surface-2', palette.webSurfaceAlt);
    root.style.setProperty('--studio-border', palette.webBorder);
    root.style.setProperty('--studio-text', palette.webText);
    root.style.setProperty('--studio-text-strong', palette.webTextStrong);
    root.style.setProperty('--studio-muted', palette.webTextMuted);
    root.style.setProperty('--studio-subtle', palette.webSubtle);
    root.style.setProperty('--studio-accent', palette.osdAccent);
    root.style.setProperty('--studio-accent-hover', palette.osdAccentHover);
    root.style.setProperty('--studio-accent-fg', palette.osdActiveText);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, config.theme);
    } catch {
      // Ignore storage errors
    }
  }, [palette, config.theme]);

  const setTheme = (nextTheme: ThemeId) => {
    setConfig((prev) => ({ ...prev, theme: nextTheme }));
  };

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(config.theme);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    setTheme(next);
  };

  const customizedLua = useMemo(
    () => applyConfigToLua(rawTrimmerLua, config),
    [config]
  );

  const handleDownloadLua = () => {
    const blob = new Blob([customizedLua], { type: 'text/x-lua;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trimmer.lua';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[var(--studio-bg)] text-[var(--studio-text)] transition-colors duration-200">
      {/* Top Bar: 1-row, 3 zones */}
      <header className="sticky top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-bg)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-6 py-3.5">
          <a
            href="#simulator"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('simulator');
            }}
            className="text-base font-bold tracking-tight text-[var(--studio-text-strong)] whitespace-nowrap shrink-0"
          >
            mpv Trimmer Studio
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
          >
            {NAV_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-[var(--studio-accent)] text-[var(--studio-text-strong)]'
                      : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <label className="sr-only" htmlFor="studio-theme-select">
              Theme
            </label>
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: palette.osdAccent }}
                aria-hidden="true"
              />
              <select
                id="studio-theme-select"
                value={config.theme}
                onChange={(e) => setTheme(e.target.value as ThemeId)}
                className="bg-transparent text-xs font-medium text-[var(--studio-text)] focus:outline-none cursor-pointer"
                title="Change Studio & OSD theme"
              >
                {THEME_ORDER.map((id) => (
                  <option
                    key={id}
                    value={id}
                    style={{
                      backgroundColor: palette.webSurface,
                      color: palette.webText,
                    }}
                  >
                    {THEME_PRESETS[id].label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleDownloadLua}
              className="rounded-md bg-[var(--studio-accent)] px-4 py-2 text-xs font-semibold text-[var(--studio-accent-fg)] transition-colors hover:bg-[var(--studio-accent-hover)] whitespace-nowrap shrink-0"
            >
              Download trimmer.lua
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1400px] px-6 py-6">
        {activeTab === 'simulator' && (
          <MpvSimulator config={config} onCycleTheme={cycleTheme} />
        )}
        {activeTab === 'source' && (
          <SourceInspector luaSource={customizedLua} onDownload={handleDownloadLua} />
        )}
        {activeTab === 'config' && (
          <OptionsConfigurator
            config={config}
            onChange={setConfig}
            onDownloadLua={handleDownloadLua}
          />
        )}
        {activeTab === 'install' && <InstallGuide config={config} />}
        {activeTab === 'releases' && (
          <ReleaseManager config={config} customizedLua={customizedLua} />
        )}
      </main>
    </div>
  );
}
