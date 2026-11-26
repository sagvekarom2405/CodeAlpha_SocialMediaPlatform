const express = require('express');
const path = require('node:path');
const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const db = require('./db');

const app = express();
const derive = promisify(scrypt);
const duration = 7 * 24 * 60 * 60 * 1000;
const cookie = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' };
const digest = token => createHash('sha256').update(token).digest('hex');
const clean = value => typeof value === 'string' ? value.trim() : '';
const userById = db.prepare('SELECT id, handle, name, bio FROM users WHERE id = ?');
const userByHandle = db.prepare('SELECT id, handle, name, bio FROM users WHERE handle = ?');
const postById = db.prepare('SELECT id, user_id FROM posts WHERE id = ?');
const removeSession = db.prepare('DELETE FROM sessions WHERE token = ?');
const readSession = db.prepare('SELECT user_id FROM sessions WHERE token = ? AND expires > ?');

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin'
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', express.json({ limit: '8kb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD' && !req.is('application/json')) {
    return res.status(415).json({ error: 'Send an application/json request.' });
  }
  const raw = /(?:^|;\s*)sidechat=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  req.token = raw ? digest(raw) : null;
  req.viewer = req.token ? readSession.get(req.token, Date.now())?.user_id || null : null;
  next();
});

function authenticate(req, res, userId) {
  if (req.token) removeSession.run(req.token);
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), userId, now + duration);
  res.cookie('sidechat', token, { ...cookie, maxAge: duration });
}

function requireViewer(req, res, next) {
  if (!req.viewer) return res.status(401).json({ error: 'Sign in to continue.' });
  next();
}

app.get('/api/session', (req, res) => res.json(req.viewer ? userById.get(req.viewer) : null));
app.post('/api/register', async (req, res) => {
  const handle = clean(req.body?.handle).toLowerCase();
  const email = clean(req.body?.email).toLowerCase();
  const name = clean(req.body?.name);
  const password = req.body?.password;
  if (!/^[a-z0-9_]{3,20}$/.test(handle) || !name || name.length > 50 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Enter a name, a valid email, a 3–20 character username, and an 8–128 character password.' });
  }
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  let id;
  try {
    id = Number(db.prepare('INSERT INTO users (handle, name, email, password) VALUES (?, ?, ?, ?)')
      .run(handle, name, email, salt + ':' + key.toString('hex')).lastInsertRowid);
  } catch (error) {
    if (error.errcode === 2067) return res.status(409).json({ error: 'That email or username is already in use.' });
    throw error;
  }
  authenticate(req, res, id);
  res.status(201).json(userById.get(id));
});
app.post('/api/login', async (req, res) => {
  const email = clean(req.body?.email).toLowerCase();
  const password = req.body?.password;
  const error = { error: 'Incorrect email or password.' };
  if (email.length > 254 || typeof password !== 'string' || password.length > 128) return res.status(401).json(error);
  const user = db.prepare('SELECT id, password FROM users WHERE email = ?').get(email);
  const [salt, hash] = user?.password?.split(':') || ['missing-account', '00'.repeat(64)];
  const key = await derive(password, salt, 64);
  if (!timingSafeEqual(key, Buffer.from(hash, 'hex')) || !user) return res.status(401).json(error);
  authenticate(req, res, user.id);
  res.json(userById.get(user.id));
});
app.post('/api/logout', (req, res) => {
  if (req.token) removeSession.run(req.token);
  res.clearCookie('sidechat', cookie);
  res.json({ ok: true });
});

const postSelect = `
  SELECT p.id, p.body, p.created_at, u.handle, u.name,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    EXISTS(SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked
  FROM posts p JOIN users u ON u.id = p.user_id
`;
const postsAll = db.prepare(postSelect + ' WHERE p.id < ? ORDER BY p.id DESC LIMIT 21');
const postsByUser = db.prepare(postSelect + ' WHERE p.user_id = ? AND p.id < ? ORDER BY p.id DESC LIMIT 21');
const postsFollowing = db.prepare(postSelect + `
  WHERE (p.user_id = ? OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = p.user_id))
    AND p.id < ? ORDER BY p.id DESC LIMIT 21
`);
const singlePost = db.prepare(postSelect + ' WHERE p.id = ?');
const parseId = value => /^\d+$/.test(value || '') && Number.isSafeInteger(Number(value)) ? Number(value) : 0;
const cursor = req => parseId(req.query.before) || Number.MAX_SAFE_INTEGER;
function pageOf(rows) {
  const items = rows.slice(0, 20);
  return { items, next: rows.length > 20 ? items.at(-1).id : null };
}
app.get('/api/feed', (req, res) => {
  if (req.query.view === 'following') {
    if (!req.viewer) return res.status(401).json({ error: 'Sign in to see your following feed.' });
    return res.json(pageOf(postsFollowing.all(req.viewer, req.viewer, req.viewer, cursor(req))));
  }
  res.json(pageOf(postsAll.all(req.viewer, cursor(req))));
});
app.post('/api/posts', requireViewer, (req, res) => {
  const body = clean(req.body?.body);
  if (!body || body.length > 500) return res.status(400).json({ error: 'A post must contain 1–500 characters.' });
  const id = db.prepare('INSERT INTO posts (user_id, body) VALUES (?, ?)').run(req.viewer, body).lastInsertRowid;
  res.status(201).json(singlePost.get(req.viewer, id));
});

const commentsByPost = db.prepare(`
  SELECT c.id, c.body, c.created_at, u.name, u.handle FROM comments c JOIN users u ON u.id = c.user_id
  WHERE c.post_id = ? AND c.id < ? ORDER BY c.id DESC LIMIT 21
`);
app.get('/api/posts/:id', (req, res) => {
  const post = singlePost.get(req.viewer, parseId(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  res.json({ post, comments: pageOf(commentsByPost.all(post.id, cursor(req))) });
});
app.post('/api/posts/:id/comments', requireViewer, (req, res) => {
  const post = postById.get(parseId(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const body = clean(req.body?.body);
  if (!body || body.length > 300) return res.status(400).json({ error: 'A comment must contain 1–300 characters.' });
  db.prepare('INSERT INTO comments (user_id, post_id, body) VALUES (?, ?, ?)').run(req.viewer, post.id, body);
  res.status(201).json({ ok: true });
});
app.put('/api/posts/:id/like', requireViewer, (req, res) => {
  const post = postById.get(parseId(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (typeof req.body?.active !== 'boolean') return res.status(400).json({ error: 'Select a like state.' });
  if (req.body.active) db.prepare('INSERT OR IGNORE INTO likes VALUES (?, ?)').run(req.viewer, post.id);
  else db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.viewer, post.id);
  const result = singlePost.get(req.viewer, post.id);
  res.json({ liked: result.liked, like_count: result.like_count });
});

const publicProfile = db.prepare(`
  SELECT u.id, u.handle, u.name, u.bio,
    (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS followers,
    (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) AS following,
    (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS post_count,
    EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS followed
  FROM users u WHERE u.handle = ?
`);
app.get('/api/people', (req, res) => {
  const query = clean(req.query.q).slice(0, 60).toLowerCase();
  res.json(db.prepare(`
    SELECT id, handle, name, bio FROM users
    WHERE id IS NOT ? AND (instr(lower(name), ?) > 0 OR instr(handle, ?) > 0)
    ORDER BY name COLLATE NOCASE, id LIMIT 24
  `).all(req.viewer, query, query));
});
app.get('/api/profiles/:handle', (req, res) => {
  const profile = publicProfile.get(req.viewer, req.params.handle.toLowerCase());
  if (!profile) return res.status(404).json({ error: 'Profile not found.' });
  res.json({ profile, posts: pageOf(postsByUser.all(req.viewer, profile.id, cursor(req))) });
});
app.put('/api/profile', requireViewer, (req, res) => {
  const name = clean(req.body?.name);
  const bio = clean(req.body?.bio);
  if (!name || name.length > 50 || bio.length > 180) return res.status(400).json({ error: 'Enter a name up to 50 characters and a bio up to 180 characters.' });
  db.prepare('UPDATE users SET name = ?, bio = ? WHERE id = ?').run(name, bio, req.viewer);
  res.json(userById.get(req.viewer));
});
app.put('/api/profiles/:handle/follow', requireViewer, (req, res) => {
  const target = userByHandle.get(req.params.handle.toLowerCase());
  if (!target) return res.status(404).json({ error: 'Profile not found.' });
  if (target.id === req.viewer) return res.status(400).json({ error: 'Choose another profile to follow.' });
  if (typeof req.body?.active !== 'boolean') return res.status(400).json({ error: 'Select a follow state.' });
  if (req.body.active) db.prepare('INSERT OR IGNORE INTO follows VALUES (?, ?)').run(req.viewer, target.id);
  else db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.viewer, target.id);
  res.json(publicProfile.get(req.viewer, target.handle));
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 400 || error.status === 413) return res.status(error.status).json({ error: 'Invalid request data.' });
  console.error(error);
  res.status(500).json({ error: 'Something went wrong. Try again.' });
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3001);
const server = app.listen(port, host, () => {
  const browserHost = host === '0.0.0.0' ? '127.0.0.1' : host.includes(':') ? '[' + host + ']' : host;
  console.log(`Sidechat is running at http://${browserHost}:${server.address().port}/`);
});
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Stop the other app or choose a different PORT.` : error.message);
  process.exitCode = 1;
});
