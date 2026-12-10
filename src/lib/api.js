const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function parse(response) {
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text.slice(0, 200) };
    }
  }
  return data;
}

function failure(response, data) {
  const error = new Error(data?.message || `Request failed (${response.status})`);
  error.status = response.status;
  error.code = data?.error;
  error.payload = data;
  return error;
}

export async function getJSON(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const data = await parse(response);
  if (!response.ok) throw failure(response, data);
  return data;
}

export async function sendJSON(url, method, body) {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await parse(response);
  if (!response.ok) throw failure(response, data);
  return data;
}

export async function sendForm(url, method, formData) {
  const response = await fetch(url, { method, credentials: 'same-origin', body: formData });
  const data = await parse(response);
  if (!response.ok) throw failure(response, data);
  return data;
}

/* Public portal (never returns private movie URLs). */
export const publicApi = {
  home: () => getJSON('/api/public/home'),
  meta: () => getJSON('/api/public/meta'),
  movies: (params = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value) !== '') search.set(key, value);
    });
    const qs = search.toString();
    return getJSON(`/api/public/movies${qs ? `?${qs}` : ''}`);
  },
  movie: (id) => getJSON(`/api/public/movies/${encodeURIComponent(id)}`)
};

export const adminApi = {
  setupStatus: () => getJSON('/api/admin/setup/status'),
  revealCredential: (token) => sendJSON('/api/admin/setup/reveal', 'POST', { token }),
  claimCredential: (token, username, password) =>
    sendJSON('/api/admin/setup/claim', 'POST', { token, username, password }),
  login: (password, totp) => sendJSON('/api/admin/login', 'POST', { password, totp }),
  logout: () => sendJSON('/api/admin/logout', 'POST'),
  session: () => getJSON('/api/admin/session'),
  stats: () => getJSON('/api/admin/stats'),
  movies: (params = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value) !== '') search.set(key, value);
    });
    const qs = search.toString();
    return getJSON(`/api/admin/movies${qs ? `?${qs}` : ''}`);
  },
  movie: (id) => getJSON(`/api/admin/movies/${encodeURIComponent(id)}`),
  movieUrl: (id) => getJSON(`/api/admin/movies/${encodeURIComponent(id)}/url`),
  createMovie: (formData) => sendForm('/api/admin/movies', 'POST', formData),
  updateMovie: (id, formData) => sendForm(`/api/admin/movies/${encodeURIComponent(id)}`, 'PATCH', formData),
  setStatus: (id, status) => sendJSON(`/api/admin/movies/${encodeURIComponent(id)}/status`, 'POST', { status }),
  trashMovie: (id) => sendJSON(`/api/admin/movies/${encodeURIComponent(id)}/trash`, 'POST'),
  restoreMovie: (id) => sendJSON(`/api/admin/movies/${encodeURIComponent(id)}/restore`, 'POST'),
  deleteMovie: (id) => sendJSON(`/api/admin/movies/${encodeURIComponent(id)}`, 'DELETE'),
  setup2fa: () => sendJSON('/api/admin/2fa/setup', 'POST'),
  enable2fa: (code) => sendJSON('/api/admin/2fa/enable', 'POST', { code }),
  disable2fa: (password, code) => sendJSON('/api/admin/2fa/disable', 'POST', { password, code }),
  settings: () => getJSON('/api/admin/settings'),
  audit: (limit = 20) => getJSON(`/api/admin/audit?limit=${limit}`),
  rotatePassword: (password) => sendJSON('/api/admin/password/rotate', 'POST', { password })
};

export async function copyText(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const timeAgo = (value) => {
  if (!value) return '';
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(1, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
};
