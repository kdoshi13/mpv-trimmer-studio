import React, { useMemo, useState } from 'react';
import rawTrimmerLua from '../trimmer.lua?raw';
import {
  applyConfigToLua,
  DEFAULT_CONFIG,
  TrimmerConfig,
} from './lib/trimmerEngine';
import { MpvSimulator } from './components/MpvSimulator';
import { SourceInspector } from './components/SourceInspector';
import { OptionsConfigurator } from './components/OptionsConfigurator';
import { InstallGuide } from './components/InstallGuide';

type TabId = 'simulator' | 'source' | 'config' | 'install';

const NAV_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'simulator', label: 'Interactive Simulator' },
  { id: 'source', label: 'trimmer.lua Source' },
  { id: 'config', label: 'Options Config' },
  { id: 'install', label: 'Install Guide' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('simulator');
  const [config, setConfig] = useState<TrimmerConfig>(DEFAULT_CONFIG);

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
    <div className="min-h-screen bg-[#0B0E14] text-[#F1F5F9]">
      {/* Top Bar Contract: 1-row, 3 zones (Brand Wordmark, Clean Text Nav Links, 1 Primary CTA) */}
      <header className="sticky top-0 z-30 border-b border-[#232B38] bg-[#0B0E14]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#simulator"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('simulator');
            }}
            className="text-base font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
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
                      ? 'border-[#E59A3C] text-[#F8FAFC]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadLua}
              className="rounded-md bg-[#E59A3C] px-4 py-2 text-xs font-semibold text-[#0B0E14] transition-colors hover:bg-[#F0AD56] whitespace-nowrap shrink-0"
            >
              Download trimmer.lua
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1400px] px-6 py-6">
        {activeTab === 'simulator' && <MpvSimulator config={config} />}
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
