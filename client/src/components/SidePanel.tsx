import { useEffect, useRef, useState } from 'react';
import { Check, Crown, MessageSquare, Mic, MicOff, Send, UserMinus, Users, Video, VideoOff, X } from 'lucide-react';
import type { ChatMessage, Participant, WaitingGuest } from '../types';

interface SidePanelProps {
  open: boolean;
  activeTab: 'chat' | 'people';
  onTabChange: (tab: 'chat' | 'people') => void;
  onClose: () => void;
  isHost: boolean;
  selfSocketId?: string;
  participants: Participant[];
  waitingGuests: WaitingGuest[];
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
  onAdmitGuest: (guestSocketId: string) => void;
  onRejectGuest: (guestSocketId: string) => void;
  onKickParticipant: (targetSocketId: string) => void;
}

export function SidePanel({
  open,
  activeTab,
  onTabChange,
  onClose,
  isHost,
  selfSocketId,
  participants,
  waitingGuests,
  chatMessages,
  onSendChat,
  onAdmitGuest,
  onRejectGuest,
  onKickParticipant,
}: SidePanelProps) {
  const [draft, setDraft] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, open, activeTab]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendChat(draft);
    setDraft('');
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-zinc-800 bg-zinc-900/95 backdrop-blur-xl sm:w-80 lg:w-96">
      {/* Header tabs */}
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2.5">
        <div className="flex items-center gap-1 rounded-xl bg-zinc-950 p-1">
          <button
            type="button"
            onClick={() => onTabChange('chat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeTab === 'chat'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Chat
          </button>
          <button
            type="button"
            onClick={() => onTabChange('people')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeTab === 'people'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            People ({participants.length})
            {isHost && waitingGuests.length > 0 && (
              <span className="ml-0.5 rounded-full bg-indigo-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {waitingGuests.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Chat Body */}
      {activeTab === 'chat' ? (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {chatMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-zinc-500">
                <MessageSquare className="mb-2 h-8 w-8 opacity-40" />
                <p className="text-sm font-medium text-zinc-400">No messages yet</p>
                <p className="mt-1 text-xs">Messages are visible only to people in this room.</p>
              </div>
            ) : (
              chatMessages.map((msg) => {
                const isMine = msg.senderSocketId === selfSocketId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span className="font-medium text-zinc-300">
                        {isMine ? 'You' : msg.senderName}
                      </span>
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div
                      className={`max-w-[85%] break-words rounded-2xl px-3.5 py-2 text-sm ${
                        isMine
                          ? 'rounded-tr-sm bg-indigo-600 text-white'
                          : 'rounded-tl-sm bg-zinc-800 text-zinc-100'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSubmit} className="border-t border-zinc-800 p-3">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-700/80 bg-zinc-950 px-3 py-1.5 focus-within:border-indigo-500">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Send a message..."
                className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="rounded-lg p-1.5 text-indigo-400 transition hover:bg-indigo-500/15 disabled:opacity-30"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </>
      ) : (
        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {/* Waiting Room Section (Host only) */}
          {isHost && waitingGuests.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Waiting to Join ({waitingGuests.length})
                </h3>
              </div>
              <div className="space-y-2">
                {waitingGuests.map((guest) => (
                  <div
                    key={guest.socketId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-2.5"
                  >
                    <span className="truncate text-sm font-medium text-white">{guest.name}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAdmitGuest(guest.socketId)}
                        title="Admit"
                        className="rounded-lg bg-emerald-600 p-1.5 text-white transition hover:bg-emerald-500"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectGuest(guest.socketId)}
                        title="Deny"
                        className="rounded-lg bg-zinc-800 p-1.5 text-zinc-300 transition hover:bg-rose-600 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Participants */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              In This Meeting ({participants.length})
            </h3>
            <div className="space-y-2">
              {participants.map((p) => {
                const isMe = p.socketId === selfSocketId;
                return (
                  <div
                    key={p.socketId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-medium text-zinc-100">
                        {p.name} {isMe ? '(You)' : ''}
                      </span>
                      {p.role === 'host' && (
                        <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-zinc-400">
                      {p.mediaState.audioEnabled ? (
                        <Mic className="h-3.5 w-3.5 text-zinc-300" />
                      ) : (
                        <MicOff className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      {p.mediaState.videoEnabled ? (
                        <Video className="h-3.5 w-3.5 text-zinc-300" />
                      ) : (
                        <VideoOff className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      {isHost && !isMe && (
                        <button
                          type="button"
                          onClick={() => onKickParticipant(p.socketId)}
                          title="Remove from meeting"
                          className="ml-1 rounded-md p-1 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
