// Shared SSE notification broadcasters:
// - admin/manager stream (/api/admin/notifications/stream)
// - per-resident private stream (/api/resident/notifications/stream)
const sseClients = new Set();
const residentSseClients = new Map(); // userId -> Set<res>

export function addSseClient(res) {
  sseClients.add(res);
}

export function removeSseClient(res) {
  sseClients.delete(res);
}

export function broadcastNotification(payload) {
  const data = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

export function addResidentSseClient(userId, res) {
  const key = String(userId || '');
  if (!key) return;
  if (!residentSseClients.has(key)) {
    residentSseClients.set(key, new Set());
  }
  residentSseClients.get(key).add(res);
}

export function removeResidentSseClient(userId, res) {
  const key = String(userId || '');
  const set = residentSseClients.get(key);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    residentSseClients.delete(key);
  }
}

export function broadcastToResident(userId, payload) {
  const key = String(userId || '');
  const set = residentSseClients.get(key);
  if (!set || set.size === 0) return;
  const data = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try {
      res.write(data);
    } catch {
      set.delete(res);
    }
  }
  if (set.size === 0) {
    residentSseClients.delete(key);
  }
}
