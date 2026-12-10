import crypto from 'node:crypto';
import type {
  AnnotationStroke,
  ChatMessage,
  CollabDocState,
  CollabLanguage,
  MediaState,
  NormalizedPoint,
  Participant,
  PublicRoomSummary,
  Room,
  WaitingGuest,
} from './types.js';

const MEET_ID_REGEX = /^[a-z0-9]{3,12}(-[a-z0-9]{2,12}){0,3}$/;
const MAX_CHAT_HISTORY = 200;
const MAX_ANNOTATIONS = 300;
const MAX_COLLAB_CONTENT_LENGTH = 50000;
const MAX_PARTICIPANTS_PER_ROOM = 10;

function createDefaultCollabDoc(): CollabDocState {
  return {
    content: '# Shared Meeting Notes\n\nType or paste code/notes here — everyone in this room sees updates live.\n',
    language: 'markdown',
    updatedBy: null,
    updatedAt: Date.now(),
    lockedByHost: false,
  };
}

export function normalizeMeetId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidMeetId(meetId: string): boolean {
  return MEET_ID_REGEX.test(meetId);
}

function randomSegment(length: number): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateMeetId(): string {
  return `${randomSegment(3)}-${randomSegment(4)}-${randomSegment(3)}`;
}

export function generateHostToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private socketToRoom = new Map<string, { meetId: string; status: 'active' | 'waiting' }>();

  createRoom(preferredMeetId?: string): { meetId: string; hostToken: string } {
    let meetId = preferredMeetId ? normalizeMeetId(preferredMeetId) : generateMeetId();
    if (preferredMeetId && !isValidMeetId(meetId)) {
      throw new Error('Invalid meet ID format.');
    }

    while (this.rooms.has(meetId)) {
      if (preferredMeetId) {
        throw new Error('Meeting ID already exists.');
      }
      meetId = generateMeetId();
    }

    const hostToken = generateHostToken();
    this.rooms.set(meetId, {
      meetId,
      hostToken,
      createdAt: Date.now(),
      participants: new Map(),
      waitingGuests: new Map(),
      chatHistory: [],
      annotations: [],
      collabDoc: createDefaultCollabDoc(),
    });

    return { meetId, hostToken };
  }

  getRoom(meetId: string): Room | undefined {
    return this.rooms.get(normalizeMeetId(meetId));
  }

  getRoomSummary(rawMeetId: string): PublicRoomSummary {
    const meetId = normalizeMeetId(rawMeetId);
    const room = this.rooms.get(meetId);
    if (!room) {
      return {
        meetId,
        exists: false,
        participantCount: 0,
        hasHostActive: false,
      };
    }

    let hasHostActive = false;
    for (const p of room.participants.values()) {
      if (p.role === 'host') {
        hasHostActive = true;
        break;
      }
    }

    return {
      meetId,
      exists: true,
      participantCount: room.participants.size,
      hasHostActive,
    };
  }

  /**
   * Restores a room if the server restarted in dev and the creator returns with a valid hostToken.
   */
  ensureRoomForHost(rawMeetId: string, hostToken?: string): Room | undefined {
    const meetId = normalizeMeetId(rawMeetId);
    const existing = this.rooms.get(meetId);
    if (existing) {
      return existing;
    }

    if (hostToken && hostToken.length >= 16 && isValidMeetId(meetId)) {
      const restored: Room = {
        meetId,
        hostToken,
        createdAt: Date.now(),
        participants: new Map(),
        waitingGuests: new Map(),
        chatHistory: [],
        annotations: [],
        collabDoc: createDefaultCollabDoc(),
      };
      this.rooms.set(meetId, restored);
      return restored;
    }

    return undefined;
  }

  requestJoin(params: {
    meetId: string;
    socketId: string;
    name: string;
    hostToken?: string;
    mediaState: MediaState;
  }):
    | { status: 'not_found' }
    | { status: 'room_full' }
    | {
        status: 'admitted';
        participant: Participant;
        participants: Participant[];
        waitingGuests: WaitingGuest[];
        chatHistory: ChatMessage[];
        annotations: AnnotationStroke[];
        collabDoc: CollabDocState;
      }
    | {
        status: 'waiting';
        guest: WaitingGuest;
      } {
    const meetId = normalizeMeetId(params.meetId);
    const room = this.ensureRoomForHost(meetId, params.hostToken);
    if (!room) {
      return { status: 'not_found' };
    }

    // Remove stale membership if this socket was already tracked somewhere
    this.removeSocket(params.socketId);

    const cleanName = params.name.trim().slice(0, 40) || 'Guest';
    const isHost = Boolean(params.hostToken && params.hostToken === room.hostToken);

    if (isHost) {
      if (room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
        return { status: 'room_full' };
      }

      const participant: Participant = {
        socketId: params.socketId,
        name: cleanName,
        role: 'host',
        joinedAt: Date.now(),
        mediaState: params.mediaState,
      };
      room.participants.set(params.socketId, participant);
      this.socketToRoom.set(params.socketId, { meetId, status: 'active' });

      return {
        status: 'admitted',
        participant,
        participants: Array.from(room.participants.values()),
        waitingGuests: Array.from(room.waitingGuests.values()),
        chatHistory: [...room.chatHistory],
        annotations: [...room.annotations],
        collabDoc: { ...room.collabDoc },
      };
    }

    const guest: WaitingGuest = {
      socketId: params.socketId,
      name: cleanName,
      requestedAt: Date.now(),
      mediaState: params.mediaState,
    };
    room.waitingGuests.set(params.socketId, guest);
    this.socketToRoom.set(params.socketId, { meetId, status: 'waiting' });

    return { status: 'waiting', guest };
  }

  isHost(meetId: string, socketId: string): boolean {
    const room = this.getRoom(meetId);
    if (!room) return false;
    const participant = room.participants.get(socketId);
    return participant?.role === 'host';
  }

  admitGuest(
    rawMeetId: string,
    hostSocketId: string,
    guestSocketId: string
  ):
    | { ok: false; reason: 'unauthorized' | 'not_found' | 'guest_missing' | 'room_full' }
    | {
        ok: true;
        admitted: Participant;
        participants: Participant[];
        waitingGuests: WaitingGuest[];
        chatHistory: ChatMessage[];
        annotations: AnnotationStroke[];
        collabDoc: CollabDocState;
      } {
    const meetId = normalizeMeetId(rawMeetId);
    const room = this.rooms.get(meetId);
    if (!room) return { ok: false, reason: 'not_found' };
    if (!this.isHost(meetId, hostSocketId)) return { ok: false, reason: 'unauthorized' };

    const guest = room.waitingGuests.get(guestSocketId);
    if (!guest) return { ok: false, reason: 'guest_missing' };

    if (room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
      return { ok: false, reason: 'room_full' };
    }

    room.waitingGuests.delete(guestSocketId);
    const participant: Participant = {
      socketId: guest.socketId,
      name: guest.name,
      role: 'guest',
      joinedAt: Date.now(),
      mediaState: guest.mediaState,
    };
    room.participants.set(guest.socketId, participant);
    this.socketToRoom.set(guest.socketId, { meetId, status: 'active' });

    return {
      ok: true,
      admitted: participant,
      participants: Array.from(room.participants.values()),
      waitingGuests: Array.from(room.waitingGuests.values()),
      chatHistory: [...room.chatHistory],
      annotations: [...room.annotations],
      collabDoc: { ...room.collabDoc },
    };
  }

  rejectGuest(
    rawMeetId: string,
    hostSocketId: string,
    guestSocketId: string
  ):
    | { ok: false; reason: 'unauthorized' | 'not_found' | 'guest_missing' }
    | { ok: true; waitingGuests: WaitingGuest[] } {
    const meetId = normalizeMeetId(rawMeetId);
    const room = this.rooms.get(meetId);
    if (!room) return { ok: false, reason: 'not_found' };
    if (!this.isHost(meetId, hostSocketId)) return { ok: false, reason: 'unauthorized' };

    const existed = room.waitingGuests.delete(guestSocketId);
    if (!existed) return { ok: false, reason: 'guest_missing' };

    this.socketToRoom.delete(guestSocketId);
    return {
      ok: true,
      waitingGuests: Array.from(room.waitingGuests.values()),
    };
  }

  kickParticipant(
    rawMeetId: string,
    hostSocketId: string,
    targetSocketId: string
  ):
    | { ok: false; reason: 'unauthorized' | 'not_found' | 'target_missing' | 'cannot_kick_self' }
    | { ok: true; removed: Participant } {
    const meetId = normalizeMeetId(rawMeetId);
    const room = this.rooms.get(meetId);
    if (!room) return { ok: false, reason: 'not_found' };
    if (!this.isHost(meetId, hostSocketId)) return { ok: false, reason: 'unauthorized' };
    if (hostSocketId === targetSocketId) return { ok: false, reason: 'cannot_kick_self' };

    const target = room.participants.get(targetSocketId);
    if (!target) return { ok: false, reason: 'target_missing' };

    room.participants.delete(targetSocketId);
    this.socketToRoom.delete(targetSocketId);
    return { ok: true, removed: target };
  }

  private getActiveMember(
    socketId: string
  ): { meetId: string; room: Room; participant: Participant } | undefined {
    const membership = this.socketToRoom.get(socketId);
    if (!membership || membership.status !== 'active') return undefined;

    const room = this.rooms.get(membership.meetId);
    if (!room) return undefined;

    const participant = room.participants.get(socketId);
    if (!participant) return undefined;

    return { meetId: membership.meetId, room, participant };
  }

  getPointerContext(
    socketId: string
  ): { meetId: string; senderName: string } | undefined {
    const active = this.getActiveMember(socketId);
    if (!active) return undefined;
    return { meetId: active.meetId, senderName: active.participant.name };
  }

  addAnnotation(
    socketId: string,
    input: { tool: 'pen' | 'rect'; color: string; points: NormalizedPoint[] }
  ): { meetId: string; stroke: AnnotationStroke } | undefined {
    const active = this.getActiveMember(socketId);
    if (!active) return undefined;

    if (!Array.isArray(input.points) || input.points.length === 0) return undefined;
    const clampedPoints = input.points.slice(0, 500).map((pt) => ({
      x: Math.max(0, Math.min(1, Number(pt.x) || 0)),
      y: Math.max(0, Math.min(1, Number(pt.y) || 0)),
    }));

    const stroke: AnnotationStroke = {
      id: crypto.randomUUID(),
      senderSocketId: socketId,
      senderName: active.participant.name,
      tool: input.tool === 'rect' ? 'rect' : 'pen',
      color: typeof input.color === 'string' && input.color.length <= 24 ? input.color : '#ef4444',
      points: clampedPoints,
      createdAt: Date.now(),
    };

    active.room.annotations.push(stroke);
    if (active.room.annotations.length > MAX_ANNOTATIONS) {
      active.room.annotations.shift();
    }

    return { meetId: active.meetId, stroke };
  }

  clearAnnotations(socketId: string): string | undefined {
    const active = this.getActiveMember(socketId);
    if (!active) return undefined;
    active.room.annotations = [];
    return active.meetId;
  }

  updateCollabDoc(
    socketId: string,
    input: { content?: string; language?: CollabLanguage }
  ): { ok: false; reason: 'not_found' | 'locked' } | { ok: true; meetId: string; collabDoc: CollabDocState } {
    const active = this.getActiveMember(socketId);
    if (!active) return { ok: false, reason: 'not_found' };

    const { room, participant } = active;
    if (room.collabDoc.lockedByHost && participant.role !== 'host') {
      return { ok: false, reason: 'locked' };
    }

    if (typeof input.content === 'string') {
      room.collabDoc.content = input.content.slice(0, MAX_COLLAB_CONTENT_LENGTH);
    }
    if (
      input.language === 'markdown' ||
      input.language === 'typescript' ||
      input.language === 'javascript' ||
      input.language === 'plain'
    ) {
      room.collabDoc.language = input.language;
    }

    room.collabDoc.updatedBy = participant.name;
    room.collabDoc.updatedAt = Date.now();

    return {
      ok: true,
      meetId: active.meetId,
      collabDoc: { ...room.collabDoc },
    };
  }

  setCollabDocLock(
    socketId: string,
    locked: boolean
  ): { ok: false; reason: 'unauthorized' | 'not_found' } | { ok: true; meetId: string; collabDoc: CollabDocState } {
    const active = this.getActiveMember(socketId);
    if (!active) return { ok: false, reason: 'not_found' };
    if (active.participant.role !== 'host') {
      return { ok: false, reason: 'unauthorized' };
    }

    active.room.collabDoc.lockedByHost = Boolean(locked);
    active.room.collabDoc.updatedBy = active.participant.name;
    active.room.collabDoc.updatedAt = Date.now();

    return {
      ok: true,
      meetId: active.meetId,
      collabDoc: { ...active.room.collabDoc },
    };
  }

  updateMediaState(
    socketId: string,
    mediaState: MediaState
  ): { meetId: string; participant: Participant } | undefined {
    const active = this.getActiveMember(socketId);
    if (!active) return undefined;

    active.participant.mediaState = mediaState;
    return { meetId: active.meetId, participant: active.participant };
  }

  addChatMessage(socketId: string, rawText: string): ChatMessage | undefined {
    const text = rawText.trim().slice(0, 1000);
    if (!text) return undefined;

    const active = this.getActiveMember(socketId);
    if (!active) return undefined;

    const message: ChatMessage = {
      id: crypto.randomUUID(),
      meetId: active.meetId,
      senderSocketId: socketId,
      senderName: active.participant.name,
      senderRole: active.participant.role,
      text,
      timestamp: Date.now(),
    };

    active.room.chatHistory.push(message);
    if (active.room.chatHistory.length > MAX_CHAT_HISTORY) {
      active.room.chatHistory.shift();
    }

    return message;
  }

  canRelaySignal(fromSocketId: string, toSocketId: string): string | undefined {
    const fromMembership = this.socketToRoom.get(fromSocketId);
    const toMembership = this.socketToRoom.get(toSocketId);
    if (!fromMembership || !toMembership) return undefined;
    if (fromMembership.status !== 'active' || toMembership.status !== 'active') return undefined;
    if (fromMembership.meetId !== toMembership.meetId) return undefined;
    return fromMembership.meetId;
  }

  removeSocket(socketId: string):
    | {
        meetId: string;
        status: 'active' | 'waiting';
        waitingGuests: WaitingGuest[];
      }
    | undefined {
    const membership = this.socketToRoom.get(socketId);
    if (!membership) return undefined;

    this.socketToRoom.delete(socketId);
    const room = this.rooms.get(membership.meetId);
    if (!room) return undefined;

    if (membership.status === 'active') {
      room.participants.delete(socketId);
    } else {
      room.waitingGuests.delete(socketId);
    }

    return {
      meetId: membership.meetId,
      status: membership.status,
      waitingGuests: Array.from(room.waitingGuests.values()),
    };
  }
}
