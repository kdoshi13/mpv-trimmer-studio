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
      const m = line.match(/^--\s+(\d+\.\s+.+)$/);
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
        <div className="rounded-lg border border-[#232B38] bg-[#131822] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Script Modules</h2>
            <span className="font-mono tabular-nums text-xs text-[#94A3B8]">
              {lines.length} lines
            </span>
          </div>

          <nav className="space-y-1">
            {sections.map((sec) => (
              <button
                key={sec.line}
                type="button"
                onClick={() => jumpToLine(sec.line)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] transition-colors hover:bg-[#1B2230] hover:text-[#F8FAFC]"
              >
                <span className="truncate">{sec.label}</span>
                <span className="font-mono tabular-nums text-[11px] text-[#64748B] shrink-0">
                  L{sec.line}
                </span>
              </button>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Lua Code Viewer */}
      <div className="lg:col-span-9 flex flex-col rounded-lg border border-[#232B38] bg-[#131822]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B38] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="font-mono text-sm font-semibold text-[#F1F5F9]">trimmer.lua</h2>
            <span className="text-xs text-[#94A3B8]">
              Lua 5.1 / LuaJIT · mp.assdraw · mp.command_native_async
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search symbol..."
                className="w-44 rounded-md border border-[#232B38] bg-[#0B0E14] py-1.5 pl-8 pr-3 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:border-[#E59A3C] focus:outline-none"
              />
            </div>

            {query.trim() && (
              <span className="font-mono tabular-nums text-xs text-[#94A3B8]">
                {matchLines.size} matches
              </span>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0B0E14] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#334155] whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />
                  Copy Script
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#E59A3C] px-3 py-1.5 text-xs font-semibold text-[#0B0E14] transition-colors hover:bg-[#F0AD56] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          </div>
        </div>

        <div
          ref={codeContainerRef}
          className="max-h-[72vh] overflow-auto bg-[#0B0E14] p-4 font-mono text-xs leading-6"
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
                  isMatch ? 'bg-[#E59A3C]/15' : 'hover:bg-[#131822]/80'
                }`}
              >
                <span className="w-10 select-none text-right tabular-nums text-[#475569] shrink-0">
                  {lineNum}
                </span>
                <span
                  className={`whitespace-pre ${
                    isComment ? 'text-[#64748B]' : 'text-[#E2E8F0]'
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
