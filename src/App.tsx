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

type TabId = 'simulator' | 'source' | 'config' | 'install';

const NAV_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'simulator', label: 'Simulator' },
  { id: 'source', label: 'Source' },
  { id: 'config', label: 'Options' },
  { id: 'install', label: 'Install' },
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
    root.classList.toggle('dark', !palette.isLight);
    root.style.colorScheme = palette.isLight ? 'light' : 'dark';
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
      {/* Strict 3-Zone Top Bar */}
      <header className="md:sticky md:top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-bg)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#simulator"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('simulator');
            }}
            className="font-display text-base font-bold tracking-tight text-[var(--studio-text-strong)] whitespace-nowrap shrink-0"
          >
            mpv Trimmer Studio
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-7 overflow-x-auto text-sm font-medium"
          >
            {NAV_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-1 transition-colors duration-150 whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-[var(--studio-accent)] text-[var(--studio-text-strong)]'
                      : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-text)] hover:border-[var(--studio-border)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleDownloadLua}
            className="rounded-md bg-[var(--studio-accent)] px-4 py-2 text-xs font-semibold text-[var(--studio-accent-fg)] transition-colors duration-150 hover:bg-[var(--studio-accent-hover)] whitespace-nowrap shrink-0"
          >
            Download Script
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1360px] px-6 py-6">
        {activeTab === 'simulator' && (
          <MpvSimulator
            config={config}
            onSelectTheme={setTheme}
            onCycleTheme={cycleTheme}
            onUpdateConfig={setConfig}
          />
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
      </main>
    </div>
  );
}
