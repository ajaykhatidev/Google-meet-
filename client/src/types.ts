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

export interface RoomSummary {
  meetId: string;
  exists: boolean;
  participantCount: number;
  hasHostActive: boolean;
}

export type CallStatus =
  | 'lobby'
  | 'connecting'
  | 'waiting'
  | 'in-call'
  | 'rejected'
  | 'kicked'
  | 'error'
  | 'left';

export interface RemoteStreams {
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
}
