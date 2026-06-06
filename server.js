const express = require('express');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');

// --- Secret Resolution (Environment -> File -> Ephemeral) ---
function getSecret(envKey, filePath) {
  if (process.env[envKey]) return process.env[envKey];
  const resolvedPath = path.resolve(filePath);
  if (fs.existsSync(resolvedPath)) {
    return fs.readFileSync(resolvedPath, 'utf-8').trim();
  }
  console.warn(
    `WARNING: ${envKey} not set. Generating ephemeral secret. Instance-isolated!`
  );
  return crypto.randomBytes(32).toString('hex');
}

// --- Credentials ---
// TODO(security): Consider OAuth for production deployments
// TODO(security): Consider MFA for stronger authentication
const ADMIN_USER = process.env.BINGO_USER || 'admin';
const ADMIN_PASS = process.env.BINGO_PASS || 'laury2026';
const SESSION_SECRET = getSecret('SESSION_SECRET', 'session_secret.txt');
const CSRF_SECRET = getSecret('CSRF_SECRET', 'csrf_secret.txt');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// --- Redis or In-Memory State ---
let redis = null;
const STATE_KEY = 'bingo:state';

async function initRedis() {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const { Redis } = require('@upstash/redis');
      redis = new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      });
      console.log('✅ Connected to Upstash Redis');
    } catch (err) {
      console.warn('WARNING: Failed to connect to Redis, using in-memory state.', err.message);
    }
  } else {
    console.log('ℹ️  No Redis configured — using in-memory state (local dev mode)');
  }
}

// In-memory fallback
let memoryState = {
  drawnNumbers: [],
  currentNumber: null,
};

async function getState() {
  if (redis) {
    try {
      const data = await redis.get(STATE_KEY);
      if (data) {
        // @upstash/redis auto-deserializes JSON
        return typeof data === 'string' ? JSON.parse(data) : data;
      }
    } catch (err) {
      console.error('Redis get error:', err.message);
    }
  }
  return { ...memoryState };
}

async function saveState(state) {
  memoryState = { ...state };
  if (redis) {
    try {
      await redis.set(STATE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Redis set error:', err.message);
    }
  }
}

// --- Session Store (in-memory — works for single-instance) ---
const sessions = new Map();
const SESSION_MAX_AGE = 4 * 60 * 60 * 1000; // 4 hours

function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { createdAt: Date.now() });
  return token;
}

function isValidSession(token) {
  if (!token || !sessions.has(token)) return false;
  const session = sessions.get(token);
  if (Date.now() - session.createdAt > SESSION_MAX_AGE) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function destroySession(token) {
  sessions.delete(token);
}

// --- CSRF Token ---
function generateCsrfToken(sessionToken) {
  const hmac = crypto.createHmac('sha256', CSRF_SECRET);
  hmac.update(sessionToken);
  return hmac.digest('hex');
}

function validateCsrfToken(sessionToken, csrfToken) {
  if (!csrfToken || csrfToken.length !== 64) return false;
  try {
    const expected = generateCsrfToken(sessionToken);
    return crypto.timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(csrfToken, 'hex')
    );
  } catch {
    return false;
  }
}

// --- Rate Limiting ---
const loginAttempts = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000;
const RATE_LIMIT_MAX = 5;

function isRateLimited(ip) {
  const now = Date.now();
  const attempts = loginAttempts.get(ip) || [];
  const recent = attempts.filter((t) => now - t < RATE_LIMIT_WINDOW);
  loginAttempts.set(ip, recent);
  return recent.length >= RATE_LIMIT_MAX;
}

function recordLoginAttempt(ip) {
  const attempts = loginAttempts.get(ip) || [];
  attempts.push(Date.now());
  loginAttempts.set(ip, attempts);
}

// --- Bingo Logic ---
async function drawNumber() {
  const state = await getState();
  const all = Array.from({ length: 90 }, (_, i) => i + 1);
  const remaining = all.filter((n) => !state.drawnNumbers.includes(n));
  if (remaining.length === 0) return null;
  const idx = crypto.randomInt(remaining.length);
  const num = remaining[idx];
  state.drawnNumbers.push(num);
  state.currentNumber = num;
  await saveState(state);
  return num;
}

async function resetBingo() {
  const state = { drawnNumbers: [], currentNumber: null };
  await saveState(state);
}

async function getBingoState() {
  const state = await getState();
  return {
    currentNumber: state.currentNumber,
    drawnNumbers: state.drawnNumbers || [],
    totalDrawn: (state.drawnNumbers || []).length,
    totalRemaining: 90 - (state.drawnNumbers || []).length,
  };
}

// --- Cookie Config ---
// __Host- prefix requires Secure=true (HTTPS only).
// In local dev (HTTP), we use a plain cookie name.
const COOKIE_NAME = IS_PRODUCTION ? '__Host-session' : 'bingo_session';

function getCookieOptions() {
  const opts = {
    httpOnly: true,
    sameSite: 'Strict',
    maxAge: SESSION_MAX_AGE,
    path: '/',
  };
  if (IS_PRODUCTION) {
    opts.secure = true;
  }
  return opts;
}

// --- Express App ---
const app = express();
app.use(express.json());
app.use(cookieParser());

// Security headers
app.use((_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; " +
      "script-src 'self'; " +
      "style-src 'self' https://fonts.googleapis.com; " +
      "font-src 'self' https://fonts.gstatic.com; " +
      "img-src 'self' data:; " +
      "connect-src 'self'; " +
      "object-src 'none'; " +
      "frame-ancestors 'none';"
  );
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()'
  );
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// --- Public API (no auth needed — for display screen polling) ---
app.get('/api/public/state', async (_req, res) => {
  try {
    const state = await getBingoState();
    res.json(state);
  } catch {
    res.status(500).json({ error: 'Erro interno.' });
  }
});

// --- Auth Routes ---
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'Muitas tentativas. Aguarde 1 minuto.' });
  }
  recordLoginAttempt(ip);

  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Credenciais inválidas.' });
  }

  const userMatch = crypto.timingSafeEqual(
    Buffer.from(String(username).padEnd(256)),
    Buffer.from(String(ADMIN_USER).padEnd(256))
  );
  const passMatch = crypto.timingSafeEqual(
    Buffer.from(String(password).padEnd(256)),
    Buffer.from(String(ADMIN_PASS).padEnd(256))
  );

  if (!userMatch || !passMatch) {
    return res.status(401).json({ error: 'Credenciais inválidas.' });
  }

  const sessionToken = createSession();
  const csrfToken = generateCsrfToken(sessionToken);

  res.cookie(COOKIE_NAME, sessionToken, getCookieOptions());

  return res.json({ success: true, csrfToken });
});

app.post('/api/logout', (req, res) => {
  const sessionToken = req.cookies[COOKIE_NAME];
  if (sessionToken) {
    destroySession(sessionToken);
  }
  res.clearCookie(COOKIE_NAME, { path: '/' });
  return res.json({ success: true });
});

// Auth middleware
function requireAuth(req, res, next) {
  const sessionToken = req.cookies[COOKIE_NAME];
  if (!isValidSession(sessionToken)) {
    return res.status(401).json({ error: 'Não autenticado.' });
  }
  req.sessionToken = sessionToken;
  next();
}

// CSRF middleware
function requireCsrf(req, res, next) {
  const csrfToken = req.headers['x-csrf-token'];
  if (!csrfToken || !validateCsrfToken(req.sessionToken, csrfToken)) {
    return res.status(403).json({ error: 'Token CSRF inválido.' });
  }
  next();
}

app.get('/api/state', requireAuth, async (_req, res) => {
  try {
    return res.json(await getBingoState());
  } catch {
    return res.status(500).json({ error: 'Erro interno.' });
  }
});

app.get('/api/csrf', requireAuth, (req, res) => {
  const csrfToken = generateCsrfToken(req.sessionToken);
  return res.json({ csrfToken });
});

app.post('/api/draw', requireAuth, requireCsrf, async (_req, res) => {
  try {
    const num = await drawNumber();
    if (num === null) {
      return res.status(400).json({ error: 'Todos os números já foram sorteados!' });
    }
    return res.json({ number: num, state: await getBingoState() });
  } catch {
    return res.status(500).json({ error: 'Erro interno.' });
  }
});

app.post('/api/reset', requireAuth, requireCsrf, async (_req, res) => {
  try {
    await resetBingo();
    return res.json({ success: true, state: await getBingoState() });
  } catch {
    return res.status(500).json({ error: 'Erro interno.' });
  }
});

// Admin page
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// --- Start Server (only when running directly, not on Vercel) ---
if (!process.env.VERCEL) {
  initRedis().then(() => {
    const PORT = process.env.PORT || 3000;
    const HOST = process.env.HOST || '127.0.0.1';
    app.listen(PORT, HOST, () => {
      console.log(`🎀 Bingo server running at http://${HOST}:${PORT}`);
      console.log(`📺 Tela pública: http://${HOST}:${PORT}/`);
      console.log(`🔐 Painel admin: http://${HOST}:${PORT}/admin`);
      console.log(`\n   Login: ${ADMIN_USER} / ${'*'.repeat(ADMIN_PASS.length)}`);
    });
  });
} else {
  initRedis();
}

// Export for Vercel serverless
module.exports = app;
