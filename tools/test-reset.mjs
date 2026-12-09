// Test av nollställningen i december 2026: säkerhetskopia först, alla ratingar nollställs, och man måste välja nivå.
// Användning: node tools/test-reset.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
const PORT = 3925, dir = path.resolve('data/test-reset').replace(/\\/g, '/');
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const base = `http://localhost:${PORT}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, log = '';
async function start() {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/me'); return; } catch { await sleep(200); } }
}
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FEL  ') + msg); if (!cond) fails++; };
const post = (p, body, cookie) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const login = async (u) => (await post('/api/login', { username: u, password: 'testlosen1' })).headers.get('set-cookie').split(';')[0];
const me = async (c) => (await (await fetch(base + '/api/me', { headers: { cookie: c } })).json()).user;
try {
  await start();
  for (const [u, level] of [['Anna_t', 'expert'], ['Bertil_t', 'beginner']]) await post('/api/register', { username: u, password: 'testlosen1', level });
  let a = await login('Anna_t');
  ok((await me(a)).rating === 2000 && !(await me(a)).needsLevel, 'nytt konto får vald nivå och behöver inte välja igen');
  srv.kill(); await sleep(800);
  // Låtsas att nollställningen inte har körts (som på den riktiga sajten) och ge Anna lite rating.
  const db = new DatabaseSync(path.join(dir, 'chess.db'));
  db.exec("DELETE FROM migrations WHERE id = 'rating-reset-2026-12'; UPDATE users SET rating = 1834, peak = 1900, games = 40, r_blitz = 1850, g_blitz = 30, v_960 = 1700, v_960_g = 5, puzzle_rating = 1650 WHERE username = 'Anna_t'");
  db.close();
  log = '';
  await start();
  ok(/Säkerhetskopia före nollställningen/.test(log), 'säkerhetskopia tas före nollställningen');
  ok(fs.existsSync(path.join(dir, 'backups')) && fs.readdirSync(path.join(dir, 'backups')).length >= 1, 'säkerhetskopian finns på disk');
  ok(/Ratingen nollställd för 2 spelare/.test(log), 'alla spelare nollställda');
  a = await login('Anna_t');
  let u = await me(a);
  ok(u.rating === 1200 && u.games === 0 && u.puzzleRating === 1200 && u.ratings.blitz.games === 0 && u.needsLevel, 'Annas ratingar nollställda och hon måste välja nivå');
  let r = await (await post('/api/account/level', { level: 'fel' }, a)).json();
  ok(r.error, 'ogiltig nivå avvisas');
  r = await (await post('/api/account/level', { level: 'advanced' }, a)).json();
  ok(r.user?.rating === 1600 && r.user.puzzleRating === 1600 && !r.user.needsLevel, 'vald nivå ger startrating 1600');
  r = await (await post('/api/account/level', { level: 'expert' }, a)).json();
  ok(r.user?.rating === 1600 || r.error, 'nivån kan inte väljas om och om igen när partier har spelats');
  srv.kill(); await sleep(800); log = '';
  await start();
  ok(!/Ratingen nollställd/.test(log), 'nollställningen körs bara en gång');
  u = await me(await login('Anna_t'));
  ok(u.rating === 1600 && !u.needsLevel, 'nivån är kvar efter omstart');
} catch (e) { console.log('FEL  undantag', e); fails++; }
srv?.kill();
if (fails) console.log(log.slice(-2500));
console.log(fails ? `${fails} fel` : 'Alla test gick igenom');
process.exit(fails ? 1 : 0);
