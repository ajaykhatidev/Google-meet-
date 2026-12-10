export type ParticipantRole = 'host' | 'guest';

export interface MediaState {
  audioEnabled: boolean;
  videoEnabled: boolean;
  isScreenSharing: boolean;
  screenStreamId: string | null;
}

export interface Participant {
  socketId: string;
  name: string;
  role: ParticipantRole;
  joinedAt: number;
  mediaState: MediaState;
}

export interface WaitingGuest {
  socketId: string;
  name: string;
  requestedAt: number;
  mediaState: MediaState;
}

export interface ChatMessage {
  id: string;
  meetId: string;
  senderSocketId: string;
  senderName: string;
  senderRole: ParticipantRole;
  text: string;
  timestamp: number;
}

export interface Room {
  meetId: string;
  hostToken: string;
  createdAt: number;
  participants: Map<string, Participant>;
  waitingGuests: Map<string, WaitingGuest>;
  chatHistory: ChatMessage[];
}

export interface PublicRoomSummary {
  meetId: string;
  exists: boolean;
  participantCount: number;
  hasHostActive: boolean;
}
