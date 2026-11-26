const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const directory = process.env.SOCIAL_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(path.join(directory, 'sidechat.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    handle TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    password TEXT,
    bio TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS likes (
    user_id INTEGER NOT NULL REFERENCES users(id),
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id, post_id)
  );
  CREATE TABLE IF NOT EXISTS follows (
    follower_id INTEGER NOT NULL REFERENCES users(id),
    following_id INTEGER NOT NULL REFERENCES users(id),
    CHECK(follower_id <> following_id),
    PRIMARY KEY(follower_id, following_id)
  );
  CREATE INDEX IF NOT EXISTS posts_by_user ON posts(user_id, id);
  CREATE INDEX IF NOT EXISTS comments_by_post ON comments(post_id, id);
  CREATE INDEX IF NOT EXISTS likes_by_post ON likes(post_id);
  CREATE INDEX IF NOT EXISTS follows_by_target ON follows(following_id);
  CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires);
`);
db.exec(`
  BEGIN IMMEDIATE;
  INSERT OR IGNORE INTO users (id, handle, name, bio) VALUES
    (1, 'anika', 'Anika Rao', 'Front-end developer. I like CSS, small experiments, and strong coffee.'),
    (2, 'dev', 'Dev Kulkarni', 'Building little apps and keeping notes on what breaks.'),
    (3, 'meera', 'Meera Shah', 'Design student in Pune. Always collecting good typefaces.');
  INSERT OR IGNORE INTO posts (id, user_id, body) VALUES
    (1, 3, 'I redesigned my portfolio homepage this weekend. Removing half the buttons made it surprisingly easier to use. What would you simplify on your own site?'),
    (2, 2, 'Today I discovered that my “database bug” was a typo in a form field name. What’s your favourite rubber-duck debugging technique?'),
    (3, 1, 'Small win today: I finished a keyboard-only pass on my first web app. Adding visible focus styles made the biggest difference. What accessibility check do you run first?');
  INSERT OR IGNORE INTO comments (id, user_id, post_id, body) VALUES
    (1, 3, 3, 'I start by trying the sign-up flow with just Tab and Enter.');
  INSERT OR IGNORE INTO likes VALUES (1, 1), (2, 3), (3, 3);
  COMMIT;
`);
module.exports = db;
