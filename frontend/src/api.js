export const API_URL = '';
export const WS_URL = '';

const TOKEN_STORAGE_KEY = 'innings_iq_creator_tokens';
const SITE_PW_KEY = 'innings_iq_site_password';
const ADMIN_PW_KEY = 'innings_iq_admin_password';

function readStorage(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy-mode errors
  }
}

function removeStorage(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function readTokenMap() {
  try {
    const raw = readStorage(localStorage, TOKEN_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveCreatorToken(matchId, token) {
  if (!matchId || !token) return;
  const map = readTokenMap();
  map[String(matchId)] = String(token);
  writeStorage(localStorage, TOKEN_STORAGE_KEY, JSON.stringify(map));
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
  writeStorage(localStorage, TOKEN_STORAGE_KEY, JSON.stringify(map));
}

export function hasCreatorToken(matchId) {
  return Boolean(getCreatorToken(matchId));
}

export function saveSitePassword(pw) {
  if (pw) writeStorage(sessionStorage, SITE_PW_KEY, String(pw));
}

export function getSitePassword() {
  return readStorage(sessionStorage, SITE_PW_KEY) || null;
}

export function isSiteUnlocked() {
  return Boolean(getSitePassword());
}

export function saveAdminPassword(pw) {
  if (pw) writeStorage(sessionStorage, ADMIN_PW_KEY, String(pw));
}

export function getAdminPassword() {
  return readStorage(sessionStorage, ADMIN_PW_KEY) || null;
}

export function clearAdminPassword() {
  removeStorage(sessionStorage, ADMIN_PW_KEY);
}

export function isAdminLoggedIn() {
  return Boolean(getAdminPassword());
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

  const sitePassword = getSitePassword();
  if (sitePassword) {
    finalHeaders['X-Site-Password'] = sitePassword;
  }

  const adminPassword = getAdminPassword();
  if (adminPassword) {
    finalHeaders['X-Admin-Password'] = adminPassword;
  }

  const res = await fetch(`${API_URL}${path}`, {
    headers: finalHeaders,
    ...rest
  });

  const rawText = await res.text();
  let data = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { error: rawText };
    }
  }

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}