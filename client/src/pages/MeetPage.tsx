import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Crown,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  ShieldAlert,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { AdmitBanner } from '../components/AdmitBanner';
import { CollabEditor } from '../components/CollabEditor';
import { ScreenAnnotationOverlay } from '../components/ScreenAnnotationOverlay';
import { SidePanel } from '../components/SidePanel';
import { VideoTile } from '../components/VideoTile';
import { useWebRTC } from '../hooks/useWebRTC';
import { buildMeetUrl, fetchRoomSummary } from '../lib/api';
import { getHostToken, getSavedDisplayName, saveDisplayName } from '../lib/storage';
import type { RoomSummary } from '../types';

interface RenderTile {
  key: string;
  stream: MediaStream | null;
  name: string;
  isLocal: boolean;
  isHost: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  isScreen: boolean;
}

export function MeetPage() {
  const { meetId: rawMeetId } = useParams<{ meetId: string }>();
  const meetId = (rawMeetId ?? '').trim().toLowerCase();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState<string>(() => getSavedDisplayName());
  const [roomSummary, setRoomSummary] = useState<RoomSummary | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'chat' | 'people'>('chat');
  const [unreadChat, setUnreadChat] = useState(0);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const prevChatLenRef = useRef(0);
  const isHostBrowser = Boolean(meetId && getHostToken(meetId));

  const {
    status,
    statusMessage,
    mediaWarning,
    localStream,
    screenStream,
    audioEnabled,
    videoEnabled,
    isScreenSharing,
    self,
    participants,
    waitingGuests,
    chatMessages,
    annotations,
    remotePointers,
    collabDoc,
    remoteStreams,
    initLocalMedia,
    joinMeeting,
    toggleAudio,
    toggleVideo,
    startScreenShare,
    admitGuest,
    rejectGuest,
    kickParticipant,
    sendChatMessage,
    sendPointerMove,
    addAnnotation,
    clearAnnotations,
    updateCollabDoc,
    toggleCollabDocLock,
    leaveCall,
  } = useWebRTC(meetId);

  // Fetch room status & initialize lobby preview media
  useEffect(() => {
    if (!meetId) return;
    fetchRoomSummary(meetId)
      .then(setRoomSummary)
      .catch(() => setRoomSummary(null));
    void initLocalMedia();
  }, [meetId, initLocalMedia]);

  // Track unread chat messages when drawer is closed or on people tab
  useEffect(() => {
    if (chatMessages.length > prevChatLenRef.current) {
      const added = chatMessages.length - prevChatLenRef.current;
      if (!panelOpen || panelTab !== 'chat') {
        setUnreadChat((c) => c + added);
      }
    }
    prevChatLenRef.current = chatMessages.length;
  }, [chatMessages.length, panelOpen, panelTab]);

  const handleOpenPanel = (tab: 'chat' | 'people') => {
    if (panelOpen && panelTab === tab) {
      setPanelOpen(false);
      return;
    }
    setPanelTab(tab);
    setPanelOpen(true);
    if (tab === 'chat') {
      setUnreadChat(0);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = displayName.trim() || 'Guest';
    saveDisplayName(clean);
    await joinMeeting(clean);
  };

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(buildMeetUrl(meetId));
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Build ordered list of video/screen tiles
  const tiles = useMemo<RenderTile[]>(() => {
    const list: RenderTile[] = [];

    // Local camera tile
    list.push({
      key: 'local-cam',
      stream: localStream,
      name: self?.name ?? (displayName.trim() || 'You'),
      isLocal: true,
      isHost: self?.role === 'host',
      audioEnabled,
      videoEnabled,
      isScreen: false,
    });

    // Local screen share tile
    if (screenStream) {
      list.push({
        key: 'local-screen',
        stream: screenStream,
        name: `${self?.name ?? 'You'}'s screen`,
        isLocal: true,
        isHost: self?.role === 'host',
        audioEnabled: true,
        videoEnabled: true,
        isScreen: true,
      });
    }

    // Remote participants
    for (const p of participants) {
      if (p.socketId === self?.socketId) continue;
      const streams = remoteStreams[p.socketId];
      list.push({
        key: `cam-${p.socketId}`,
        stream: streams?.cameraStream ?? null,
        name: p.name,
        isLocal: false,
        isHost: p.role === 'host',
        audioEnabled: p.mediaState.audioEnabled,
        videoEnabled: p.mediaState.videoEnabled,
        isScreen: false,
      });

      if (p.mediaState.isScreenSharing && streams?.screenStream) {
        list.push({
          key: `screen-${p.socketId}`,
          stream: streams.screenStream,
          name: `${p.name}'s screen`,
          isLocal: false,
          isHost: p.role === 'host',
          audioEnabled: true,
          videoEnabled: true,
          isScreen: true,
        });
      }
    }

    return list;
  }, [
    audioEnabled,
    displayName,
    localStream,
    participants,
    remoteStreams,
    screenStream,
    self?.name,
    self?.role,
    self?.socketId,
    videoEnabled,
  ]);

  // Determine active Stage tile (pinned tile or first active screen share)
  const stageTile = useMemo(() => {
    if (pinnedKey) {
      const found = tiles.find((t) => t.key === pinnedKey);
      if (found) return found;
    }
    return tiles.find((t) => t.isScreen) ?? null;
  }, [pinnedKey, tiles]);

  const sideTiles = useMemo(() => {
    if (!stageTile) return tiles;
    return tiles.filter((t) => t.key !== stageTile.key);
  }, [stageTile, tiles]);

  const isHost = self?.role === 'host';

  // ==================== LOBBY / PRE-JOIN ====================
  if (status === 'lobby') {
    const roomNotFound = roomSummary && !roomSummary.exists && !isHostBrowser;

    return (
      <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
        <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 transition hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </button>
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5">
            <span className="font-mono text-xs text-zinc-300">{meetId}</span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="text-zinc-400 transition hover:text-white"
              title="Copy meeting link"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-8 px-6 py-8 lg:flex-row lg:gap-12">
          {/* Local Preview */}
          <div className="w-full max-w-xl space-y-3">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
              <VideoTile
                stream={localStream}
                name={displayName.trim() || 'Preview'}
                isLocal
                isHost={isHostBrowser}
                audioEnabled={audioEnabled}
                videoEnabled={videoEnabled}
              />

              {/* Preview controls */}
              <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-zinc-700/70 bg-zinc-950/80 px-4 py-2 backdrop-blur-md">
                <button
                  type="button"
                  onClick={toggleAudio}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                    audioEnabled
                      ? 'bg-zinc-800 text-white hover:bg-zinc-700'
                      : 'bg-rose-600 text-white hover:bg-rose-500'
                  }`}
                  title={audioEnabled ? 'Mute mic' : 'Unmute mic'}
                >
                  {audioEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={toggleVideo}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                    videoEnabled
                      ? 'bg-zinc-800 text-white hover:bg-zinc-700'
                      : 'bg-rose-600 text-white hover:bg-rose-500'
                  }`}
                  title={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
                >
                  {videoEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mediaWarning && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                {mediaWarning}
              </div>
            )}
          </div>

          {/* Join Form */}
          <div className="w-full max-w-sm space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-xl">
            <div>
              {isHostBrowser && (
                <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30">
                  <Crown className="h-3 w-3" />
                  You are the Host
                </span>
              )}
              <h1 className="text-2xl font-bold text-white">Ready to join?</h1>
              <p className="mt-1 text-sm text-zinc-400">
                {roomNotFound
                  ? 'This meeting ID was not found or has ended.'
                  : isHostBrowser
                  ? 'You can enter directly and admit guests as they knock.'
                  : 'Enter your name and ask the host to let you in.'}
              </p>
            </div>

            {roomSummary?.exists && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs text-zinc-300">
                {roomSummary.participantCount === 0
                  ? 'No one is in the call yet.'
                  : `${roomSummary.participantCount} participant${
                      roomSummary.participantCount > 1 ? 's' : ''
                    } currently in the call`}
              </div>
            )}

            <form onSubmit={handleJoinSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Your Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={Boolean(roomNotFound)}
                className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isHostBrowser ? 'Join as Host' : 'Ask to Join'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ==================== CONNECTING / WAITING / TERMINAL STATES ====================
  if (status !== 'in-call') {
    const isWaiting = status === 'waiting' || status === 'connecting';

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-6 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
            {isWaiting ? (
              <Loader2 className="h-7 w-7 animate-spin" />
            ) : (
              <ShieldAlert className="h-7 w-7 text-rose-400" />
            )}
          </div>

          <h2 className="text-xl font-bold text-white">
            {status === 'connecting' && 'Connecting...'}
            {status === 'waiting' && 'Asking to join'}
            {status === 'rejected' && 'Entry declined'}
            {status === 'kicked' && 'Removed from meeting'}
            {status === 'error' && 'Unable to join'}
            {status === 'left' && 'You left the meeting'}
          </h2>

          <p className="mt-2 text-sm text-zinc-400">
            {statusMessage ||
              (status === 'waiting'
                ? 'Waiting for the host to admit you...'
                : 'Your session has ended.')}
          </p>

          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-700"
            >
              Return Home
            </button>
            {status === 'left' && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500"
              >
                Rejoin
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== IN-CALL MEETING VIEW ====================
  const gridColsClass =
    tiles.length <= 1
      ? 'grid-cols-1 max-w-4xl mx-auto'
      : tiles.length === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : tiles.length <= 4
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800/80 bg-zinc-950/90 px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600">
            <Video className="h-4 w-4 text-white" />
          </div>
          <span className="hidden font-semibold text-white sm:inline">MeetFlow</span>
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1">
            <span className="font-mono text-xs text-zinc-300">{meetId}</span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Copy link</span>
                </>
              )}
            </button>
          </div>
          {isHost && (
            <span className="hidden items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30 md:inline-flex">
              <Crown className="h-3 w-3" />
              Host
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="rounded-lg bg-zinc-900 px-2.5 py-1 ring-1 ring-zinc-800">
            {participants.length} in call
          </span>
        </div>
      </header>

      {/* Host Knock Notification */}
      {isHost && (
        <AdmitBanner
          waitingGuests={waitingGuests}
          onAdmit={admitGuest}
          onReject={rejectGuest}
        />
      )}

      {/* Main Stage + Side Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-w-0 flex-1 flex-col p-3 sm:p-4">
          {editorOpen ? (
            <div className="flex h-full flex-col gap-3 lg:flex-row">
              <div className="min-h-0 flex-1">
                <CollabEditor
                  doc={collabDoc}
                  isHost={isHost}
                  onUpdateDoc={updateCollabDoc}
                  onToggleLock={toggleCollabDocLock}
                  onClose={() => setEditorOpen(false)}
                />
              </div>
              {tiles.length > 0 && (
                <div className="flex shrink-0 gap-3 overflow-x-auto lg:w-64 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
                  {tiles.map((tile) => (
                    <div key={tile.key} className="w-48 shrink-0 lg:w-full">
                      <VideoTile
                        compact
                        stream={tile.stream}
                        name={tile.name}
                        isLocal={tile.isLocal}
                        isHost={tile.isHost}
                        audioEnabled={tile.audioEnabled}
                        videoEnabled={tile.videoEnabled}
                        isScreen={tile.isScreen}
                        isPinned={pinnedKey === tile.key}
                        onTogglePin={() => {
                          setEditorOpen(false);
                          setPinnedKey(tile.key);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : stageTile ? (
            <div className="flex h-full flex-col gap-3 lg:flex-row">
              {/* Primary stage (Screen share or Pinned) */}
              <div className="relative min-h-0 flex-1">
                <VideoTile
                  stream={stageTile.stream}
                  name={stageTile.name}
                  isLocal={stageTile.isLocal}
                  isHost={stageTile.isHost}
                  audioEnabled={stageTile.audioEnabled}
                  videoEnabled={stageTile.videoEnabled}
                  isScreen={stageTile.isScreen}
                  isPinned={pinnedKey === stageTile.key}
                  onTogglePin={() =>
                    setPinnedKey((prev) => (prev === stageTile.key ? null : stageTile.key))
                  }
                />
                {stageTile.isScreen && (
                  <ScreenAnnotationOverlay
                    strokes={annotations}
                    remotePointers={remotePointers}
                    onMovePointer={sendPointerMove}
                    onAddStroke={addAnnotation}
                    onClearStrokes={clearAnnotations}
                  />
                )}
              </div>

              {/* Participant strip */}
              {sideTiles.length > 0 && (
                <div className="flex shrink-0 gap-3 overflow-x-auto lg:w-64 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
                  {sideTiles.map((tile) => (
                    <div key={tile.key} className="w-48 shrink-0 lg:w-full">
                      <VideoTile
                        compact
                        stream={tile.stream}
                        name={tile.name}
                        isLocal={tile.isLocal}
                        isHost={tile.isHost}
                        audioEnabled={tile.audioEnabled}
                        videoEnabled={tile.videoEnabled}
                        isScreen={tile.isScreen}
                        isPinned={pinnedKey === tile.key}
                        onTogglePin={() =>
                          setPinnedKey((prev) => (prev === tile.key ? null : tile.key))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className={`grid h-full w-full auto-rows-fr gap-3 ${gridColsClass}`}>
              {tiles.map((tile) => (
                <VideoTile
                  key={tile.key}
                  stream={tile.stream}
                  name={tile.name}
                  isLocal={tile.isLocal}
                  isHost={tile.isHost}
                  audioEnabled={tile.audioEnabled}
                  videoEnabled={tile.videoEnabled}
                  isScreen={tile.isScreen}
                  isPinned={pinnedKey === tile.key}
                  onTogglePin={() =>
                    setPinnedKey((prev) => (prev === tile.key ? null : tile.key))
                  }
                />
              ))}
            </div>
          )}
        </main>

        <SidePanel
          open={panelOpen}
          activeTab={panelTab}
          onTabChange={(tab) => {
            setPanelTab(tab);
            if (tab === 'chat') setUnreadChat(0);
          }}
          onClose={() => setPanelOpen(false)}
          isHost={isHost}
          selfSocketId={self?.socketId}
          participants={participants}
          waitingGuests={waitingGuests}
          chatMessages={chatMessages}
          onSendChat={sendChatMessage}
          onAdmitGuest={admitGuest}
          onRejectGuest={rejectGuest}
          onKickParticipant={kickParticipant}
        />
      </div>

      {/* Bottom Control Bar */}
      <footer className="flex h-20 shrink-0 items-center justify-center border-t border-zinc-800/80 bg-zinc-950/95 px-4">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={toggleAudio}
            className={`flex h-12 w-12 items-center justify-center rounded-2xl transition ${
              audioEnabled
                ? 'bg-zinc-800 text-white hover:bg-zinc-700'
                : 'bg-rose-600 text-white hover:bg-rose-500'
            }`}
            title={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
          >
            {audioEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={toggleVideo}
            className={`flex h-12 w-12 items-center justify-center rounded-2xl transition ${
              videoEnabled
                ? 'bg-zinc-800 text-white hover:bg-zinc-700'
                : 'bg-rose-600 text-white hover:bg-rose-500'
            }`}
            title={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
          >
            {videoEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={startScreenShare}
            className={`flex h-12 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition ${
              isScreenSharing
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
            }`}
            title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          >
            {isScreenSharing ? (
              <>
                <MonitorOff className="h-5 w-5" />
                <span className="hidden sm:inline">Stop Share</span>
              </>
            ) : (
              <>
                <MonitorUp className="h-5 w-5" />
                <span className="hidden sm:inline">Share Screen</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setEditorOpen((v) => !v)}
            className={`flex h-12 items-center gap-2 rounded-2xl px-4 text-sm font-semibold transition ${
              editorOpen
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
            }`}
            title="Live Collaborative Editor"
          >
            <Code2 className="h-5 w-5" />
            <span className="hidden sm:inline">Live Editor</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenPanel('chat')}
            className={`relative flex h-12 w-12 items-center justify-center rounded-2xl transition ${
              panelOpen && panelTab === 'chat'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
            }`}
            title="Meeting Chat"
          >
            <MessageSquare className="h-5 w-5" />
            {unreadChat > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-indigo-500 px-1 text-[10px] font-bold text-white">
                {unreadChat}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleOpenPanel('people')}
            className={`relative flex h-12 w-12 items-center justify-center rounded-2xl transition ${
              panelOpen && panelTab === 'people'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
            }`}
            title="Participants & Waiting Room"
          >
            <Users className="h-5 w-5" />
            {isHost && waitingGuests.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-zinc-950">
                {waitingGuests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={leaveCall}
            className="ml-1 flex h-12 items-center gap-2 rounded-2xl bg-rose-600 px-5 text-sm font-semibold text-white transition hover:bg-rose-500"
            title="Leave meeting"
          >
            <PhoneOff className="h-5 w-5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
