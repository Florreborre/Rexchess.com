// Test av återställningskoder, Glicko-2, import, repertoar, tid mot datorn, spegelbotslistan, sparad chatt och borttagning av konto.
// Användning: node tools/test-batch4.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
const PORT = 3923, dir = path.resolve('data/test-b4').replace(/\\/g, '/');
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
async function user(name) {
  const r = await post('/api/register', { username: name, password: 'testlosen1' });
  const cookie = r.headers.get('set-cookie').split(';')[0], j = await r.json();
  const call = async (p, body) => { const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, ...(await res.json()) }; };
  const u = { name, call, cookie, code: j.recoveryCode, msgs: [] };
  u.ws = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie } });
  u.ws.onmessage = (e) => u.msgs.push(JSON.parse(e.data));
  await new Promise((res) => (u.ws.onopen = res));
  u.send = (m) => u.ws.send(JSON.stringify(m));
  u.game = () => [...u.msgs].reverse().find((m) => m.t === 'game')?.game;
  return u;
}
try {
  await start();
  const [a, b] = [await user('Anna_t'), await user('Bertil_t')];
  // Återställningskod
  ok(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(a.code || ''), 'ny spelare får en återställningskod');
  let r = await (await post('/api/recover', { username: 'Anna_t', code: 'AAAA-BBBB-CCCC-DDDD', password: 'nyttlosen1' })).json();
  ok(r.error, 'fel kod avvisas');
  let res = await post('/api/recover', { username: 'Anna_t', code: a.code.toLowerCase(), password: 'nyttlosen1' });
  r = await res.json();
  ok(r.user?.username === 'Anna_t' && r.recoveryCode && r.recoveryCode !== a.code, 'rätt kod byter lösenord och ger en ny kod');
  r = await (await post('/api/login', { username: 'Anna_t', password: 'nyttlosen1' })).json();
  ok(r.user, 'inloggning med det nya lösenordet');
  r = await (await post('/api/recover', { username: 'Anna_t', code: a.code, password: 'tredje123' })).json();
  ok(r.error, 'den gamla koden fungerar inte igen');
  const s2 = res.headers.get('set-cookie').split(';')[0];
  r = await (await post('/api/account/recovery', { password: 'nyttlosen1' }, s2)).json();
  ok(r.recoveryCode, 'ny kod från inställningarna');

  // Glicko-2: ett rankat parti
  a.msgs.length = 0;
  const A = { ...a, cookie: s2 };
  const wsA = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie: s2 } }); const ma = []; wsA.onmessage = (e) => ma.push(JSON.parse(e.data)); await new Promise((x) => (wsA.onopen = x));
  wsA.send(JSON.stringify({ t: 'seek', tc: '5+0' })); await sleep(150); b.send({ t: 'seek', tc: '5+0' }); await sleep(400);
  const g = [...ma].reverse().find((m) => m.t === 'game').game;
  const sendA = (m) => wsA.send(JSON.stringify(m));
  const W = g.white.name === 'Anna_t' ? sendA : b.send, Bl = W === sendA ? b.send : sendA;
  W({ t: 'move', id: g.id, from: 'e2', to: 'e4' }); await sleep(150); Bl({ t: 'move', id: g.id, from: 'e7', to: 'e5' }); await sleep(150);
  Bl({ t: 'resign', id: g.id }); await sleep(400);
  const winner = g.white.name === 'Anna_t' ? 'Anna_t' : 'Bertil_t';
  r = await b.call(`/api/users/${winner}`);
  ok(r.user.ratings.blitz.rating > 1250, `Glicko-2: ny spelare rör sig mycket efter första vinsten (${r.user.ratings.blitz.rating})`);

  // Datorparti förlorat på tid
  const ten = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6'];
  r = await b.call('/api/games/bot', { moves: ten, playerColor: 'w', botName: 'Erik', botRating: 1200, timeout: 'w' });
  r = await b.call(`/api/games/${r.id}`);
  ok(r.game?.result === '0-1' && r.game.reason === 'timeout', 'datorparti förlorat på tid sparas');

  // Import
  const pgn = '[Event "Klubbmatch"]\n[White "Bertil_t"]\n[Black "Kalle"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0';
  r = await b.call('/api/games/import', { pgn, color: 'w' });
  const imp = await b.call(`/api/games/${r.id}`);
  ok(imp.game?.black_name === 'Kalle' && imp.game.result === '1-0' && imp.game.reason === 'checkmate', 'importerat parti sparas');
  r = await b.call('/api/games/import', { pgn: 'inte ett parti', color: 'w' });
  ok(r.status === 400, 'felaktig PGN avvisas');

  // Repertoar
  r = await b.call('/api/repertoire', { color: 'w', lines: [['e4', 'e5', 'Nf3'], ['e4', 'c5', 'Nf3'], ['d4', 'd5', 'c4', 'ogiltigt']] });
  ok(r.lines.length === 3 && r.lines[2].length === 3, 'repertoar sparas och ogiltiga drag tas bort');
  r = await b.call('/api/repertoire');
  ok(r.w.length === 3 && r.stats.w.games >= 1, `repertoaren jämförs med partierna (${r.stats.w.followed} av ${r.stats.w.games} följde den)`);
  ok(r.stats.w.deviations.some((d) => d.played === 'Bc4' || d.played === 'Nf3' || d.played === 'Qh5'), 'avvikelser hittas');

  // Spegelbotslistan
  await b.call('/api/mirror', {}); await A_call('/api/mirror', {});
  r = await b.call('/api/mirrors');
  ok(r.mirrors?.length === 2, 'lista över spegelbotar');

  // Klubbchatt: bara medlemmar skriver, och den sparas
  const club = await b.call('/api/clubs', { name: 'Testklubben' });
  b.send({ t: 'sub', room: `club:${club.id}` }); await sleep(150);
  b.send({ t: 'chat', room: `club:${club.id}`, text: 'Hej klubben!' }); await sleep(200);
  sendA({ t: 'sub', room: `club:${club.id}` }); await sleep(150);
  sendA({ t: 'chat', room: `club:${club.id}`, text: 'Jag är inte medlem' }); await sleep(200);
  const seen = b.msgs.filter((m) => m.t === 'chat').map((m) => m.message.text);
  ok(seen.includes('Hej klubben!') && !seen.includes('Jag är inte medlem'), 'bara medlemmar skriver i klubbchatten');
  srv.kill(); await sleep(800); await start();
  const b2 = await (await post('/api/login', { username: 'Bertil_t', password: 'testlosen1' })).headers.get('set-cookie').split(';')[0];
  const ws2 = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie: b2 } }); const m2 = []; ws2.onmessage = (e) => m2.push(JSON.parse(e.data)); await new Promise((x) => (ws2.onopen = x));
  ws2.send(JSON.stringify({ t: 'sub', room: `club:${club.id}` })); await sleep(300);
  const logMsg = m2.find((m) => m.t === 'chatlog');
  ok(logMsg?.messages.some((m) => m.text === 'Hej klubben!'), 'klubbchatten finns kvar efter omstart');

  // Ta bort konto: meddelanden och spegelbot raderas
  await (await post('/api/messages/Anna_t', { text: 'Hej!' }, b2)).json();
  r = await (await post('/api/account/delete', { password: 'testlosen1' }, b2)).json();
  ok(r.ok, 'konto borttaget');
  const a3 = (await post('/api/login', { username: 'Anna_t', password: 'nyttlosen1' })).headers.get('set-cookie').split(';')[0];
  r = await (await fetch(base + '/api/messages', { headers: { cookie: a3 } })).json();
  ok(r.conversations.length === 0, 'meddelanden från borttaget konto raderas');
  r = await (await fetch(base + '/api/mirrors')).json();
  ok(r.mirrors.length === 1, 'spegelboten för borttaget konto raderas');
  async function A_call(p, body) { return (await post(p, body, s2)).json(); }
} catch (e) { console.log('FEL  undantag', e); fails++; }
srv?.kill();
if (fails) console.log(log.slice(-3000));
console.log(fails ? `${fails} fel` : 'Alla test gick igenom');
process.exit(fails ? 1 : 0);
