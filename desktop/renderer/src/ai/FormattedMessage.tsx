import React, { useState } from 'react';
import { Check, Copy, Download, Eye, Code2, Maximize2, X } from 'lucide-react';

interface FormattedMessageProps {
  text: string;
  isUser?: boolean;
  isStreaming?: boolean;
}

function renderBoldContent(inner: string, isUser: boolean): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const codeRegex = /(`[^`]+`)/g;
  let last = 0;
  let cm: RegExpExecArray | null;
  let k = 0;
  while ((cm = codeRegex.exec(inner)) !== null) {
    if (cm.index > last) parts.push(inner.slice(last, cm.index));
    const codeText = cm[0].slice(1, -1);
    parts.push(
      <code
        key={k++}
        className={`px-1.5 py-[1px] rounded font-mono text-[11px] font-semibold ${
          isUser
            ? 'bg-white/20 text-white'
            : 'bg-slate-100 text-slate-800 dark:bg-white/[0.08] dark:text-slate-200'
        }`}
      >
        {codeText}
      </code>
    );
    last = cm.index + cm[0].length;
  }
  if (last < inner.length) parts.push(inner.slice(last));
  return parts;
}

function renderInline(line: string, isUser: boolean): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className={`px-1.5 py-[1px] rounded font-mono text-[11px] ${
            isUser
              ? 'bg-white/20 text-white'
              : 'bg-slate-100 text-slate-800 dark:bg-white/[0.08] dark:text-slate-200'
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong
          key={keyIdx++}
          className={isUser ? 'font-semibold text-white' : 'font-semibold text-slate-900 dark:text-white'}
        >
          {renderBoldContent(token.slice(2, -2), isUser)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={keyIdx++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (linkMatch) {
        tokens.push(
          <a
            key={keyIdx++}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            className={isUser ? 'underline text-white' : 'underline text-[#0284c7] dark:text-[#00C4CC]'}
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        tokens.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return tokens;
}

function highlightCodeLine(line: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:import|from|export|default|const|let|var|function|return|if|else|elif|for|while|in|def|class|async|await|try|except|catch|finally|print|console|true|false|null|None|True|False)\b|\b\d+(?:\.\d+)?\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = tokenRegex.exec(line)) !== null) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const tok = m[0];
    let cls = 'text-slate-100';
    if (tok.startsWith('//') || tok.startsWith('#')) {
      cls = 'text-slate-500 italic';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 'text-emerald-300';
    } else if (/^\d/.test(tok)) {
      cls = 'text-amber-300';
    } else {
      cls = 'text-sky-300 font-medium';
    }
    out.push(
      <span key={k++} className={cls}>
        {tok}
      </span>
    );
    last = m.index + tok.length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out.length > 0 ? out : [line];
}

function getCodeFileExt(lang?: string): string {
  const l = (lang || '').toLowerCase().trim();
  if (l === 'python' || l === 'py') return 'py';
  if (l === 'typescript' || l === 'ts') return 'ts';
  if (l === 'tsx') return 'tsx';
  if (l === 'javascript' || l === 'js') return 'js';
  if (l === 'jsx') return 'jsx';
  if (l === 'html') return 'html';
  if (l === 'css') return 'css';
  if (l === 'json') return 'json';
  if (l === 'bash' || l === 'sh' || l === 'zsh' || l === 'shell') return 'sh';
  if (l === 'sql') return 'sql';
  if (l === 'markdown' || l === 'md') return 'md';
  if (l === 'yaml' || l === 'yml') return 'yaml';
  if (l === 'xml' || l === 'svg') return l;
  if (l === 'java' || l === 'go' || l === 'c' || l === 'cpp') return l;
  if (l === 'rust' || l === 'rs') return 'rs';
  return 'txt';
}

const isPreviewableCode = (code: string, lang?: string): boolean => {
  const l = (lang || '').toLowerCase().trim();
  if (l === 'html' || l === 'htm' || l === 'svg') return true;
  const trimmed = code.trim().toLowerCase();
  return trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html') || trimmed.startsWith('<svg');
};

const buildPreviewSrcDoc = (code: string, lang?: string): string => {
  const l = (lang || '').toLowerCase().trim();
  if (l === 'svg' || code.trim().toLowerCase().startsWith('<svg')) {
    return `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#ffffff;">${code}</body></html>`;
  }
  return code;
};

const CodeBlock: React.FC<{ code: string; lang?: string }> = ({ code, lang }) => {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const canPreview = isPreviewableCode(code, lang);
  const [viewMode, setViewMode] = useState<'code' | 'preview'>('code');
  const [expandedPreview, setExpandedPreview] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const handleSave = async () => {
    const ext = getCodeFileExt(lang);
    const defaultName = `mystudio-code.${ext}`;
    if (window.electronAPI?.aiSaveTextFile) {
      const res = await window.electronAPI.aiSaveTextFile(defaultName, code);
      if (res?.success) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
      }
      return;
    }
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <>
      <div className="my-2 rounded-xl overflow-hidden border border-slate-700/70 bg-[#0F1219] text-slate-100 shadow-sm">
        <div className="px-2.5 py-1.5 bg-[#181C26] border-b border-slate-700/70 flex items-center justify-between gap-1.5 text-[10px] text-slate-400">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="uppercase tracking-wider font-mono font-semibold text-slate-300 truncate">
              {lang || 'code'}
            </span>
            {canPreview && (
              <div className="inline-flex items-center rounded-md bg-slate-800/90 p-0.5 border border-slate-700/70 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('code')}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors cursor-pointer ${
                    viewMode === 'code'
                      ? 'bg-slate-700 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Code2 className="w-2.5 h-2.5" />
                  <span>Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors cursor-pointer ${
                    viewMode === 'preview'
                      ? 'bg-[#0095F6] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="w-2.5 h-2.5" />
                  <span>Preview</span>
                </button>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canPreview && (
              <button
                type="button"
                onClick={() => setExpandedPreview(true)}
                className="flex items-center justify-center p-1 rounded hover:bg-slate-700/60 hover:text-white transition-colors cursor-pointer"
                title="Open interactive fullscreen preview"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-700/60 hover:text-white transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-700/60 hover:text-white transition-colors cursor-pointer"
              title="Save code to file"
            >
              {saved ? <Check className="w-3 h-3 text-emerald-400" /> : <Download className="w-3 h-3" />}
              {saved ? 'Saved' : 'Save'}
            </button>
          </div>
        </div>
        {canPreview && viewMode === 'preview' ? (
          <div className="bg-white">
            <iframe
              title="Live Interactive Preview"
              srcDoc={buildPreviewSrcDoc(code, lang)}
              sandbox="allow-scripts allow-forms"
              className="w-full h-[260px] border-0 block bg-white"
            />
          </div>
        ) : (
          <pre className="p-3 overflow-x-auto text-[11.2px] font-mono leading-[1.6]">
            <code>
              {code.split('\n').map((ln, idx) => (
                <div key={idx}>{highlightCodeLine(ln)}</div>
              ))}
            </code>
          </pre>
        )}
      </div>

      {expandedPreview && (
        <div
          className="fixed inset-0 z-[260] bg-black/75 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setExpandedPreview(false)}
        >
          <div
            className="w-full max-w-5xl h-[82vh] rounded-2xl overflow-hidden border border-slate-700 bg-[#181C26] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-700/80 flex items-center justify-between text-xs text-slate-200">
              <div className="flex items-center gap-2 font-medium">
                <Eye className="w-4 h-4 text-[#00C4CC]" />
                <span>Interactive Live Preview ({(lang || 'html').toUpperCase()})</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedPreview(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/70 flex items-center justify-center cursor-pointer"
                title="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title="Expanded Interactive Preview"
              srcDoc={buildPreviewSrcDoc(code, lang)}
              sandbox="allow-scripts allow-forms"
              className="w-full flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}
    </>
  );
};

function parseTableBlock(
  lines: string[],
  startIdx: number
): { headers: string[]; rows: string[][]; nextIdx: number } | null {
  if (startIdx + 1 >= lines.length) return null;
  const headerLine = lines[startIdx].trim();
  const sepLine = lines[startIdx + 1].trim();
  if (!headerLine.includes('|') || !/^\|?[\s:-]+\|/.test(sepLine)) return null;

  const splitRow = (row: string) =>
    row
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  const headers = splitRow(headerLine);
  const rows: string[][] = [];
  let idx = startIdx + 2;
  while (idx < lines.length && lines[idx].trim().includes('|')) {
    rows.push(splitRow(lines[idx].trim()));
    idx += 1;
  }
  return { headers, rows, nextIdx: idx - 1 };
}

export const FormattedMessage: React.FC<FormattedMessageProps> = ({
  text,
  isUser = false,
  isStreaming = false,
}) => {
  if (!text) return null;

  const segments: Array<{ type: 'text' | 'code'; content: string; lang?: string }> = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)(?:```|$)/g;
  let cursor = 0;
  let m: RegExpExecArray | null;

  while ((m = fenceRegex.exec(text)) !== null) {
    if (m.index > cursor) {
      segments.push({ type: 'text', content: text.slice(cursor, m.index) });
    }
    segments.push({
      type: 'code',
      lang: m[1] || undefined,
      content: m[2].replace(/\n$/, ''),
    });
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    segments.push({ type: 'text', content: text.slice(cursor) });
  }

  return (
    <div className="space-y-1.5 text-[12.3px] leading-[1.6] break-words">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'code') {
          return <CodeBlock key={sIdx} code={seg.content} lang={seg.lang} />;
        }

        const lines = seg.content.split('\n');
        const nodes: React.ReactNode[] = [];

        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          const rawLine = lines[lIdx];
          const trimmed = rawLine.trim();
          const leadingSpaces = rawLine.length - rawLine.trimStart().length;
          const isLastLine = sIdx === segments.length - 1 && lIdx === lines.length - 1;
          const streamingCaret =
            isStreaming && isLastLine ? (
              <span className="inline-block w-1.5 h-3.5 bg-[#00a9eb] ml-1 align-middle animate-pulse rounded-sm" />
            ) : null;

          if (!trimmed) {
            nodes.push(<div key={lIdx} className="h-1" />);
            continue;
          }

          // Markdown Table
          const table = parseTableBlock(lines, lIdx);
          if (table) {
            nodes.push(
              <div
                key={`tbl-${lIdx}`}
                className="my-1.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-[#343844] bg-white dark:bg-[#181A20]"
              >
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100/80 dark:bg-[#222631] border-b border-slate-200 dark:border-[#343844]">
                      {table.headers.map((h, hi) => (
                        <th key={hi} className="px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-100">
                          {renderInline(h, isUser)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, ri) => (
                      <tr key={ri} className="border-b last:border-b-0 border-slate-100 dark:border-[#292D36]">
                        {table.headers.map((_, ci) => (
                          <td key={ci} className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                            {renderInline(row[ci] || '', isUser)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            lIdx = table.nextIdx;
            continue;
          }

          // Horizontal divider
          if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
            nodes.push(<hr key={lIdx} className="border-slate-200 dark:border-slate-700 my-1.5" />);
            continue;
          }

          // Blockquote
          const qMatch = trimmed.match(/^>\s?(.*)$/);
          if (qMatch) {
            nodes.push(
              <blockquote
                key={lIdx}
                className="border-l-2 border-[#00a9eb] pl-2.5 py-0.5 text-slate-600 dark:text-slate-300 italic bg-slate-200/35 dark:bg-slate-800/40 rounded-r"
              >
                {renderInline(qMatch[1], isUser)}
                {streamingCaret}
              </blockquote>
            );
            continue;
          }

          // Headings
          const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
          if (hMatch) {
            const level = hMatch[1].length;
            const cls =
              level === 1
                ? 'text-[13.5px] font-bold mt-2'
                : level === 2
                  ? 'text-[13px] font-bold mt-1.5'
                  : 'text-[12.5px] font-semibold mt-1';
            nodes.push(
              <div
                key={lIdx}
                className={`${cls} ${isUser ? 'text-white' : 'text-slate-900 dark:text-white'}`}
              >
                {renderInline(hMatch[2], isUser)}
                {streamingCaret}
              </div>
            );
            continue;
          }

          // Bullet list (*, -, •) with nested indent support
          const bMatch = trimmed.match(/^([*\-•])\s+(.+)$/);
          if (bMatch) {
            const indentClass = leadingSpaces >= 2 ? 'pl-4' : 'pl-0.5';
            nodes.push(
              <div key={lIdx} className={`flex items-start gap-2 ${indentClass}`}>
                <span
                  className={`mt-[7px] w-1.5 h-1.5 rounded-full shrink-0 ${
                    isUser
                      ? 'bg-white/80'
                      : leadingSpaces >= 2
                        ? 'bg-slate-400'
                        : 'bg-[#00a9eb]'
                  }`}
                />
                <span className="flex-1 min-w-0">
                  {renderInline(bMatch[2], isUser)}
                  {streamingCaret}
                </span>
              </div>
            );
            continue;
          }

          // Numbered list (1. , 2. )
          const nMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
          if (nMatch) {
            const indentClass = leadingSpaces >= 2 ? 'pl-4' : 'pl-0.5';
            nodes.push(
              <div key={lIdx} className={`flex items-start gap-1.5 ${indentClass}`}>
                <span
                  className={`font-semibold shrink-0 text-[11.5px] mt-[1px] ${
                    isUser ? 'text-white/90' : 'text-[#0284c7] dark:text-[#00C4CC]'
                  }`}
                >
                  {nMatch[1]}.
                </span>
                <span className="flex-1 min-w-0">
                  {renderInline(nMatch[2], isUser)}
                  {streamingCaret}
                </span>
              </div>
            );
            continue;
          }

          nodes.push(
            <p key={lIdx} className="m-0">
              {renderInline(trimmed, isUser)}
              {streamingCaret}
            </p>
          );
        }

        return (
          <div key={sIdx} className="space-y-1">
            {nodes}
          </div>
        );
      })}
    </div>
  );
};
