export const API_URL = '';
export const WS_URL = '';

const TOKEN_STORAGE_KEY = 'innings_iq_creator_tokens';

function readTokenMap() {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveCreatorToken(matchId, token) {
  if (!matchId || !token) return;
  const map = readTokenMap();
  map[String(matchId)] = String(token);
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(map));
}

export function getCreatorToken(matchId) {
  if (!matchId) return null;
  const map = readTokenMap();
  return map[String(matchId)] || null;
}

export function removeCreatorToken(matchId) {
  if (!matchId) return;
  const map = readTokenMap();
  delete map[String(matchId)];
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(map));
}

export function hasCreatorToken(matchId) {
  return Boolean(getCreatorToken(matchId));
}

export async function apiRequest(path, options = {}) {
  const { creatorToken, headers = {}, ...rest } = options;
  const finalHeaders = {
    'Content-Type': 'application/json',
    ...headers
  };
  if (creatorToken) {
    finalHeaders['X-Creator-Token'] = creatorToken;
  }

  const res = await fetch(`${API_URL}${path}`, {
    headers: finalHeaders,
    ...rest
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}