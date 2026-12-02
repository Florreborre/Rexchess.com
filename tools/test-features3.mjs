// Test av varianter, simultaner, studier, liga, utmaningar, forum, bloggar, följa, partiöversikt, fuskanalys och säkerhetskopior.
// Användning: node tools/test-features3.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
const PORT = 3919, dir = path.resolve('data/test-f3').replace(/\\/g, '/');
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
let srv, log = '';
async function startServer() {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_USER: 'Anna_t', TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/me'); return; } catch { await sleep(200); } }
}
const base = `http://localhost:${PORT}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FEL  ') + msg); if (!cond) fails++; };
async function user(name, register = true) {
  const r = await fetch(base + (register ? '/api/register' : '/api/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'testlosen1' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (p, body) => { const res = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); const t = await res.text(); try { return { status: res.status, ...JSON.parse(t) }; } catch { return { status: res.status, raw: t }; } };
  const u = { name, call, cookie, msgs: [], ...(await r.json()).user };
  u.ws = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { cookie } });
  u.ws.onmessage = (e) => u.msgs.push(JSON.parse(e.data));
  await new Promise((res) => (u.ws.onopen = res));
  u.send = (m) => u.ws.send(JSON.stringify(m));
  u.game = () => [...u.msgs].reverse().find((m) => m.t === 'game')?.game;
  return u;
}
async function startGame(a, b, tc, variant) {
  a.msgs.length = 0; b.msgs.length = 0;
  a.send({ t: 'seek', tc, variant }); await sleep(150); b.send({ t: 'seek', tc, variant }); await sleep(400);
  return a.game();
}
async function play(a, b, g, sans) {
  for (const san of sans) {
    const cur = a.game().turn === a.game().you ? a : b;
    const mv = cur.moveFor(san);
    cur.send({ t: 'move', id: g.id, ...mv });
    await sleep(120);
  }
}
try {
  await startServer();
  const [a, b, c] = [await user('Anna_t'), await user('Bertil_t'), await user('Cecilia_t')];
  // Följa: Cecilia följer Anna
  let r = await c.call('/api/follow/Anna_t', {});
  ok(r.following === true && r.followers === 1, 'följa en spelare');

  // Crazyhouse: 1.e4 d5 2.exd5 Qxd5 3.P@e6 (insättning)
  let g = await startGame(a, b, '3+0', 'crazyhouse');
  ok(g && g.variant === 'crazyhouse' && g.pockets, 'crazyhouse-parti startat');
  const W = g.white.name === 'Anna_t' ? a : b, B = W === a ? b : a;
  const mv = (u, from, to, extra = {}) => { u.send({ t: 'move', id: g.id, from, to, ...extra }); return sleep(150); };
  await mv(W, 'e2', 'e4'); await mv(B, 'd7', 'd5'); await mv(W, 'e4', 'd5'); await mv(B, 'd8', 'd5');
  await mv(W, null, 'e6', { drop: 'p' });
  g = W.game();
  ok(g.moves.at(-1) === 'P@e6' && g.pockets.w.p === 0 && g.pockets.b.p === 1, 'insättning från fickan: ' + g.moves.join(' '));
  B.send({ t: 'resign', id: g.id }); await sleep(300);
  g = W.game();
  ok(g.over && g.over.ratings.w && g.over.ratings.w[1] !== g.over.ratings.w[0], 'variantrating ändrad: ' + JSON.stringify(g.over?.ratings));
  r = await a.call('/api/profile/Anna_t');
  r = await a.call('/api/users/Anna_t');
  ok(r.user.variants?.crazyhouse?.games === 1, 'profilen visar crazyhouse-rating');
  r = await a.call('/api/leaderboard?by=crazyhouse');
  ok(r.players.length === 2, 'topplista för crazyhouse');

  // Atomschack: 1.Nf3 e6 2.Ng5 h6 3.Nxf7 spränger kungen
  g = await startGame(a, b, '3+0', 'atomic');
  const W2 = g.white.name === 'Anna_t' ? a : b, B2 = W2 === a ? b : a;
  const mv2 = (u, from, to) => { u.send({ t: 'move', id: g.id, from, to }); return sleep(150); };
  await mv2(W2, 'g1', 'f3'); await mv2(B2, 'e7', 'e6'); await mv2(W2, 'f3', 'g5'); await mv2(B2, 'h7', 'h6'); await mv2(W2, 'g5', 'f7');
  g = W2.game();
  ok(g.over?.reason === 'explosion' && g.over.result === '1-0', 'atomschack: kungen sprängs (' + JSON.stringify(g.over) + ')');

  // Rankat standardparti med 16 halvdrag, sedan uppgivet: liga, utmaningar, partiöversikt
  g = await startGame(a, b, '5+0', null);
  const W3 = g.white.name === 'Anna_t' ? a : b, B3 = W3 === a ? b : a;
  const line = [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'b5'], ['a7', 'a6'], ['b5', 'a4'], ['g8', 'f6'], ['e1', 'g1'], ['f8', 'e7'], ['f1', 'e1'], ['b7', 'b5'], ['a4', 'b3'], ['d7', 'd6'], ['c2', 'c3'], ['e8', 'g8']];
  for (const [i, [f, t]] of line.entries()) { (i % 2 ? B3 : W3).send({ t: 'move', id: g.id, from: f, to: t }); await sleep(120); }
  ok(W3.game().moves.length === 16, 'standardparti med 16 halvdrag');
  ok(c.msgs.some((m) => m.t === 'notify' && m.kind === 'follow'), 'följare får avisering när spelaren börjar ett parti');
  B3.send({ t: 'resign', id: g.id }); await sleep(500);
  r = await W3.call('/api/league');
  ok(r.me.joined && r.group.find((x) => x.me)?.points === 2, 'veckoligan: 2 poäng för vinst');
  r = await W3.call('/api/challenges');
  ok(Array.isArray(r.challenges) && r.challenges.length === 6, 'utmaningar: 3 dagliga och 3 månatliga');
  let sum;
  for (let i = 0; i < 40; i++) { sum = await a.call(`/api/games/${g.id}/summary`); if (sum.ready) break; await sleep(1000); }
  ok(sum.ready && sum.w && typeof sum.w.acc === 'number', 'partiöversikt klar: ' + JSON.stringify(sum).slice(0, 160));

  // Simultan
  r = await a.call('/api/simuls', { name: 'Testsimultan', tc: '10+5' });
  const sid = r.id;
  ok(!!sid, 'simultan skapad');
  await b.call(`/api/simuls/${sid}/join`, {}); await c.call(`/api/simuls/${sid}/join`, {});
  a.msgs.length = 0;
  r = await a.call(`/api/simuls/${sid}/start`, {});
  await sleep(300);
  r = await a.call(`/api/simuls/${sid}`);
  ok(r.simul.status === 'running' && r.simul.players.every((p) => p.gameId), 'simultanen startad med två bräden');
  const games = a.msgs.filter((m) => m.t === 'game').map((m) => m.game);
  ok(games.length >= 2 && games.every((x) => x.white.name === 'Anna_t'), 'värden har vit på alla bräden');

  // Studier
  r = await a.call('/api/studies', { title: 'Spanskt', data: { chapters: [{ name: 'Huvudvariant', fen: null, tree: { children: [{ san: 'e4', c: 'Bra start', a: [], m: [], children: [] }] } }] } });
  const st = r.id;
  r = await b.call(`/api/studies/${st}`);
  ok(r.status === 404, 'privat studie syns inte för andra');
  await a.call(`/api/studies/${st}`, { public: true });
  r = await b.call(`/api/studies/${st}`);
  ok(r.study?.data.chapters[0].tree.children[0].c === 'Bra start', 'delad studie syns med kommentar');

  // Forum
  r = await a.call('/api/forum/c/oppningar', { title: 'Bästa svaret mot e4?', text: 'Jag spelar ofta Siciliansk. Vad tycker ni?' });
  const tid = r.id;
  r = await b.call(`/api/forum/t/${tid}`, { text: 'Caro-Kann är stabilt.' });
  r = await c.call(`/api/forum/t/${tid}`);
  ok(r.posts?.length === 2 && r.thread.posts === 2, 'forumtråd med svar');
  ok(a.msgs.some((m) => m.t === 'notify' && m.kind === 'forum'), 'trådskaparen får avisering om svar');

  // Blogg
  r = await a.call('/api/blog', { title: 'Mitt bästa parti', body: 'Här vann jag med en snygg kombination i mittspelet. '.repeat(2), gameId: g.id });
  const bid = r.id;
  await b.call(`/api/blog/${bid}/like`, {}); await b.call(`/api/blog/${bid}/comment`, { text: 'Snyggt spelat!' });
  r = await c.call(`/api/blog/${bid}`);
  ok(r.post?.likes === 1 && r.comments.length === 1 && r.game?.id === g.id, 'blogginlägg med parti, gilla och kommentar');

  // Admin: kräver omstart så att Anna blir administratör
  r = await b.call('/api/admin/cheat');
  ok(r.status === 403, 'fuskanalysen är bara för admin');
  srv.kill(); await sleep(800);
  await startServer();
  const admin = await user('Anna_t', false);
  r = await admin.call('/api/admin/cheat');
  ok(Array.isArray(r.players), 'fuskanalys för admin');
  r = await admin.call('/api/admin/backups', {});
  ok(r.id && r.size > 0, 'säkerhetskopia skapad ' + JSON.stringify(r).slice(0, 200));
  r = await admin.call('/api/admin/backups');
  ok(r.backups?.length >= 1, 'säkerhetskopian listas');
  const res = await fetch(`${base}/api/admin/backups/now`, { headers: { cookie: admin.cookie } });
  ok(res.headers.get('content-type') === 'application/gzip' && (await res.arrayBuffer()).byteLength > 100, 'ladda ner databasen');
  const sprite = await (await fetch(`${base}/vendor/pieces-rodguld.svg`)).text();
  ok(sprite.includes('#8c1f1f') && sprite.includes('id="wk"'), 'omfärgade pjäser');
} catch (e) { console.log('FEL  undantag', e); fails++; }
srv?.kill();
if (fails) console.log(log.slice(-3000));
console.log(fails ? `${fails} fel` : 'Alla test gick igenom');
process.exit(fails ? 1 : 0);
