import type { RoomSummary } from '../types';

export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL || 'https://google-meet-smn9.onrender.com';

async function parseJsonResponse<T>(res: Response, fallbackError: string): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(
        res.ok
          ? 'Unexpected non-JSON response from server.'
          : `${fallbackError} (HTTP ${res.status})`
      );
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function createMeeting(preferredMeetId?: string): Promise<{
  meetId: string;
  hostToken: string;
}> {
  const res = await fetch(`${SERVER_URL}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preferredMeetId ? { meetId: preferredMeetId } : {}),
  });

  return parseJsonResponse<{ meetId: string; hostToken: string }>(
    res,
    'Failed to create meeting'
  );
}

export async function fetchRoomSummary(meetId: string): Promise<RoomSummary> {
  const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(meetId)}`);
  return parseJsonResponse<RoomSummary>(res, 'Unable to fetch meeting info');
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
