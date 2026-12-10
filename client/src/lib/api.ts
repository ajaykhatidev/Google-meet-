import type { RoomSummary } from '../types';

export const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? '';

export async function createMeeting(preferredMeetId?: string): Promise<{
  meetId: string;
  hostToken: string;
}> {
  const res = await fetch(`${SERVER_URL}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preferredMeetId ? { meetId: preferredMeetId } : {}),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error ?? 'Failed to create meeting.');
  }
  return data;
}

export async function fetchRoomSummary(meetId: string): Promise<RoomSummary> {
  const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(meetId)}`);
  if (!res.ok) {
    throw new Error('Unable to fetch meeting info.');
  }
  return res.json();
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch(`${SERVER_URL}/api/ice-config`);
    if (!res.ok) throw new Error('ICE fetch failed');
    const data = await res.json();
    if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
      return data.iceServers;
    }
  } catch {
    // Fallback to public Google STUN
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}

export function extractMeetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    const match = url.pathname.match(/\/meet\/([a-zA-Z0-9-]+)/);
    if (match?.[1]) return match[1].toLowerCase();
  } catch {
    // Not a full URL; check path or plain ID
  }

  const pathMatch = trimmed.match(/\/meet\/([a-zA-Z0-9-]+)/);
  if (pathMatch?.[1]) return pathMatch[1].toLowerCase();

  return trimmed.toLowerCase().replace(/[^a-z0-9-]/g, '');
}

export function buildMeetUrl(meetId: string): string {
  return `${window.location.origin}/meet/${meetId}`;
}
