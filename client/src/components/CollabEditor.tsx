import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, Lock, Unlock, X } from 'lucide-react';
import type { CollabDocState, CollabLanguage } from '../types';

interface CollabEditorProps {
  doc: CollabDocState;
  isHost: boolean;
  onUpdateDoc: (content?: string, language?: CollabLanguage) => void;
  onToggleLock: (locked: boolean) => void;
  onClose: () => void;
}

const LANGUAGE_EXT: Record<CollabLanguage, string> = {
  markdown: 'md',
  typescript: 'ts',
  javascript: 'js',
  plain: 'txt',
};

export function CollabEditor({
  doc,
  isHost,
  onUpdateDoc,
  onToggleLock,
  onClose,
}: CollabEditorProps) {
  const [localContent, setLocalContent] = useState(doc.content);
  const [copied, setCopied] = useState(false);
  const emitTimerRef = useRef<number | null>(null);
  const isFocusedRef = useRef(false);

  // Sync incoming remote updates
  useEffect(() => {
    if (!isFocusedRef.current || doc.content !== localContent) {
      setLocalContent(doc.content);
    }
  }, [doc.content]); // eslint-disable-line react-hooks/exhaustive-deps

  const readOnly = doc.lockedByHost && !isHost;

  const scheduleEmit = (nextContent: string) => {
    if (emitTimerRef.current) {
      window.clearTimeout(emitTimerRef.current);
    }
    emitTimerRef.current = window.setTimeout(() => {
      onUpdateDoc(nextContent, undefined);
    }, 80);
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const next = e.target.value;
    setLocalContent(next);
    scheduleEmit(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = `${localContent.slice(0, start)}  ${localContent.slice(end)}`;
      setLocalContent(updated);
      scheduleEmit(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(localContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const ext = LANGUAGE_EXT[doc.language] ?? 'txt';
    const blob = new Blob([localContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meeting-notes.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/95 shadow-2xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/70 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300">
            <Code2 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">Live Shared Editor</span>
              {doc.lockedByHost && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/30">
                  <Lock className="h-2.5 w-2.5" />
                  {isHost ? 'Locked for guests' : 'Read-only (Host locked)'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              {doc.updatedBy ? `Last edited by ${doc.updatedBy}` : 'Everyone in this room can collaborate'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={doc.language}
            disabled={readOnly}
            onChange={(e) => onUpdateDoc(undefined, e.target.value as CollabLanguage)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-indigo-500 disabled:opacity-50"
          >
            <option value="markdown">Markdown</option>
            <option value="typescript">TypeScript</option>
            <option value="javascript">JavaScript</option>
            <option value="plain">Plain Text</option>
          </select>

          {isHost && (
            <button
              type="button"
              onClick={() => onToggleLock(!doc.lockedByHost)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                doc.lockedByHost
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
              }`}
              title={doc.lockedByHost ? 'Allow everyone to edit' : 'Lock editing to Host only'}
            >
              {doc.lockedByHost ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{doc.lockedByHost ? 'Unlock' : 'Lock'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close editor"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Editor Surface */}
      <textarea
        value={localContent}
        readOnly={readOnly}
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onBlur={() => {
          isFocusedRef.current = false;
        }}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        spellCheck={doc.language === 'markdown' || doc.language === 'plain'}
        placeholder={
          readOnly
            ? 'The host has locked editing for now.'
            : 'Start typing notes, code snippets, or ideas together...'
        }
        className="flex-1 resize-none bg-zinc-950 p-4 font-mono text-sm leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none"
      />
    </div>
  );
}
