import { Check, UserPlus, X } from 'lucide-react';
import type { WaitingGuest } from '../types';

interface AdmitBannerProps {
  waitingGuests: WaitingGuest[];
  onAdmit: (guestSocketId: string) => void;
  onReject: (guestSocketId: string) => void;
}

export function AdmitBanner({ waitingGuests, onAdmit, onReject }: AdmitBannerProps) {
  if (waitingGuests.length === 0) return null;

  const first = waitingGuests[0];
  const extraCount = waitingGuests.length - 1;

  return (
    <div className="fixed right-4 top-16 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-indigo-500/40 bg-zinc-900/95 p-4 shadow-2xl shadow-black/60 backdrop-blur-xl">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30">
          <UserPlus className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">
            <span className="truncate">{first.name}</span> wants to join
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">
            {extraCount > 0
              ? `+${extraCount} more waiting in lobby`
              : 'Waiting for your approval'}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onAdmit(first.socketId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
            >
              <Check className="h-3.5 w-3.5" />
              Admit
            </button>
            <button
              type="button"
              onClick={() => onReject(first.socketId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-200"
            >
              <X className="h-3.5 w-3.5" />
              Deny
            </button>
            {extraCount > 0 && (
              <button
                type="button"
                onClick={() => waitingGuests.forEach((g) => onAdmit(g.socketId))}
                className="ml-auto text-xs font-medium text-indigo-300 hover:text-indigo-200"
              >
                Admit all ({waitingGuests.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
