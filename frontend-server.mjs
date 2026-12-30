import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT || 5173);
// Legacy ORBITAPPLY_* settings keep working on upgrade (same rule as the
// backend compat shim): the new name wins when both are set.
// empty means unset for a URL — there is no valid empty backend
const env = (key, fallback) =>
  process.env[`RESUMESCAN_${key}`] || process.env[`ORBITAPPLY_${key}`] || fallback;
// …but an allowlist must fail closed: an explicitly empty value stays empty
// rather than widening to the default
const envClosed = (key, fallback) =>
  process.env[`RESUMESCAN_${key}`] ?? process.env[`ORBITAPPLY_${key}`] ?? fallback;
const backendUrl = new URL(env('BACKEND_URL', 'http://backend:4177'));
const allowedHostnames = new Set(
  (envClosed('ALLOWED_HOSTS', 'localhost,127.0.0.1,::1,0.0.0.0,frontend'))
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
);

function hostnameFromHeader(host) {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

function allowedRequestHost(req) {
  const hostname = hostnameFromHeader(String(req.headers.host ?? ''));
  return hostname != null && allowedHostnames.has(hostname);
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
}

function proxyApi(req, res) {
  const chunks = [];
  const maxBodyBytes = 24 * 1024 * 1024;
  let received = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    received += chunk.length;
    if (received > maxBodyBytes) {
      if (!tooLarge && !res.headersSent) {
        send(res, 413, JSON.stringify({ ok: false, code: 'oversized', error: 'request body too large' }), 'application/json; charset=utf-8');
      }
      tooLarge = true;
      return;
    }
    if (!tooLarge) chunks.push(chunk);
  });
  req.on('end', () => {
    if (tooLarge) return;
    const body = Buffer.concat(chunks);
    const target = new URL(req.url, backendUrl);
    const client = target.protocol === 'https:' ? https : http;
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.connection;
    delete headers['content-length'];
    const upstream = client.request(target, { method: req.method, headers }, (upstreamRes) => {
      const responseHeaders = { ...upstreamRes.headers };
      delete responseHeaders.connection;
      res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
      upstreamRes.on('error', () => res.end());
      upstreamRes.on('aborted', () => res.end());
      upstreamRes.pipe(res);
    });
    if (req.url === '/api/events' || String(req.headers.accept ?? '').includes('text/event-stream')) {
      // The backend emits a keepalive every 25s. Docker can blackhole the old
      // container socket on restart without RST, so silence must close the SSE
      // response and let the browser's reconnect logic run.
      upstream.setTimeout(35_000, () => upstream.destroy(new Error('upstream event stream idle timeout')));
    }
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    upstream.on('error', (err) => {
      if (!res.headersSent) send(res, 502, JSON.stringify({ ok: false, error: `backend unavailable: ${err.code ?? err.message}` }), 'application/json; charset=utf-8');
      else res.end();
    });
    if (body.length > 0) upstream.write(body);
    upstream.end();
  });
  req.on('error', () => send(res, 400, 'bad request'));
}

const gzipCache = new Map();

function serveStatic(req, res) {
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'malformed path');
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const requested = path.normalize(path.join(distDir, pathname));
  if (requested !== distDir && !requested.startsWith(distDir + path.sep)) return send(res, 403, 'forbidden');
  const file = fs.existsSync(requested) && fs.statSync(requested).isFile() ? requested : path.join(distDir, 'index.html');
  if (!fs.existsSync(file)) return send(res, 404, 'frontend build missing');
  const ext = path.extname(file).toLowerCase();
  const type = types[ext] ?? 'application/octet-stream';
  // gzip static assets when the client accepts it — the main bundle is ~1MB
  // uncompressed and self-hosted deployments have no edge compression in front
  // (hosted tenants get cloudflare's either way, this must not depend on it).
  // cached by path+mtime: assets are immutable between deploys, so each file
  // compresses exactly once per process lifetime.
  const compressible = /^(text\/|application\/(javascript|json|wasm)|image\/svg)/.test(type);
  const acceptsGzip = (req.headers['accept-encoding'] ?? '').includes('gzip');
  if (compressible && acceptsGzip) {
    const stat = fs.statSync(file);
    const key = `${file}:${stat.mtimeMs}`;
    let gz = gzipCache.get(key);
    if (!gz) {
      gz = zlib.gzipSync(fs.readFileSync(file), { level: 6 });
      // bounded: a deploy is a few dozen assets; evict oldest beyond 128 so a
      // leak of distinct mtimes can never grow memory without limit.
      if (gzipCache.size >= 128) gzipCache.delete(gzipCache.keys().next().value);
      gzipCache.set(key, gz);
    }
    res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', 'content-length': gz.length, 'vary': 'Accept-Encoding' });
    return res.end(gz);
  }
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  if (!allowedRequestHost(req)) return send(res, 403, 'host not allowed');
  if (req.url?.startsWith('/api/') || req.url === '/docs' || req.url?.startsWith('/docs/')) return proxyApi(req, res);
  if (!['GET', 'HEAD'].includes(req.method ?? '')) return send(res, 405, 'method not allowed');
  serveStatic(req, res);
});
server.listen(port, '0.0.0.0', () => {
  console.log(`[resume-scan-web] listening on :${port}, proxying /api to ${backendUrl.origin}`);
});
let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[resume-scan-web] ${signal} received; closing listener`);
  server.close(() => process.exit(0));
  setTimeout(() => server.closeAllConnections?.(), 1000).unref();
  setTimeout(() => process.exit(0), 2500).unref();
};
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
