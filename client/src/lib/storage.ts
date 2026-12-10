const HOST_TOKEN_PREFIX = 'meetflow_host_token_';
const DISPLAY_NAME_KEY = 'meetflow_display_name';
const RECENT_ROOMS_KEY = 'meetflow_recent_rooms';

export interface RecentRoom {
  meetId: string;
  createdAt: number;
}

export function saveHostToken(meetId: string, token: string): void {
  try {
    localStorage.setItem(`${HOST_TOKEN_PREFIX}${meetId.toLowerCase()}`, token);
    const existing = getRecentRooms().filter((r) => r.meetId !== meetId.toLowerCase());
    const updated: RecentRoom[] = [{ meetId: meetId.toLowerCase(), createdAt: Date.now() }, ...existing].slice(0, 5);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getHostToken(meetId: string): string | undefined {
  try {
    return localStorage.getItem(`${HOST_TOKEN_PREFIX}${meetId.toLowerCase()}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export function getRecentRooms(): RecentRoom[] {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDisplayName(name: string): void {
  try {
    localStorage.setItem(DISPLAY_NAME_KEY, name);
  } catch {
    // Ignore
  }
}

export function getSavedDisplayName(): string {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}
