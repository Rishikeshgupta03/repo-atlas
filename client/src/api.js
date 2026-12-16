async function toJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function analyzeRepo(url) {
  return fetch('/api/repos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  }).then(toJson);
}

export function getRepo(id) {
  return fetch(`/api/repos/${id}`).then(toJson);
}

export function getFiles(id) {
  return fetch(`/api/repos/${id}/files`).then(toJson);
}

export function getFile(id, path) {
  return fetch(`/api/repos/${id}/file?path=${encodeURIComponent(path)}`).then(toJson);
}

export function getGraph(id) {
  return fetch(`/api/repos/${id}/graph`).then(toJson);
}

export function getOverview(id) {
  return fetch(`/api/repos/${id}/overview`).then(toJson);
}

export function explainFile(id, path) {
  return fetch(`/api/repos/${id}/explain?path=${encodeURIComponent(path)}`).then(toJson);
}

export function getRecentRepos() {
  return fetch('/api/repos').then(toJson);
}

export function askRepo(id, question) {
  return fetch(`/api/repos/${id}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  }).then(toJson);
}

export function subscribeToRepo(id, onUpdate) {
  const source = new EventSource(`/api/repos/${id}/events`);
  source.onmessage = (event) => {
    try {
      onUpdate(JSON.parse(event.data));
    } catch {
      // ignore malformed frames
    }
  };
  return () => source.close();
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** power;
  return `${value >= 10 || power === 0 ? Math.round(value) : value.toFixed(1)} ${units[power]}`;
}
