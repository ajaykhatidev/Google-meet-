import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  Link2,
  Plus,
  Sparkles,
  Video,
} from 'lucide-react';
import { buildMeetUrl, createMeeting, extractMeetId } from '../lib/api';
import { saveHostToken } from '../lib/storage';

export function HomePage() {
  const navigate = useNavigate();
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createdMeetId, setCreatedMeetId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCreateMeeting = async () => {
    setCreating(true);
    setJoinError(null);
    try {
      const { meetId, hostToken } = await createMeeting();
      saveHostToken(meetId, hostToken);
      setCreatedMeetId(meetId);
      setCopied(false);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to create meeting.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyGeneratedLink = async () => {
    if (!createdMeetId) return;
    await navigator.clipboard.writeText(buildMeetUrl(createdMeetId));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractMeetId(joinInput);
    if (!id) {
      setJoinError('Please enter a valid Meet ID or full meeting link.');
      return;
    }
    navigate(`/meet/${id}`);
  };

  const generatedUrl = createdMeetId ? buildMeetUrl(createdMeetId) : '';

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Subtle ambient glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[44rem] -translate-x-1/2 rounded-full bg-indigo-600/15 blur-3xl" />

      {/* Top Navigation */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 shadow-lg shadow-indigo-600/30">
            <Video className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">MeetFlow</span>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <div className="w-full space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Instant meetings with host-controlled entry
          </div>

          <h1 className="text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
            Screen share &amp; talk,
            <span className="block bg-gradient-to-r from-indigo-400 to-emerald-400 bg-clip-text text-transparent">
              in separate private rooms.
            </span>
          </h1>

          <p className="mx-auto max-w-xl text-base leading-relaxed text-zinc-400">
            Generate a unique meeting link in one click. Share it with anyone — guests wait in the
            lobby until you click <strong className="text-zinc-200">Admit</strong>.
          </p>

          {/* Primary Actions */}
          <div className="mx-auto flex max-w-xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-center">
            <button
              type="button"
              onClick={handleCreateMeeting}
              disabled={creating}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:bg-indigo-500 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {creating ? 'Generating link...' : 'Create New Meeting'}
            </button>

            <form onSubmit={handleJoinSubmit} className="flex flex-1 items-center gap-2 sm:max-w-md">
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 focus-within:border-indigo-500">
                <Link2 className="h-4 w-4 shrink-0 text-zinc-500" />
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value);
                    setJoinError(null);
                  }}
                  placeholder="Enter Meet ID or paste link"
                  className="w-full bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
              >
                Join
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>

          {joinError && (
            <p className="text-sm font-medium text-rose-400">{joinError}</p>
          )}

          {/* Generated Link Card */}
          {createdMeetId && (
            <div className="mx-auto max-w-xl rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-left backdrop-blur">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  Meeting Link Ready (You are Host)
                </span>
                <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-xs text-zinc-300">
                  {createdMeetId}
                </span>
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readOnly
                  value={generatedUrl}
                  onClick={(e) => e.currentTarget.select()}
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyGeneratedLink}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-700"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/meet/${createdMeetId}`)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                  >
                    Start Meet
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
