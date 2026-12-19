#!/usr/bin/env node
/**
 * 圣诞树 · 挂件留言墙  ——  零依赖 Node 服务端
 *
 * 功能：
 *   1. 创建一棵属于某个昵称的圣诞树（10 种卡通树形象任选）
 *   2. 任何人通过链接进入，选择昵称或匿名，挑挂件、挂到树上、写一条留言
 *   3. 挂件立刻可见，留言统一封存，2026-12-24 20:00（UTC+8）之后才返回
 *
 * 运行：node server.js        （默认 3000 端口，可用 PORT 覆盖）
 * 数据：./data/db.json        （首次运行自动创建）
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------- 配置

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// 留言解封时间：2026-12-24 20:00:00 (UTC+8)
// 可用环境变量 REVEAL_AT 覆盖（ISO 字符串），方便本地调试
const REVEAL_AT = new Date(process.env.REVEAL_AT || '2026-12-24T20:00:00+08:00').getTime();

const SKIN_IDS = ['classic', 'snow', 'candy', 'ice', 'rainbow', 'minimal', 'paper', 'neon', 'wood', 'gold'];
const ORNAMENT_IDS = ['ball', 'star', 'cane', 'bell', 'flake', 'gift', 'ginger', 'snowman',
  'hat', 'sock', 'cone', 'candle', 'deer', 'lolly', 'holly'];

const LIMITS = {
  nickMax: 12,
  msgMax: 120,
  cardsPerTree: 300,
  ornamentsPerCard: 8,
  bodyBytes: 32 * 1024
};

// ---------------------------------------------------------------- 存储

let db = { trees: {} };

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (!db || typeof db !== 'object' || !db.trees) db = { trees: {} };
    } catch (err) {
      // 文件损坏时备份再重建，避免整站挂掉
      const bak = DB_FILE + '.broken-' + Date.now();
      try { fs.renameSync(DB_FILE, bak); } catch (_) {}
      console.error('[db] 解析失败，已备份为', bak);
      db = { trees: {} };
    }
  }
  console.log('[db] 已加载', Object.keys(db.trees).length, '棵树');
}

function saveDb() {
  // 数据量很小，直接同步原子写；tmp + rename 保证不会写坏
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 0));
  fs.renameSync(tmp, DB_FILE);
}

// ---------------------------------------------------------------- 工具

const newId = () => crypto.randomBytes(6).toString('base64url');
const now = () => Date.now();

function cleanText(input, maxLen) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ') // 控制字符 / 零宽字符
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > LIMITS.bodyBytes) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (_) {
        reject(Object.assign(new Error('JSON 格式错误'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// 简易限流：同一 IP 10 分钟内最多 60 次写操作（一个班、一场聚会够用）
const rateMap = new Map();
function rateLimit(ip) {
  const windowMs = 10 * 60 * 1000;
  const max = 60;
  const t = now();
  const hits = (rateMap.get(ip) || []).filter((x) => t - x < windowMs);
  if (hits.length >= max) return false;
  hits.push(t);
  rateMap.set(ip, hits);
  return true;
}
setInterval(() => {
  const t = now();
  for (const [ip, hits] of rateMap) {
    const alive = hits.filter((x) => t - x < 10 * 60 * 1000);
    if (alive.length) rateMap.set(ip, alive); else rateMap.delete(ip);
  }
}, 5 * 60 * 1000).unref();

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

// ---------------------------------------------------------------- 业务

function publicTree(tree) {
  const revealed = now() >= REVEAL_AT;
  const cards = tree.cards || [];
  return {
    id: tree.id,
    nickname: tree.nickname,
    skin: tree.skin,
    createdAt: tree.createdAt,
    revealAt: REVEAL_AT,
    revealed,
    cardCount: cards.length,
    ornaments: cards.flatMap((c) =>
      (c.ornaments || []).map((o) => ({ ...o, cardId: c.id, anonymous: !!c.anonymous }))
    ),
    // 未到时间：一条留言内容都不下发，前端无从“扒”出来
    messages: revealed
      ? cards.map((c) => ({
          id: c.id,
          nickname: c.anonymous ? '' : c.nickname,
          anonymous: !!c.anonymous,
          message: c.message,
          createdAt: c.createdAt,
          ornaments: (c.ornaments || []).map((o) => ({ type: o.type, color: o.color }))
        }))
      : null
  };
}

function sanitizeOrnaments(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, LIMITS.ornamentsPerCard).map((o) => ({
    oid: newId().slice(0, 6),
    type: ORNAMENT_IDS.includes(o && o.type) ? o.type : 'ball',
    color: typeof (o && o.color) === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : '#e0453f',
    x: clampNum(o && o.x, 0.04, 0.96, 0.5),
    y: clampNum(o && o.y, 0.04, 0.96, 0.5),
    s: clampNum(o && o.s, 0.6, 1.9, 1),
    r: clampNum(o && o.r, -60, 60, 0)
  }));
}

async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  // 健康检查 / 前端探测是否部署了服务端
  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, revealAt: REVEAL_AT, serverTime: now() });
  }

  // POST /api/trees  创建一棵树
  if (pathname === '/api/trees' && method === 'POST') {
    if (!rateLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: '操作太频繁了，稍后再试' });
    const body = await readJson(req);
    const nickname = cleanText(body.nickname, LIMITS.nickMax);
    if (!nickname) return sendJson(res, 400, { ok: false, error: '请先填一个昵称' });
    const skin = SKIN_IDS.includes(body.skin) ? body.skin : 'classic';

    const tree = {
      id: newId().slice(0, 8),
      nickname,
      skin,
      createdAt: now(),
      cards: []
    };
    db.trees[tree.id] = tree;
    saveDb();
    return sendJson(res, 201, { ok: true, tree: publicTree(tree) });
  }

  // /api/trees/:id
  const mTree = pathname.match(/^\/api\/trees\/([A-Za-z0-9_-]{4,16})$/);
  if (mTree) {
    const tree = db.trees[mTree[1]];
    if (!tree) return sendJson(res, 404, { ok: false, error: '这棵树不见了' });
    if (method === 'GET') return sendJson(res, 200, { ok: true, tree: publicTree(tree) });
    return sendJson(res, 405, { ok: false, error: 'method not allowed' });
  }

  // POST /api/trees/:id/cards  挂挂件 + 留言
  const mCards = pathname.match(/^\/api\/trees\/([A-Za-z0-9_-]{4,16})\/cards$/);
  if (mCards && method === 'POST') {
    if (!rateLimit(clientIp(req))) return sendJson(res, 429, { ok: false, error: '操作太频繁了，稍后再试' });
    const tree = db.trees[mCards[1]];
    if (!tree) return sendJson(res, 404, { ok: false, error: '这棵树不见了' });

    const body = await readJson(req);
    const anonymous = !!body.anonymous;
    const nickname = anonymous ? '' : cleanText(body.nickname, LIMITS.nickMax);
    if (!anonymous && !nickname) return sendJson(res, 400, { ok: false, error: '请填写昵称，或勾选匿名' });

    const message = cleanText(body.message, LIMITS.msgMax);
    if (!message) return sendJson(res, 400, { ok: false, error: '还没写留言呢' });

    const ornaments = sanitizeOrnaments(body.ornaments);
    if (!ornaments.length) return sendJson(res, 400, { ok: false, error: '先在树上挂一个挂件吧' });

    if (tree.cards.length >= LIMITS.cardsPerTree) {
      return sendJson(res, 409, { ok: false, error: '这棵树的留言位已经挂满了' });
    }

    const card = {
      id: newId().slice(0, 8),
      nickname,
      anonymous,
      message,
      ornaments,
      createdAt: now()
    };
    tree.cards.push(card);
    saveDb();
    return sendJson(res, 201, { ok: true, tree: publicTree(tree), card: { id: card.id } });
  }

  return sendJson(res, 404, { ok: false, error: 'not found' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (_) {
    pathname = '/';
  }

  try {
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }

    // 前端是单文件 SPA：根路径、/t/:id、/index.html 都返回同一份 index.html
    if (pathname === '/' || pathname === '/index.html' || /^\/t\/[A-Za-z0-9_-]+\/?$/.test(pathname)) {
      return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }

    // 其余按静态资源处理，并阻断目录穿越
    const safePath = path.normalize(path.join(PUBLIC_DIR, pathname));
    if (!safePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403).end();
      return;
    }
    return serveFile(res, safePath);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error('[error]', err);
    return sendJson(res, status, { ok: false, error: err.message || '服务异常' });
  }
});

loadDb();
server.listen(PORT, HOST, () => {
  const revealText = new Date(REVEAL_AT).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  console.log(`\n  🎄 圣诞树服务已启动: http://localhost:${PORT}`);
  console.log(`  🔒 留言解封时间: ${revealText} (UTC+8)\n`);
});
