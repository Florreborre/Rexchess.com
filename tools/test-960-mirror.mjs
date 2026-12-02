// Test av rankat Chess960, turneringar i Chess960, sparade datorpartier i Chess960 och spegelboten.
// Användning: node tools/test-960-mirror.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
const PORT = 3921, dir = path.resolve('data/test-960').replace(/\\/g, '/');
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const base = `http://localhost:${PORT}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/me'); break; } catch { await sleep(200); } }
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FEL  ') + msg); if (!cond) fails++; };
async function user(name) {
  const r = await fetch(base + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'testlosen1' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (p, body) => { const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, ...(await res.json()) }; };
  const u = { name, call, msgs: [] };
  u.ws = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie } });
  u.ws.onmessage = (e) => u.msgs.push(JSON.parse(e.data));
  await new Promise((res) => (u.ws.onopen = res));
  u.send = (m) => u.ws.send(JSON.stringify(m));
  u.game = () => [...u.msgs].reverse().find((m) => m.t === 'game')?.game;
  return u;
}
// Spelar a-bondens drag och ger upp: fungerar i alla Chess960-ställningar.
async function quickGame(W, B, g, loser) {
  W.send({ t: 'move', id: g.id, from: 'a2', to: 'a3' }); await sleep(150);
  B.send({ t: 'move', id: g.id, from: 'a7', to: 'a6' }); await sleep(150);
  W.send({ t: 'move', id: g.id, from: 'h2', to: 'h3' }); await sleep(150);
  loser.send({ t: 'resign', id: g.id }); await sleep(400);
}
try {
  const [a, b] = [await user('Anna_t'), await user('Bertil_t')];
  // Spegelboten skapas FÖRE partierna: den ska bara lära sig av partier efter att den skapats.
  let r = await a.call('/api/mirror', {});
  ok(r.mirror && r.mirror.style.games === 0 && r.mirror.style.moves === 0, 'spegelboten börjar blind (0 partier)');

  // Rankat Chess960
  a.send({ t: 'seek', tc: '3+0', variant: '960' }); await sleep(150); b.send({ t: 'seek', tc: '3+0', variant: '960' }); await sleep(400);
  let g = a.game();
  ok(g?.variant === '960' && g.startFen, 'Chess960-parti startat');
  const W = g.white.name === 'Anna_t' ? a : b, B = W === a ? b : a;
  await quickGame(W, B, g, B);
  g = W.game();
  ok(g.over && g.over.ratings?.w && g.over.ratings.w[1] > g.over.ratings.w[0], 'Chess960 är rankat: ' + JSON.stringify(g.over?.ratings));
  r = await a.call('/api/leaderboard?by=960');
  ok(r.players?.length === 2, 'topplista för Chess960');

  // Turnering i Chess960
  r = await a.call('/api/tournaments', { name: 'Fischerarena', tc: '3+0', duration: 20, startsIn: 0, variant: '960' });
  const tid = r.id;
  await b.call(`/api/tournaments/${tid}/join`, {});
  await sleep(1200);
  a.msgs.length = 0; b.msgs.length = 0;
  a.send({ t: 'tready', id: tid }); b.send({ t: 'tready', id: tid }); await sleep(600);
  g = a.game();
  ok(g?.variant === '960' && g.tournament === tid, 'turneringsparti i Chess960');
  const W2 = g.white.name === 'Anna_t' ? a : b, B2 = W2 === a ? b : a;
  await quickGame(W2, B2, g, B2);
  r = await a.call(`/api/tournaments/${tid}`);
  const winner = r.players.find((p) => p.username === (W2 === a ? 'Anna_t' : 'Bertil_t'));
  ok(r.tournament.variant === '960' && winner?.score === 1, 'turneringspoäng räknas i Chess960');

  // Datorparti i Chess960 sparas
  const start = 'bbrnkqrn/pppppppp/8/8/8/8/PPPPPPPP/BBRNKQRN w - - 0 1';
  r = await a.call('/api/games/bot', { moves: ['a3', 'a6', 'h3'], playerColor: 'w', botName: 'Spegel: Anna_t', botRating: 1200, resigned: true, variant: '960', startFen: start });
  ok(r.id, 'datorparti i Chess960 sparat');
  r = await a.call(`/api/games/${r.id}`);
  ok(r.game?.variant === '960' && r.game.start_fen === start, 'sparat med startställning');

  // Spegelboten har lärt sig av partierna efter att den skapades
  r = await a.call('/api/mirror/Anna_t');
  ok(r.mirror.style.games === 3 && r.mirror.style.moves > 0 && r.mirror.positions > 0, `spegelboten lärde sig av ${r.mirror.style.games} partier och ${r.mirror.style.moves} drag`);
  // Remi och uppgivande mot datorn sparas, och spegelboten lär sig av dem
  const ten = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6'];
  r = await a.call('/api/games/bot', { moves: ten, playerColor: 'w', botName: 'Spegel: Anna_t', botRating: 1200, drawAgreed: true });
  const dg = await a.call(`/api/games/${r.id}`);
  ok(dg.game?.result === '1/2-1/2' && dg.game.reason === 'agreement', 'remi mot datorn sparas');
  r = await a.call('/api/games/bot', { moves: ten, playerColor: 'b', botName: 'Spegel: Anna_t', botRating: 1200, botResigned: true });
  const rg = await a.call(`/api/games/${r.id}`);
  ok(rg.game?.result === '0-1' && rg.game.reason === 'resign', 'boten ger upp: sparas som vinst för spelaren');
  r = await a.call('/api/mirror/Anna_t');
  ok(r.mirror.style.agreed === 1 && r.mirror.style.drawMove === 5, 'spegelboten lärde sig remin (drag 5)');
  r = await b.call('/api/mirror/Bertil_t');
  ok(r.mirror === null, 'Bertil har ingen spegelbot');
  r = await a.call('/api/mirror', {});
  ok(r.mirror.style.games === 0, 'börja om från noll ger en blind bot igen');
} catch (e) { console.log('FEL  undantag', e); fails++; }
srv.kill();
if (fails) console.log(log.slice(-3000));
console.log(fails ? `${fails} fel` : 'Alla test gick igenom');
process.exit(fails ? 1 : 0);
