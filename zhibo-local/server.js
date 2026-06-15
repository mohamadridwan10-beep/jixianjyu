const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { createLocalApiHandler, createOfflineConsultantHandler } = require('./local-data');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 47278);
const UPSTREAM = process.env.UPSTREAM || 'http://203.2.114.232:47278';
const PUBLIC_DIR = path.join(__dirname, 'public');
const LOCAL_USERNAME = process.env.LOCAL_USERNAME || 'zhongfajin';
const LOCAL_PASSWORD_SALT = process.env.LOCAL_PASSWORD_SALT || 'zhibo-local-v1';
const LOCAL_PASSWORD_HASH =
  process.env.LOCAL_PASSWORD_HASH ||
  '8ec922a1d596e487835f9203e9af8420dfa897d76f29950464d8bfe0e913ead4';

const localSessions = new Map();

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function sendFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': mimeTypes[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000',
  };

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function resolveStaticPath(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  const relativePath = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relativePath);
  const publicRoot = path.resolve(PUBLIC_DIR);

  if (!filePath.startsWith(publicRoot)) {
    return null;
  }
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile()
    ? filePath
    : path.join(PUBLIC_DIR, 'index.html');
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

const handleLocalApi = createLocalApiHandler({ publicDir: PUBLIC_DIR, sendJson });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const handleOfflineConsultantApi = createOfflineConsultantHandler({
  publicDir: PUBLIC_DIR,
  sendJson,
  readBody,
  localUsername: LOCAL_USERNAME,
});

function verifyLocalPassword(password) {
  const expected = Buffer.from(LOCAL_PASSWORD_HASH, 'hex');
  const actual = crypto.scryptSync(String(password), LOCAL_PASSWORD_SALT, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function createLocalSession(upstreamToken, mode = 'online') {
  const token = `local-${crypto.randomBytes(32).toString('hex')}`;
  localSessions.set(token, {
    upstreamToken,
    mode,
    expiresAt: Date.now() + 12 * 60 * 60 * 1000,
  });
  return token;
}

function getBearerToken(headers) {
  const authorization = headers.authorization || headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  return match ? match[1] : '';
}

async function loginUpstream() {
  const username = process.env.UPSTREAM_USERNAME;
  const password = process.env.UPSTREAM_PASSWORD;
  if (!username || !password) {
    throw new Error('缺少原后台账号配置');
  }

  const response = await fetch(new URL('/api/v1/consultant/login', UPSTREAM), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || (payload.code !== 0 && payload.code !== undefined)) {
    throw new Error(payload?.message || '原后台登录失败');
  }

  const data = payload.data !== undefined ? payload.data : payload;
  if (!data?.token) {
    throw new Error('原后台未返回登录凭证');
  }
  return data.token;
}

async function handleLogin(req, res) {
  const body = await readBody(req);
  let credentials = null;
  try {
    credentials = JSON.parse(body.toString('utf8'));
  } catch {}

  if (
    credentials?.username === LOCAL_USERNAME &&
    verifyLocalPassword(credentials.password || '')
  ) {
    try {
      const upstreamToken = await loginUpstream();
      const localToken = createLocalSession(upstreamToken);
      sendJson(res, 200, { code: 0, data: { token: localToken } });
    } catch (error) {
      if (error.message === '缺少原后台账号配置') {
        const localToken = createLocalSession('', 'offline');
        sendJson(res, 200, {
          code: 0,
          data: {
            token: localToken,
            mode: 'local-offline',
            message: '已进入本地离线模式',
          },
        });
        return;
      }
      sendJson(res, 503, { code: 503, message: error.message || '本地登录失败' });
    }
    return;
  }

  await proxyApi(req, res, body);
}

async function proxyApi(req, res, body) {
  const target = new URL(req.url, UPSTREAM);
  const headers = { ...req.headers, host: target.host };
  const localToken = getBearerToken(headers);
  if (localToken.startsWith('local-')) {
    const session = localSessions.get(localToken);
    if (!session || session.expiresAt < Date.now()) {
      localSessions.delete(localToken);
      sendJson(res, 401, { code: 401, message: '本地登录已过期，请重新登录' });
      return;
    }
    if (!session.upstreamToken || session.mode === 'offline') {
      await handleOfflineConsultantApi(req, res);
      return;
    }
    headers.authorization = `Bearer ${session.upstreamToken}`;
  }

  if (body) {
    headers['content-length'] = Buffer.byteLength(body);
  }

  const upstreamReq = http.request(
    target,
    {
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      const responseHeaders = { ...upstreamRes.headers };
      responseHeaders['access-control-allow-origin'] = '*';
      res.writeHead(upstreamRes.statusCode || 502, responseHeaders);
      upstreamRes.pipe(res);
    },
  );

  upstreamReq.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ code: 502, message: 'Upstream service unavailable' }));
  });

  if (body) {
    upstreamReq.end(body);
    return;
  }
  req.pipe(upstreamReq);
}

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/local/')) {
    handleLocalApi(req, res);
    return;
  }

  if (req.url.startsWith('/api/')) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }
    if (req.url.startsWith('/api/v1/consultant/login') && req.method === 'POST') {
      await handleLogin(req, res);
      return;
    }
    await proxyApi(req, res);
    return;
  }

  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const filePath = resolveStaticPath(req.url);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  sendFile(req, res, filePath);
});

server.listen(PORT, HOST, () => {
  console.log(`Local app: http://${HOST}:${PORT}`);
  console.log(`API upstream: ${UPSTREAM}`);
});
