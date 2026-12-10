import { useEffect, useRef } from 'react';
import { Crown, MicOff, Monitor, Pin } from 'lucide-react';

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  isLocal?: boolean;
  isHost?: boolean;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
  isScreen?: boolean;
  isPinned?: boolean;
  onTogglePin?: () => void;
  compact?: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function VideoTile({
  stream,
  name,
  isLocal = false,
  isHost = false,
  audioEnabled = true,
  videoEnabled = true,
  isScreen = false,
  isPinned = false,
  onTogglePin,
  compact = false,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
  }, [stream]);

  const hasLiveVideoTrack = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const showVideo = isScreen ? hasLiveVideoTrack : Boolean(videoEnabled && hasLiveVideoTrack);

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl border bg-zinc-900/90 transition-all ${
        isPinned
          ? 'border-indigo-500/70 ring-2 ring-indigo-500/30'
          : 'border-zinc-800/80 hover:border-zinc-700'
      } ${compact ? 'h-36 sm:h-40' : 'h-full w-full min-h-[180px]'}`}
    >
      {/* Keep <video> always mounted so remote audio continues playing even when camera is off */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`h-full w-full ${
          isScreen ? 'bg-black object-contain' : 'object-cover'
        } ${isLocal && !isScreen ? '-scale-x-100' : ''} ${
          showVideo ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-800">
          <div
            className={`flex items-center justify-center rounded-full bg-indigo-500/20 font-semibold text-indigo-300 ring-1 ring-indigo-500/40 ${
              compact ? 'h-12 w-12 text-base' : 'h-20 w-20 text-2xl'
            }`}
          >
            {getInitials(name)}
          </div>
        </div>
      )}

      {/* Top right pin button */}
      {onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          title={isPinned ? 'Unpin' : 'Pin to stage'}
          className={`absolute right-2.5 top-2.5 z-30 rounded-lg p-1.5 backdrop-blur-md transition ${
            isPinned
              ? 'bg-indigo-500 text-white opacity-100'
              : 'bg-zinc-950/70 text-zinc-300 opacity-0 hover:bg-zinc-800 group-hover:opacity-100'
          }`}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Bottom overlay label */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2.5 pt-6">
        <div className="flex min-w-0 items-center gap-1.5">
          {isScreen && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
              <Monitor className="h-3 w-3" />
              Screen
            </span>
          )}
          <span className="truncate text-xs font-medium text-white sm:text-sm">
            {name} {isLocal && !isScreen ? '(You)' : ''}
          </span>
          {isHost && !isScreen && (
            <span
              title="Meeting Host"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/30"
            >
              <Crown className="h-2.5 w-2.5" />
              Host
            </span>
          )}
        </div>

        {!isScreen && !audioEnabled && (
          <span
            title="Microphone muted"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
          >
            <MicOff className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
    </div>
  );
}
