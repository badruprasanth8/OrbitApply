// Tiny in-process event bus with Server-Sent Events fan-out.
// The extension posts lifecycle events (pairing, fills, confirmed submissions);
// the dashboard subscribes once at boot and updates Overview/Apply/Activity
// live without reloads. In-memory only — events are ephemeral UI signals,
// durable state lives in the stores.

const clients = new Set(); // res objects
const recentEvents = []; // ring buffer for late-joining dashboards
const MAX_RECENT = 100;

export function emitEvent(type, payload = {}) {
  const event = {
    type: String(type).toUpperCase(),
    payload,
    at: new Date().toISOString(),
  };
  recentEvents.push(event);
  if (recentEvents.length > MAX_RECENT) recentEvents.shift();
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
  return event;
}

export function recentEventList() {
  return recentEvents.slice(-50);
}

export function mountEventStream(app) {
  app.get('/api/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', payload: {}, at: new Date().toISOString() })}\n\n`);
    clients.add(res);
    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        clients.delete(res);
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(keepalive);
      clients.delete(res);
    });
  });
}
