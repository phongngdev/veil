const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sanitizeHeaders(rawHeaders, targetHost) {
  const headers = { ...rawHeaders, host: targetHost };
  delete headers.origin;
  delete headers.Origin;
  return headers;
}

function startStaticProxy({ distDir, serverUrl }) {
  const resolvedDist = path.resolve(distDir);
  const target = new URL(serverUrl);
  const isHttps = target.protocol === 'https:';
  const httpClient = isHttps ? https : http;
  const targetPort = Number(target.port || (isHttps ? 443 : 80));

  const server = http.createServer((req, res) => {
    const reqUrl = req.url || '/';
    if (reqUrl.startsWith('/api/')) {
      const headers = sanitizeHeaders(req.headers, target.host);
      const proxyReq = httpClient.request(
        {
          hostname: target.hostname,
          port: targetPort,
          path: reqUrl,
          method: req.method,
          headers,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(res);
        },
      );
      proxyReq.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
        }
        res.end(JSON.stringify({ code: 'upstream_unavailable', detail: 'Backend unreachable.' }));
      });
      req.pipe(proxyReq);
      return;
    }

    const cleanPath = decodeURIComponent(reqUrl.split('?')[0]);
    let filePath = path.join(resolvedDist, cleanPath === '/' ? 'index.html' : cleanPath);
    if (!filePath.startsWith(resolvedDist + path.sep) && filePath !== path.join(resolvedDist, 'index.html')) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(resolvedDist, 'index.html');
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Angular build not found. Run `pnpm build` in client/web first.');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  server.on('upgrade', (req, clientSocket, head) => {
    const reqUrl = req.url || '/';
    if (!reqUrl.startsWith('/api/v1/ws')) {
      clientSocket.destroy();
      return;
    }
    const upstream = isHttps
      ? tls.connect({ host: target.hostname, port: targetPort, servername: target.hostname })
      : net.connect({ host: target.hostname, port: targetPort });

    upstream.on('connect', () => {
      const lines = [`${req.method} ${reqUrl} HTTP/1.1`];
      const headers = sanitizeHeaders(req.headers, target.host);
      for (const [key, value] of Object.entries(headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            lines.push(`${key}: ${item}`);
          }
        } else {
          lines.push(`${key}: ${value}`);
        }
      }
      lines.push('', '');
      upstream.write(lines.join('\r\n'));
      if (head && head.length > 0) {
        upstream.write(head);
      }
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
    });

    const closeBoth = () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstream.destroyed) upstream.destroy();
    };
    upstream.on('error', closeBoth);
    clientSocket.on('error', closeBoth);
    upstream.on('close', closeBoth);
    clientSocket.on('close', closeBoth);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

module.exports = { startStaticProxy };
