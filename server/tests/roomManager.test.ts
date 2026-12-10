import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/roomManager.js';

const defaultMedia = {
  audioEnabled: true,
  videoEnabled: true,
  isScreenSharing: false,
  screenStreamId: null,
};

describe('RoomManager', () => {
  it('isolates multiple meetings and enforces host approval for guests', () => {
    const manager = new RoomManager();
    const roomA = manager.createRoom();
    const roomB = manager.createRoom();

    assert.notEqual(roomA.meetId, roomB.meetId);

    // Host joins Room A directly
    const hostJoin = manager.requestJoin({
      meetId: roomA.meetId,
      socketId: 'host-a',
      name: 'Host A',
      hostToken: roomA.hostToken,
      mediaState: defaultMedia,
    });
    assert.equal(hostJoin.status, 'admitted');

    // Guest knocks on Room A
    const guestKnock = manager.requestJoin({
      meetId: roomA.meetId,
      socketId: 'guest-1',
      name: 'Rahul',
      mediaState: defaultMedia,
    });
    assert.equal(guestKnock.status, 'waiting');

    // Waiting guest cannot relay WebRTC signals before admission
    assert.equal(manager.canRelaySignal('guest-1', 'host-a'), undefined);

    // Host B from Room B cannot admit Room A's guest
    manager.requestJoin({
      meetId: roomB.meetId,
      socketId: 'host-b',
      name: 'Host B',
      hostToken: roomB.hostToken,
      mediaState: defaultMedia,
    });
    const wrongHostAdmit = manager.admitGuest(roomA.meetId, 'host-b', 'guest-1');
    assert.deepEqual(wrongHostAdmit, { ok: false, reason: 'unauthorized' });

    // Host A admits guest-1
    const admitted = manager.admitGuest(roomA.meetId, 'host-a', 'guest-1');
    assert.equal(admitted.ok, true);
    assert.equal(manager.canRelaySignal('guest-1', 'host-a'), roomA.meetId);
    assert.equal(manager.canRelaySignal('guest-1', 'host-b'), undefined);
  });

  it('handles guest rejection and chat isolation', () => {
    const manager = new RoomManager();
    const room = manager.createRoom();

    manager.requestJoin({
      meetId: room.meetId,
      socketId: 'host-1',
      name: 'Host',
      hostToken: room.hostToken,
      mediaState: defaultMedia,
    });

    manager.requestJoin({
      meetId: room.meetId,
      socketId: 'guest-x',
      name: 'Stranger',
      mediaState: defaultMedia,
    });

    // Waiting guest cannot send chat
    assert.equal(manager.addChatMessage('guest-x', 'hello'), undefined);

    const rejected = manager.rejectGuest(room.meetId, 'host-1', 'guest-x');
    assert.equal(rejected.ok, true);
    if (rejected.ok) {
      assert.equal(rejected.waitingGuests.length, 0);
    }

    const msg = manager.addChatMessage('host-1', 'Welcome!');
    assert.ok(msg);
    assert.equal(msg.text, 'Welcome!');
  });

  it('syncs screen annotations and enforces host lock on collaborative editor', () => {
    const manager = new RoomManager();
    const room = manager.createRoom();

    manager.requestJoin({
      meetId: room.meetId,
      socketId: 'host-1',
      name: 'Host',
      hostToken: room.hostToken,
      mediaState: defaultMedia,
    });
    manager.requestJoin({
      meetId: room.meetId,
      socketId: 'guest-1',
      name: 'Guest',
      mediaState: defaultMedia,
    });
    manager.admitGuest(room.meetId, 'host-1', 'guest-1');

    // Guest can annotate screen with normalized coords (clamped 0..1)
    const strokeRes = manager.addAnnotation('guest-1', {
      tool: 'pen',
      color: '#22c55e',
      points: [
        { x: -0.5, y: 0.25 },
        { x: 1.4, y: 0.75 },
      ],
    });
    assert.ok(strokeRes);
    assert.deepEqual(strokeRes.stroke.points, [
      { x: 0, y: 0.25 },
      { x: 1, y: 0.75 },
    ]);

    // Guest can edit collab doc initially
    const guestEdit = manager.updateCollabDoc('guest-1', {
      content: 'console.log("hello");',
      language: 'typescript',
    });
    assert.equal(guestEdit.ok, true);

    // Host locks collab doc -> guest cannot edit, host can
    const locked = manager.setCollabDocLock('host-1', true);
    assert.equal(locked.ok, true);

    const blockedEdit = manager.updateCollabDoc('guest-1', { content: 'hack' });
    assert.deepEqual(blockedEdit, { ok: false, reason: 'locked' });

    const hostEdit = manager.updateCollabDoc('host-1', { content: 'final code' });
    assert.equal(hostEdit.ok, true);
  });
});
