import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Search } from 'lucide-react';

interface SourceInspectorProps {
  luaSource: string;
  onDownload: () => void;
}

interface SectionJump {
  label: string;
  line: number;
}

export function SourceInspector({ luaSource, onDownload }: SourceInspectorProps) {
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const codeContainerRef = useRef<HTMLDivElement | null>(null);

  const lines = useMemo(() => luaSource.split('\n'), [luaSource]);

  const sections = useMemo<SectionJump[]>(() => {
    const found: SectionJump[] = [];
    lines.forEach((line, idx) => {
      const m = line.match(/^--\s+(\d+[A-Z]?\.\s+.+)$/);
      if (m) {
        found.push({ label: m[1].trim(), line: idx + 1 });
      }
    });
    return found;
  }, [lines]);

  const matchLines = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return new Set<number>();
    const set = new Set<number>();
    lines.forEach((line, idx) => {
      if (line.toLowerCase().includes(q)) set.add(idx + 1);
    });
    return set;
  }, [lines, query]);

  const jumpToLine = (lineNum: number) => {
    const row = codeContainerRef.current?.querySelector(`[data-line="${lineNum}"]`);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(luaSource);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Section Outline Sidebar */}
      <aside className="lg:col-span-3">
        <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[var(--studio-text-strong)]">
              Script Modules
            </h2>
            <span className="font-mono tabular-nums text-xs text-[var(--studio-muted)]">
              {lines.length} lines
            </span>
          </div>

          <nav className="space-y-1">
            {sections.map((sec) => (
              <button
                key={sec.line}
                type="button"
                onClick={() => jumpToLine(sec.line)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--studio-subtle)] transition-colors hover:bg-[var(--studio-surface-2)] hover:text-[var(--studio-text-strong)]"
              >
                <span className="truncate">{sec.label}</span>
                <span className="font-mono tabular-nums text-[11px] text-[var(--studio-muted)] shrink-0">
                  L{sec.line}
                </span>
              </button>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Lua Code Viewer */}
      <div className="lg:col-span-9 flex flex-col rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-border)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="font-mono text-sm font-semibold text-[var(--studio-text-strong)]">
              trimmer.lua
            </h2>
            <span className="text-xs text-[var(--studio-muted)]">
              Lua 5.1 / LuaJIT · mp.assdraw · mp.command_native_async
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--studio-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search symbol..."
                className="w-44 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--studio-text)] placeholder-[var(--studio-muted)] focus:border-[var(--studio-accent)] focus:outline-none"
              />
            </div>

            {query.trim() && (
              <span className="font-mono tabular-nums text-xs text-[var(--studio-muted)]">
                {matchLines.size} matches
              </span>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-3.5 py-2 text-xs font-medium text-[var(--studio-text)] transition-colors hover:border-[var(--studio-muted)] whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                  Copy Script
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--studio-accent)] px-4 py-2 text-xs font-semibold text-[var(--studio-accent-fg)] transition-colors hover:bg-[var(--studio-accent-hover)] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          </div>
        </div>

        <div
          ref={codeContainerRef}
          className="max-h-[72vh] overflow-auto bg-[var(--studio-stage)] p-4 font-mono text-xs leading-6"
        >
          {lines.map((line, idx) => {
            const lineNum = idx + 1;
            const isMatch = matchLines.has(lineNum);
            const isComment = line.trim().startsWith('--');
            return (
              <div
                key={lineNum}
                data-line={lineNum}
                className={`flex gap-4 px-2 rounded-sm ${
                  isMatch ? 'bg-[var(--studio-accent)]/20' : 'hover:bg-[var(--studio-surface)]/80'
                }`}
              >
                <span className="w-10 select-none text-right tabular-nums text-[var(--studio-muted)] opacity-60 shrink-0">
                  {lineNum}
                </span>
                <span
                  className={`whitespace-pre ${
                    isComment ? 'text-[var(--studio-muted)]' : 'text-[var(--studio-text)]'
                  }`}
                >
                  {line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
