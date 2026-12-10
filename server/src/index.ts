import 'dotenv/config';
import http from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { RoomManager, normalizeMeetId } from './roomManager.js';
import type { CollabLanguage, MediaState, NormalizedPoint } from './types.js';

const PORT = Number(process.env.PORT ?? 4000);
const RAW_CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.trim() ?? '';
const configuredOrigins = RAW_CLIENT_ORIGIN
  ? RAW_CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : [];

const corsOrigin = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  // Allow non-browser requests (curl, health checks) and wildcard '*'
  if (!origin || RAW_CLIENT_ORIGIN === '*') {
    callback(null, true);
    return;
  }

  // If explicit CLIENT_ORIGIN is configured, check exact match (also allow localhost in dev)
  if (configuredOrigins.length > 0) {
    if (configuredOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
    return;
  }

  // Default when CLIENT_ORIGIN is unset: allow localhost and Vercel/Render deployments
  if (
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin)
  ) {
    callback(null, true);
    return;
  }

  callback(new Error(`Origin ${origin} not allowed by CORS`));
};

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  if (process.env.TURN_URL) {
    servers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }

  return servers;
}

const app = express();
app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);
app.use(express.json());

const roomManager = new RoomManager();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

app.get('/api/ice-config', (_req, res) => {
  res.json({ iceServers: getIceServers() });
});

app.post('/api/rooms', (req, res) => {
  try {
    const preferredMeetId =
      typeof req.body?.meetId === 'string' && req.body.meetId.trim()
        ? req.body.meetId
        : undefined;
    const created = roomManager.createRoom(preferredMeetId);
    res.status(201).json(created);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create meeting.';
    res.status(400).json({ error: message });
  }
});

app.get('/api/rooms/:meetId', (req, res) => {
  const summary = roomManager.getRoomSummary(req.params.meetId);
  res.json(summary);
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

function roomChannel(meetId: string): string {
  return `room:${meetId}`;
}

function hostChannel(meetId: string): string {
  return `host:${meetId}`;
}

io.on('connection', (socket) => {
  socket.on(
    'join-room',
    (payload: {
      meetId: string;
      name: string;
      hostToken?: string;
      mediaState?: MediaState;
    }) => {
      if (!payload?.meetId || typeof payload.meetId !== 'string') {
        socket.emit('join-error', { reason: 'Invalid meeting ID.' });
        return;
      }

      const meetId = normalizeMeetId(payload.meetId);
      const mediaState: MediaState = {
        audioEnabled: Boolean(payload.mediaState?.audioEnabled),
        videoEnabled: Boolean(payload.mediaState?.videoEnabled),
        isScreenSharing: Boolean(payload.mediaState?.isScreenSharing),
        screenStreamId: payload.mediaState?.screenStreamId ?? null,
      };

      const result = roomManager.requestJoin({
        meetId,
        socketId: socket.id,
        name: payload.name ?? 'Guest',
        hostToken: payload.hostToken,
        mediaState,
      });

      if (result.status === 'not_found') {
        socket.emit('join-error', {
          reason: 'Meeting not found. Please check the link or create a new meeting.',
        });
        return;
      }

      if (result.status === 'room_full') {
        socket.emit('join-error', {
          reason: 'This meeting room is currently full.',
        });
        return;
      }

      if (result.status === 'admitted') {
        socket.join(roomChannel(meetId));
        if (result.participant.role === 'host') {
          socket.join(hostChannel(meetId));
        }

        socket.emit('room-joined', {
          meetId,
          self: result.participant,
          participants: result.participants,
          waitingGuests: result.waitingGuests,
          chatHistory: result.chatHistory,
          annotations: result.annotations,
          collabDoc: result.collabDoc,
        });

        socket.to(roomChannel(meetId)).emit('participant-joined', {
          participant: result.participant,
        });
        return;
      }

      // Guest is waiting for host approval
      socket.emit('waiting-for-approval', { meetId, guest: result.guest });
      io.to(hostChannel(meetId)).emit('guest-knocking', {
        guest: result.guest,
        waitingGuests: Array.from(roomManager.getRoom(meetId)?.waitingGuests.values() ?? []),
      });
    }
  );

  socket.on('admit-guest', (payload: { meetId: string; guestSocketId: string }) => {
    if (!payload?.meetId || !payload?.guestSocketId) return;
    const meetId = normalizeMeetId(payload.meetId);
    const result = roomManager.admitGuest(meetId, socket.id, payload.guestSocketId);

    if (!result.ok) {
      socket.emit('action-error', { reason: `Unable to admit guest (${result.reason}).` });
      return;
    }

    const guestSocket = io.sockets.sockets.get(payload.guestSocketId);
    if (!guestSocket) {
      // Guest disconnected right before admit
      roomManager.removeSocket(payload.guestSocketId);
      io.to(hostChannel(meetId)).emit('waiting-list-updated', {
        waitingGuests: result.waitingGuests,
      });
      return;
    }

    guestSocket.join(roomChannel(meetId));
    guestSocket.emit('room-joined', {
      meetId,
      self: result.admitted,
      participants: result.participants,
      waitingGuests: [],
      chatHistory: result.chatHistory,
      annotations: result.annotations,
      collabDoc: result.collabDoc,
    });

    guestSocket.to(roomChannel(meetId)).emit('participant-joined', {
      participant: result.admitted,
    });

    io.to(hostChannel(meetId)).emit('waiting-list-updated', {
      waitingGuests: result.waitingGuests,
    });
  });

  socket.on('reject-guest', (payload: { meetId: string; guestSocketId: string }) => {
    if (!payload?.meetId || !payload?.guestSocketId) return;
    const meetId = normalizeMeetId(payload.meetId);
    const result = roomManager.rejectGuest(meetId, socket.id, payload.guestSocketId);

    if (!result.ok) {
      socket.emit('action-error', { reason: `Unable to reject guest (${result.reason}).` });
      return;
    }

    io.to(payload.guestSocketId).emit('join-rejected', {
      reason: 'The host declined your request to join this meeting.',
    });

    io.to(hostChannel(meetId)).emit('waiting-list-updated', {
      waitingGuests: result.waitingGuests,
    });
  });

  socket.on('kick-participant', (payload: { meetId: string; targetSocketId: string }) => {
    if (!payload?.meetId || !payload?.targetSocketId) return;
    const meetId = normalizeMeetId(payload.meetId);
    const result = roomManager.kickParticipant(meetId, socket.id, payload.targetSocketId);

    if (!result.ok) {
      socket.emit('action-error', { reason: `Unable to remove participant (${result.reason}).` });
      return;
    }

    const targetSocket = io.sockets.sockets.get(payload.targetSocketId);
    if (targetSocket) {
      targetSocket.leave(roomChannel(meetId));
      targetSocket.emit('kicked', {
        reason: 'You were removed from the meeting by the host.',
      });
    }

    io.to(roomChannel(meetId)).emit('participant-left', {
      socketId: payload.targetSocketId,
    });
  });

  socket.on(
    'signal',
    (payload: {
      to: string;
      description?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    }) => {
      if (!payload?.to) return;
      const meetId = roomManager.canRelaySignal(socket.id, payload.to);
      if (!meetId) return;

      io.to(payload.to).emit('signal', {
        from: socket.id,
        description: payload.description,
        candidate: payload.candidate,
      });
    }
  );

  socket.on('media-state-update', (payload: MediaState) => {
    if (!payload) return;
    const updated = roomManager.updateMediaState(socket.id, {
      audioEnabled: Boolean(payload.audioEnabled),
      videoEnabled: Boolean(payload.videoEnabled),
      isScreenSharing: Boolean(payload.isScreenSharing),
      screenStreamId: payload.screenStreamId ?? null,
    });
    if (!updated) return;

    socket.to(roomChannel(updated.meetId)).emit('participant-media-updated', {
      socketId: socket.id,
      mediaState: updated.participant.mediaState,
    });
  });

  socket.on('chat-message', (payload: { text: string }) => {
    if (!payload?.text || typeof payload.text !== 'string') return;
    const message = roomManager.addChatMessage(socket.id, payload.text);
    if (!message) return;

    io.to(roomChannel(message.meetId)).emit('chat-message', message);
  });

  socket.on(
    'pointer-move',
    (payload: { x: number; y: number; active: boolean }) => {
      const ctx = roomManager.getPointerContext(socket.id);
      if (!ctx) return;

      socket.to(roomChannel(ctx.meetId)).emit('remote-pointer', {
        socketId: socket.id,
        name: ctx.senderName,
        x: Math.max(0, Math.min(1, Number(payload?.x) || 0)),
        y: Math.max(0, Math.min(1, Number(payload?.y) || 0)),
        active: Boolean(payload?.active),
      });
    }
  );

  socket.on(
    'annotation-add',
    (payload: { tool: 'pen' | 'rect'; color: string; points: NormalizedPoint[] }) => {
      if (!payload) return;
      const added = roomManager.addAnnotation(socket.id, payload);
      if (!added) return;

      io.to(roomChannel(added.meetId)).emit('annotation-added', added.stroke);
    }
  );

  socket.on('annotation-clear', () => {
    const meetId = roomManager.clearAnnotations(socket.id);
    if (!meetId) return;

    io.to(roomChannel(meetId)).emit('annotations-cleared');
  });

  socket.on(
    'collab-doc-update',
    (payload: { content?: string; language?: CollabLanguage }) => {
      if (!payload) return;
      const result = roomManager.updateCollabDoc(socket.id, payload);
      if (!result.ok) {
        if (result.reason === 'locked') {
          socket.emit('action-error', { reason: 'Editor is locked by host.' });
        }
        return;
      }

      socket.to(roomChannel(result.meetId)).emit('collab-doc-sync', result.collabDoc);
    }
  );

  socket.on('collab-doc-lock', (payload: { locked: boolean }) => {
    const result = roomManager.setCollabDocLock(socket.id, Boolean(payload?.locked));
    if (!result.ok) return;

    io.to(roomChannel(result.meetId)).emit('collab-doc-sync', result.collabDoc);
  });

  const handleLeaveOrDisconnect = () => {
    const removed = roomManager.removeSocket(socket.id);
    if (!removed) return;

    socket.leave(roomChannel(removed.meetId));
    socket.leave(hostChannel(removed.meetId));

    if (removed.status === 'active') {
      socket.to(roomChannel(removed.meetId)).emit('participant-left', {
        socketId: socket.id,
      });
    } else {
      io.to(hostChannel(removed.meetId)).emit('waiting-list-updated', {
        waitingGuests: removed.waitingGuests,
      });
    }
  };

  socket.on('leave-room', handleLeaveOrDisconnect);
  socket.on('disconnect', handleLeaveOrDisconnect);
});

server.listen(PORT, () => {
  console.log(`Meet signaling server listening on http://localhost:${PORT}`);
});
