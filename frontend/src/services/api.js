const API_BASE = import.meta.env.VITE_API_BASE || '';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    const text = await res.text();
    data = text ? { detail: text } : null;
  }

  if (!res.ok) {
    const msg =
      (data && (data.detail || data.message)) ||
      `Request failed with status ${res.status}`;
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  // System & Settings
  health: () => request('/api/health'),
  getSystemStatus: () => request('/api/system/status'),
  updateSettings: (payload) =>
    request('/api/system/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  testLlm: () => request('/api/system/test-llm', { method: 'POST' }),
  loadSamples: () => request('/api/system/load-samples', { method: 'POST' }),
  clearSamples: () => request('/api/system/samples', { method: 'DELETE' }),
  clearVault: () => request('/api/system/clear-vault', { method: 'POST' }),
  generateDigest: () => request('/api/automation/digest', { method: 'POST' }),

  // Documents
  listDocuments: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/documents${suffix}`);
  },
  getDocument: (id, trackAccess = true) =>
    request(`/api/documents/${id}?track_access=${trackAccess}`),
  uploadDocument: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/api/documents/upload', { method: 'POST', body: form });
  },
  ingestUrl: (url, title) =>
    request('/api/documents/url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, title: title || null }),
    }),
  createNote: (payload) =>
    request('/api/documents/note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteDocument: (id) => request(`/api/documents/${id}`, { method: 'DELETE' }),
  refreshSummary: (id) => request(`/api/documents/${id}/summary?refresh=true`),
  reprocessDocument: (id) => request(`/api/documents/${id}/reprocess`, { method: 'POST' }),
  updateDocumentTags: (id, tags) =>
    request(`/api/documents/${id}/tags`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags }),
    }),
  updateDocumentCategory: (id, category) =>
    request(`/api/documents/${id}/category`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category }),
    }),
  getSimilarDocuments: (id, topK = 5) =>
    request(`/api/documents/${id}/similar?top_k=${topK}`),

  // Semantic Search
  semanticSearch: (payload) =>
    request('/api/search/semantic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getSearchFilters: () => request('/api/search/filters'),

  // AI Assistant
  chat: (payload) =>
    request('/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  listSessions: () => request('/api/assistant/sessions'),
  getSession: (id) => request(`/api/assistant/sessions/${id}`),
  renameSession: (id, title) =>
    request(`/api/assistant/sessions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),
  deleteSession: (id) => request(`/api/assistant/sessions/${id}`, { method: 'DELETE' }),

  // Collections
  listCollections: () => request('/api/collections'),
  createCollection: (payload) =>
    request('/api/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateCollection: (id, payload) =>
    request(`/api/collections/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteCollection: (id) => request(`/api/collections/${id}`, { method: 'DELETE' }),
  addDocToCollection: (collectionId, docId) =>
    request(`/api/collections/${collectionId}/documents/${docId}`, { method: 'POST' }),
  removeDocFromCollection: (collectionId, docId) =>
    request(`/api/collections/${collectionId}/documents/${docId}`, { method: 'DELETE' }),

  // Analytics & ML
  getDashboard: () => request('/api/analytics/dashboard'),
  getCategories: () => request('/api/analytics/categories'),
  getClusters: (k) =>
    request(k ? `/api/analytics/clusters?k=${k}` : '/api/analytics/clusters'),
  getKnowledgeMap: (threshold = 0.35) =>
    request(`/api/analytics/knowledge-map?threshold=${threshold}`),
};

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString();
}
