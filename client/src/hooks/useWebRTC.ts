import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { SERVER_URL, fetchIceServers } from '../lib/api';
import { getHostToken } from '../lib/storage';
import type {
  AnnotationStroke,
  CallStatus,
  ChatMessage,
  CollabDocState,
  CollabLanguage,
  MediaState,
  NormalizedPoint,
  Participant,
  RemotePointer,
  RemoteStreams,
  WaitingGuest,
} from '../types';

const DEFAULT_COLLAB_DOC: CollabDocState = {
  content: '',
  language: 'markdown',
  updatedBy: null,
  updatedAt: 0,
  lockedByHost: false,
};

interface PeerEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  receivedStreams: Map<string, MediaStream>;
  screenSenders: RTCRtpSender[];
}

export function useWebRTC(meetId: string) {
  const [status, setStatus] = useState<CallStatus>('lobby');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(true);

  const [self, setSelf] = useState<Participant | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [waitingGuests, setWaitingGuests] = useState<WaitingGuest[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [annotations, setAnnotations] = useState<AnnotationStroke[]>([]);
  const [remotePointers, setRemotePointers] = useState<Record<string, RemotePointer>>({});
  const [collabDoc, setCollabDoc] = useState<CollabDocState>(DEFAULT_COLLAB_DOC);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, RemoteStreams>>({});

  const socketRef = useRef<Socket | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const participantsRef = useRef<Participant[]>([]);
  const selfIdRef = useRef<string | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const mediaStateRef = useRef<MediaState>({
    audioEnabled: true,
    videoEnabled: true,
    isScreenSharing: false,
    screenStreamId: null,
  });

  // Keep refs synced
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  const syncMediaState = useCallback((partial: Partial<MediaState>) => {
    const next: MediaState = {
      ...mediaStateRef.current,
      ...partial,
    };
    mediaStateRef.current = next;
    if (socketRef.current?.connected) {
      socketRef.current.emit('media-state-update', next);
    }
  }, []);

  const reconcilePeerStreams = useCallback((peerSocketId: string) => {
    const entry = peersRef.current.get(peerSocketId);
    if (!entry) return;

    const participant = participantsRef.current.find((p) => p.socketId === peerSocketId);
    const screenStreamId = participant?.mediaState.screenStreamId ?? null;

    let cameraStream: MediaStream | null = null;
    let peerScreenStream: MediaStream | null = null;

    for (const [streamId, stream] of entry.receivedStreams.entries()) {
      const liveTracks = stream.getTracks().filter((t) => t.readyState !== 'ended');
      if (liveTracks.length === 0) {
        entry.receivedStreams.delete(streamId);
        continue;
      }

      if (screenStreamId && streamId === screenStreamId) {
        peerScreenStream = stream;
      } else if (!cameraStream) {
        cameraStream = stream;
      }
    }

    setRemoteStreams((prev) => ({
      ...prev,
      [peerSocketId]: {
        cameraStream,
        screenStream: peerScreenStream,
      },
    }));
  }, []);

  const closePeer = useCallback((peerSocketId: string) => {
    const entry = peersRef.current.get(peerSocketId);
    if (entry) {
      entry.pc.onnegotiationneeded = null;
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.close();
      peersRef.current.delete(peerSocketId);
    }
    setRemoteStreams((prev) => {
      const copy = { ...prev };
      delete copy[peerSocketId];
      return copy;
    });
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const peerSocketId of Array.from(peersRef.current.keys())) {
      closePeer(peerSocketId);
    }
  }, [closePeer]);

  const createPeerConnection = useCallback(
    (peerSocketId: string): PeerEntry => {
      const existing = peersRef.current.get(peerSocketId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
      });

      const entry: PeerEntry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingCandidates: [],
        receivedStreams: new Map(),
        screenSenders: [],
      };
      peersRef.current.set(peerSocketId, entry);

      const myId = selfIdRef.current ?? '';
      const polite = myId < peerSocketId;

      // Attach local camera & mic tracks
      const camStream = localStreamRef.current;
      if (camStream) {
        for (const track of camStream.getTracks()) {
          pc.addTrack(track, camStream);
        }
      } else if (!polite) {
        // Ensure receive-only peers still trigger initial negotiation
        pc.addTransceiver('audio', { direction: 'recvonly' });
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      // Attach active screen share if currently sharing
      const activeScreen = screenStreamRef.current;
      if (activeScreen) {
        for (const track of activeScreen.getTracks()) {
          const sender = pc.addTrack(track, activeScreen);
          entry.screenSenders.push(sender);
        }
      }

      pc.onicecandidate = ({ candidate }) => {
        if (candidate && socketRef.current?.connected) {
          socketRef.current.emit('signal', {
            to: peerSocketId,
            candidate: candidate.toJSON(),
          });
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription && socketRef.current?.connected) {
            socketRef.current.emit('signal', {
              to: peerSocketId,
              description: pc.localDescription.toJSON(),
            });
          }
        } catch (err) {
          console.error('Negotiation error:', err);
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        entry.receivedStreams.set(stream.id, stream);

        event.track.onended = () => {
          reconcilePeerStreams(peerSocketId);
        };
        stream.onremovetrack = () => {
          reconcilePeerStreams(peerSocketId);
        };

        reconcilePeerStreams(peerSocketId);
      };

      return entry;
    },
    [reconcilePeerStreams]
  );

  // Initialize local camera/mic for lobby preview
  const initLocalMedia = useCallback(async () => {
    if (localStreamRef.current) return localStreamRef.current;

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaWarning('Camera/microphone API requires HTTPS or localhost.');
      setAudioEnabled(false);
      setVideoEnabled(false);
      mediaStateRef.current.audioEnabled = false;
      mediaStateRef.current.videoEnabled = false;
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setAudioEnabled(true);
      setVideoEnabled(true);
      setMediaWarning(null);
      mediaStateRef.current.audioEnabled = true;
      mediaStateRef.current.videoEnabled = true;
      return stream;
    } catch {
      // Fallback to audio-only if camera is missing/blocked
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        });
        localStreamRef.current = audioOnly;
        setLocalStream(audioOnly);
        setAudioEnabled(true);
        setVideoEnabled(false);
        mediaStateRef.current.audioEnabled = true;
        mediaStateRef.current.videoEnabled = false;
        setMediaWarning('Camera unavailable — joined with microphone only.');
        return audioOnly;
      } catch {
        setAudioEnabled(false);
        setVideoEnabled(false);
        mediaStateRef.current.audioEnabled = false;
        mediaStateRef.current.videoEnabled = false;
        setMediaWarning('Mic and camera access blocked or unavailable. You can still listen and view.');
        return null;
      }
    }
  }, []);

  const toggleAudio = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) return;

    const next = !audioEnabled;
    for (const track of stream.getAudioTracks()) {
      track.enabled = next;
    }
    setAudioEnabled(next);
    syncMediaState({ audioEnabled: next });
  }, [audioEnabled, syncMediaState]);

  const toggleVideo = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getVideoTracks().length === 0) return;

    const next = !videoEnabled;
    for (const track of stream.getVideoTracks()) {
      track.enabled = next;
    }
    setVideoEnabled(next);
    syncMediaState({ videoEnabled: next });
  }, [videoEnabled, syncMediaState]);

  const stopScreenShare = useCallback(() => {
    const active = screenStreamRef.current;
    if (active) {
      for (const track of active.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    screenStreamRef.current = null;
    setScreenStream(null);

    for (const entry of peersRef.current.values()) {
      for (const sender of entry.screenSenders) {
        try {
          entry.pc.removeTrack(sender);
        } catch {
          // Ignore if already removed
        }
      }
      entry.screenSenders = [];
    }

    syncMediaState({ isScreenSharing: false, screenStreamId: null });
  }, [syncMediaState]);

  const startScreenShare = useCallback(async () => {
    if (screenStreamRef.current) {
      stopScreenShare();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaWarning('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30 },
        },
        audio: true,
      });

      screenStreamRef.current = displayStream;
      setScreenStream(displayStream);

      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenShare();
        };
      }

      for (const entry of peersRef.current.values()) {
        for (const track of displayStream.getTracks()) {
          const sender = entry.pc.addTrack(track, displayStream);
          entry.screenSenders.push(sender);
        }
      }

      syncMediaState({
        isScreenSharing: true,
        screenStreamId: displayStream.id,
      });
    } catch {
      // User cancelled screen picker
    }
  }, [stopScreenShare, syncMediaState]);

  const cleanupCall = useCallback(
    (nextStatus?: CallStatus, message?: string) => {
      stopScreenShare();
      closeAllPeers();

      if (socketRef.current) {
        socketRef.current.emit('leave-room');
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          track.stop();
        }
        localStreamRef.current = null;
        setLocalStream(null);
      }

      setParticipants([]);
      setWaitingGuests([]);
      setAnnotations([]);
      setRemotePointers({});
      setCollabDoc(DEFAULT_COLLAB_DOC);
      setSelf(null);
      selfIdRef.current = null;

      if (nextStatus) {
        setStatus(nextStatus);
        setStatusMessage(message ?? '');
      }
    },
    [closeAllPeers, stopScreenShare]
  );

  const joinMeeting = useCallback(
    async (displayName: string) => {
      setStatus('connecting');
      setStatusMessage('');

      iceServersRef.current = await fetchIceServers();

      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      const socket = io(SERVER_URL || window.location.origin, {
        transports: ['websocket', 'polling'],
      });
      socketRef.current = socket;

      const hostToken = getHostToken(meetId);

      socket.on('connect', () => {
        selfIdRef.current = socket.id ?? null;
        socket.emit('join-room', {
          meetId,
          name: displayName.trim() || 'Guest',
          hostToken,
          mediaState: mediaStateRef.current,
        });
      });

      socket.on('waiting-for-approval', () => {
        setStatus('waiting');
        setStatusMessage('Waiting for the host to let you in...');
      });

      socket.on(
        'room-joined',
        (payload: {
          self: Participant;
          participants: Participant[];
          waitingGuests: WaitingGuest[];
          chatHistory: ChatMessage[];
          annotations?: AnnotationStroke[];
          collabDoc?: CollabDocState;
        }) => {
          selfIdRef.current = payload.self.socketId;
          setSelf(payload.self);
          setParticipants(payload.participants);
          participantsRef.current = payload.participants;
          setWaitingGuests(payload.waitingGuests ?? []);
          setChatMessages(payload.chatHistory ?? []);
          setAnnotations(payload.annotations ?? []);
          if (payload.collabDoc) {
            setCollabDoc(payload.collabDoc);
          }
          setStatus('in-call');

          // Connect to all existing remote participants
          for (const peer of payload.participants) {
            if (peer.socketId !== payload.self.socketId) {
              createPeerConnection(peer.socketId);
            }
          }
        }
      );

      socket.on('participant-joined', ({ participant }: { participant: Participant }) => {
        setParticipants((prev) => {
          const filtered = prev.filter((p) => p.socketId !== participant.socketId);
          const next = [...filtered, participant];
          participantsRef.current = next;
          return next;
        });
        if (participant.socketId !== selfIdRef.current) {
          createPeerConnection(participant.socketId);
        }
      });

      socket.on('participant-left', ({ socketId }: { socketId: string }) => {
        setParticipants((prev) => {
          const next = prev.filter((p) => p.socketId !== socketId);
          participantsRef.current = next;
          return next;
        });
        setRemotePointers((prev) => {
          const copy = { ...prev };
          delete copy[socketId];
          return copy;
        });
        closePeer(socketId);
      });

      socket.on(
        'participant-media-updated',
        ({ socketId, mediaState }: { socketId: string; mediaState: MediaState }) => {
          setParticipants((prev) => {
            const next = prev.map((p) =>
              p.socketId === socketId ? { ...p, mediaState } : p
            );
            participantsRef.current = next;
            return next;
          });
          reconcilePeerStreams(socketId);
        }
      );

      socket.on(
        'guest-knocking',
        ({ waitingGuests: list }: { guest: WaitingGuest; waitingGuests: WaitingGuest[] }) => {
          setWaitingGuests(list);
        }
      );

      socket.on(
        'waiting-list-updated',
        ({ waitingGuests: list }: { waitingGuests: WaitingGuest[] }) => {
          setWaitingGuests(list);
        }
      );

      socket.on('chat-message', (msg: ChatMessage) => {
        setChatMessages((prev) => [...prev, msg]);
      });

      socket.on('remote-pointer', (ptr: RemotePointer) => {
        setRemotePointers((prev) => ({
          ...prev,
          [ptr.socketId]: ptr,
        }));
      });

      socket.on('annotation-added', (stroke: AnnotationStroke) => {
        setAnnotations((prev) => [...prev, stroke]);
      });

      socket.on('annotations-cleared', () => {
        setAnnotations([]);
      });

      socket.on('collab-doc-sync', (doc: CollabDocState) => {
        setCollabDoc(doc);
      });

      socket.on('join-rejected', ({ reason }: { reason: string }) => {
        cleanupCall('rejected', reason);
      });

      socket.on('kicked', ({ reason }: { reason: string }) => {
        cleanupCall('kicked', reason);
      });

      socket.on('join-error', ({ reason }: { reason: string }) => {
        cleanupCall('error', reason);
      });

      socket.on(
        'signal',
        async ({
          from,
          description,
          candidate,
        }: {
          from: string;
          description?: RTCSessionDescriptionInit;
          candidate?: RTCIceCandidateInit;
        }) => {
          const entry = createPeerConnection(from);
          const { pc } = entry;
          const myId = selfIdRef.current ?? '';
          const polite = myId < from;

          try {
            if (description) {
              const readyForOffer =
                !entry.makingOffer &&
                (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
              const offerCollision = description.type === 'offer' && !readyForOffer;

              entry.ignoreOffer = !polite && offerCollision;
              if (entry.ignoreOffer) return;

              entry.isSettingRemoteAnswerPending = description.type === 'answer';
              await pc.setRemoteDescription(description);
              entry.isSettingRemoteAnswerPending = false;

              // Flush queued ICE candidates
              while (entry.pendingCandidates.length > 0) {
                const queued = entry.pendingCandidates.shift();
                if (queued) {
                  await pc.addIceCandidate(queued);
                }
              }

              if (description.type === 'offer') {
                await pc.setLocalDescription();
                if (pc.localDescription && socket.connected) {
                  socket.emit('signal', {
                    to: from,
                    description: pc.localDescription.toJSON(),
                  });
                }
              }
            } else if (candidate) {
              try {
                if (!pc.remoteDescription) {
                  entry.pendingCandidates.push(candidate);
                } else {
                  await pc.addIceCandidate(candidate);
                }
              } catch (err) {
                if (!entry.ignoreOffer) throw err;
              }
            }
          } catch (err) {
            console.error('WebRTC signaling failure:', err);
          }
        }
      );
    },
    [cleanupCall, closePeer, createPeerConnection, meetId, reconcilePeerStreams]
  );

  const admitGuest = useCallback(
    (guestSocketId: string) => {
      socketRef.current?.emit('admit-guest', { meetId, guestSocketId });
    },
    [meetId]
  );

  const rejectGuest = useCallback(
    (guestSocketId: string) => {
      socketRef.current?.emit('reject-guest', { meetId, guestSocketId });
    },
    [meetId]
  );

  const kickParticipant = useCallback(
    (targetSocketId: string) => {
      socketRef.current?.emit('kick-participant', { meetId, targetSocketId });
    },
    [meetId]
  );

  const sendChatMessage = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    socketRef.current?.emit('chat-message', { text: trimmed });
  }, []);

  const sendPointerMove = useCallback((x: number, y: number, active: boolean) => {
    socketRef.current?.emit('pointer-move', { x, y, active });
  }, []);

  const addAnnotation = useCallback(
    (tool: 'pen' | 'rect', color: string, points: NormalizedPoint[]) => {
      socketRef.current?.emit('annotation-add', { tool, color, points });
    },
    []
  );

  const clearAnnotations = useCallback(() => {
    socketRef.current?.emit('annotation-clear');
  }, []);

  const updateCollabDoc = useCallback((content?: string, language?: CollabLanguage) => {
    setCollabDoc((prev) => ({
      ...prev,
      content: content ?? prev.content,
      language: language ?? prev.language,
    }));
    socketRef.current?.emit('collab-doc-update', { content, language });
  }, []);

  const toggleCollabDocLock = useCallback((locked: boolean) => {
    socketRef.current?.emit('collab-doc-lock', { locked });
  }, []);

  const leaveCall = useCallback(() => {
    cleanupCall('left', 'You left the meeting.');
  }, [cleanupCall]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  return {
    status,
    statusMessage,
    mediaWarning,
    localStream,
    screenStream,
    audioEnabled,
    videoEnabled,
    isScreenSharing: Boolean(screenStream),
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
    stopScreenShare,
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
  };
}
