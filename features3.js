// Ännu fler funktioner på servern: simultaner, studier, veckoligor, dagliga och månatliga utmaningar, klubbligan,
// veckofinalen, forum, bloggar, att följa spelare, partiöversikt, fuskanalys och säkerhetskopior.
// Laddas av server.js efter features.js och features2.js.
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

module.exports = (ctx) => {
  const { app, db, q, mirrored, sendTo, needUser, crypto, features, notify, createGame, gamesOf, sockets, broadcastAll, remote, TABLES, TIME_CONTROLS } = ctx;
  const newId = () => crypto.randomBytes(6).toString('hex');
  const one = (sql) => db.prepare(sql);
  const DAY = 86400000;
  const userName = (id) => q.userById.get(id)?.username || '?';
  const isAdmin = (req) => !!req.user?.is_admin;
  const clean = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
  // Enkel spärr mot spam: högst `n` åtgärder per minut och användare och sort.
  const rate = new Map();
  const limited = (uid, kind, n) => {
    const key = `${uid}:${kind}`, now = Date.now(), list = (rate.get(key) || []).filter((t) => now - t < 60000);
    list.push(now); rate.set(key, list);
    return list.length > n;
  };

  // ======================================================================
  // Simultaner: en spelare möter många samtidigt. Orankat. Hålls i minnet (en simultan pågår en kväll).
  // ======================================================================
  const simuls = new Map(); // id -> { id, name, hostId, hostName, tc, status, players: Map(uid -> name), games: Map(uid -> gameId), results: Map(uid -> result), createdAt }
  const simulView = (s) => ({
    id: s.id, name: s.name, host: s.hostName, tc: s.tc, status: s.status, createdAt: s.createdAt,
    players: [...s.players].map(([id, name]) => {
      const gid = s.games.get(id), g = gid && ctx.gamesById.get(gid);
      return { name, gameId: gid || null, result: s.results.get(id) || (g?.over ? g.over.result : null), turn: g && !g.over ? (g.chess.turn() === 'w' ? s.hostName : name) : null };
    }),
  });
  app.get('/api/simuls', (req, res) => res.json({ simuls: [...simuls.values()].filter((s) => s.status !== 'finished' || Date.now() - s.createdAt < 6 * 3600000).map(simulView) }));
  app.get('/api/simuls/:id', (req, res) => {
    const s = simuls.get(String(req.params.id));
    if (!s) return res.status(404).json({ error: 'Simultanen finns inte.' });
    res.json({ simul: simulView(s), host: req.user?.id === s.hostId, joined: !!(req.user && s.players.has(req.user.id)) });
  });
  app.post('/api/simuls', (req, res) => {
    if (!needUser(req, res)) return;
    const name = clean(req.body?.name, 40) || `${req.user.username}s simultan`;
    const tc = TIME_CONTROLS[req.body?.tc] ? req.body.tc : '15+10';
    if ([...simuls.values()].some((s) => s.hostId === req.user.id && s.status !== 'finished')) return res.status(400).json({ error: 'Du har redan en simultan igång.' });
    const s = { id: 's' + newId(), name, hostId: req.user.id, hostName: req.user.username, tc, status: 'open', players: new Map(), games: new Map(), results: new Map(), createdAt: Date.now() };
    simuls.set(s.id, s);
    for (const f of followersOf(req.user.id)) notify(f, 'simul', `${req.user.username} håller en simultan: ${name}`, `/simul/${s.id}`);
    res.json({ id: s.id });
  });
  app.post('/api/simuls/:id/:action', (req, res) => {
    if (!needUser(req, res)) return;
    const s = simuls.get(String(req.params.id)), a = req.params.action, uid = req.user.id;
    if (!s) return res.status(404).json({ error: 'Simultanen finns inte.' });
    if (a === 'join') {
      if (s.status !== 'open') return res.status(400).json({ error: 'Simultanen har redan börjat.' });
      if (uid === s.hostId) return res.status(400).json({ error: 'Du håller själv i simultanen.' });
      if (s.players.size >= 30) return res.status(400).json({ error: 'Simultanen är full (30 spelare).' });
      s.players.set(uid, req.user.username);
    } else if (a === 'leave') {
      if (s.status !== 'open') return res.status(400).json({ error: 'Simultanen har redan börjat.' });
      s.players.delete(uid);
    } else if (a === 'start' || a === 'cancel') {
      if (uid !== s.hostId) return res.status(403).json({ error: 'Bara den som håller simultanen kan göra det.' });
      if (s.status !== 'open') return res.status(400).json({ error: 'Simultanen har redan börjat.' });
      if (a === 'cancel') { simuls.delete(s.id); return res.json({ ok: true }); }
      const ready = [...s.players.keys()].filter((p) => sockets.has(p));
      if (!ready.length) return res.status(400).json({ error: 'Ingen av deltagarna är uppkopplad just nu.' });
      if (!sockets.has(uid)) return res.status(400).json({ error: 'Du måste vara uppkopplad.' });
      s.status = 'running';
      for (const p of [...s.players.keys()]) if (!sockets.has(p)) s.players.delete(p);
      for (const p of ready) {
        const g = createGame(s.hostId, p, s.tc, null, true); // värden har alltid vit
        g.simul = s.id;
        g.noAbort = true;
        s.games.set(p, g.id);
      }
    } else return res.status(404).json({ error: 'Okänd åtgärd.' });
    broadcastAll({ t: 'simul', id: s.id });
    res.json({ ok: true });
  });
  function simulGameOver(g) {
    const s = simuls.get(g.simul);
    if (!s) return;
    const player = g.black.id;
    s.results.set(player, g.over?.result || '*');
    if ([...s.games.keys()].every((p) => s.results.has(p))) {
      s.status = 'finished';
      const score = [...s.results.values()].reduce((a, r) => a + (r === '1-0' ? 1 : r === '1/2-1/2' ? 0.5 : 0), 0);
      notify(s.hostId, 'simul', `Simultanen är slut: ${score} av ${s.results.size} poäng.`, `/simul/${s.id}`);
    }
    broadcastAll({ t: 'simul', id: s.id });
  }

  // ======================================================================
  // Studier: egna anteckningar med kapitel, varianter, kommentarer och pilar.
  // ======================================================================
  const st = {
    insert: mirrored('INSERT INTO studies (id, owner_id, owner_name, title, data, public, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    update: mirrored('UPDATE studies SET title = ?, data = ?, public = ?, updated_at = ? WHERE id = ?'),
    remove: mirrored('DELETE FROM studies WHERE id = ?'),
    get: one('SELECT * FROM studies WHERE id = ?'),
    mine: one('SELECT id, title, public, updated_at, owner_name FROM studies WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100'),
    pub: one('SELECT id, title, public, updated_at, owner_name FROM studies WHERE public = 1 ORDER BY updated_at DESC LIMIT 40'),
    count: one('SELECT COUNT(*) AS c FROM studies WHERE owner_id = ?'),
  };
  const validStudy = (data) => {
    try {
      const d = typeof data === 'string' ? JSON.parse(data) : data;
      if (!d || !Array.isArray(d.chapters) || !d.chapters.length || d.chapters.length > 64) return null;
      const s = JSON.stringify(d);
      return s.length <= 400000 ? s : null;
    } catch { return null; }
  };
  app.get('/api/studies', (req, res) => res.json({ mine: req.user ? st.mine.all(req.user.id) : [], public: st.pub.all() }));
  app.get('/api/studies/:id', (req, res) => {
    const s = st.get.get(String(req.params.id));
    if (!s || (!s.public && s.owner_id !== req.user?.id)) return res.status(404).json({ error: 'Studien finns inte eller är privat.' });
    res.json({ study: { ...s, data: JSON.parse(s.data) }, owner: s.owner_id === req.user?.id });
  });
  app.post('/api/studies', (req, res) => {
    if (!needUser(req, res)) return;
    if (st.count.get(req.user.id).c >= 200) return res.status(400).json({ error: 'Du har redan 200 studier.' });
    const title = clean(req.body?.title, 60) || 'Ny studie';
    const data = validStudy(req.body?.data || { chapters: [{ name: 'Kapitel 1', fen: null, tree: { children: [] } }] });
    if (!data) return res.status(400).json({ error: 'Studien kunde inte sparas.' });
    const id = newId(), now = Date.now();
    st.insert.run(id, req.user.id, req.user.username, title, data, req.body?.public ? 1 : 0, now, now);
    res.json({ id });
  });
  app.post('/api/studies/:id', (req, res) => {
    if (!needUser(req, res)) return;
    const s = st.get.get(String(req.params.id));
    if (!s || s.owner_id !== req.user.id) return res.status(404).json({ error: 'Studien finns inte.' });
    if (req.body?.delete) { st.remove.run(s.id); return res.json({ ok: true }); }
    const data = req.body?.data ? validStudy(req.body.data) : s.data;
    if (!data) return res.status(400).json({ error: 'Studien är för stor eller felaktig.' });
    st.update.run(clean(req.body?.title, 60) || s.title, data, req.body?.public == null ? s.public : req.body.public ? 1 : 0, Date.now(), s.id);
    res.json({ ok: true });
  });

  // ======================================================================
  // Veckoligor: rankade partier ger poäng (2 för vinst, 1 för remi). Varje vecka flyttas de tre bästa i varje
  // grupp upp en division och de tre sämsta ned.
  // ======================================================================
  const TIERS = ['Brons', 'Silver', 'Guld', 'Platina', 'Diamant', 'Mästare'];
  const GROUP_SIZE = 20, MOVE = 3;
  const weekStart = (ts = Date.now()) => { const d = new Date(ts), day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); };
  const weekKey = (ts = Date.now()) => new Date(weekStart(ts)).toISOString().slice(0, 10);
  const lg = {
    tier: one('SELECT tier FROM league_tier WHERE user_id = ?'),
    setTier: mirrored('INSERT INTO league_tier (user_id, tier) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET tier = ?2'),
    member: one('SELECT * FROM league WHERE week = ? AND user_id = ?'),
    groupSizes: one('SELECT grp, COUNT(*) AS n FROM league WHERE week = ? AND tier = ? GROUP BY grp ORDER BY grp'),
    join: mirrored('INSERT OR IGNORE INTO league (week, user_id, tier, grp, points, games) VALUES (?, ?, ?, ?, 0, 0)'),
    score: mirrored('UPDATE league SET points = points + ?, games = games + 1 WHERE week = ? AND user_id = ?'),
    group: one('SELECT l.user_id, l.points, l.games, u.username, u.country FROM league l JOIN users u ON u.id = l.user_id WHERE l.week = ? AND l.tier = ? AND l.grp = ? ORDER BY l.points DESC, l.games ASC, u.username'),
    weekTiers: one('SELECT DISTINCT tier, grp FROM league WHERE week = ?'),
    pastWeeks: one('SELECT DISTINCT week FROM league WHERE week < ? ORDER BY week'),
  };
  const done = (id) => !!one('SELECT 1 AS x FROM migrations WHERE id = ?').get(id);
  const markDone = mirrored('INSERT OR IGNORE INTO migrations (id, ran_at) VALUES (?, ?)');
  function leagueMember(uid) {
    const week = weekKey();
    let m = lg.member.get(week, uid);
    if (m) return m;
    const tier = lg.tier.get(uid)?.tier ?? 0;
    const sizes = lg.groupSizes.all(week, tier);
    const open = sizes.find((s) => s.n < GROUP_SIZE);
    lg.join.run(week, uid, tier, open ? open.grp : sizes.length);
    return lg.member.get(week, uid);
  }
  function leagueGame(uid, score) {
    const m = leagueMember(uid);
    lg.score.run(score === 1 ? 2 : score === 0.5 ? 1 : 0, m.week, uid);
  }
  // Veckans slut: flytta upp och ned. Körs en gång per vecka (markeras i tabellen migrations).
  function settleLeagues() {
    for (const { week } of lg.pastWeeks.all(weekKey())) {
      const id = `league-${week}`;
      if (done(id)) continue;
      for (const { tier, grp } of lg.weekTiers.all(week)) {
        const rows = lg.group.all(week, tier, grp).filter((r) => r.games > 0);
        rows.forEach((r, i) => {
          let next = tier;
          if (i < MOVE && r.points > 0 && tier < TIERS.length - 1) next = tier + 1;
          else if (rows.length >= 2 * MOVE + 1 && i >= rows.length - MOVE && tier > 0) next = tier - 1;
          if (i === 0 && r.points > 0) features.award(r.user_id, 'league_win');
          if (next !== tier) {
            lg.setTier.run(r.user_id, next);
            notify(r.user_id, 'league', next > tier ? `Du flyttas upp till ${TIERS[next]}ligan!` : `Du flyttas ned till ${TIERS[next]}ligan.`, '/league');
            if (next > tier) features.award(r.user_id, 'league_up');
            if (next === TIERS.length - 1) features.award(r.user_id, 'league_master');
          }
        });
      }
      markDone.run(id, Date.now());
    }
  }
  app.get('/api/league', (req, res) => {
    const week = weekKey(), endsAt = weekStart() + 7 * DAY;
    if (!req.user) return res.json({ tiers: TIERS, endsAt, week, me: null });
    const m = lg.member.get(week, req.user.id);
    const tier = m ? m.tier : lg.tier.get(req.user.id)?.tier ?? 0;
    res.json({ tiers: TIERS, endsAt, week, move: MOVE, me: { tier, name: TIERS[tier], joined: !!m },
      group: m ? lg.group.all(week, m.tier, m.grp).map((r, i) => ({ rank: i + 1, username: r.username, country: r.country, points: r.points, games: r.games, me: r.user_id === req.user.id })) : [] });
  });

  // ======================================================================
  // Dagliga och månatliga utmaningar. Belöning: stjärnor (och en prestation för månadens utmaningar).
  // ======================================================================
  const cq = {
    games: one(`SELECT COUNT(*) AS n,
      SUM(CASE WHEN (white_id = ?1 AND result = '1-0') OR (black_id = ?1 AND result = '0-1') THEN 1 ELSE 0 END) AS wins,
      SUM(CASE WHEN black_id = ?1 AND result = '0-1' THEN 1 ELSE 0 END) AS black_wins,
      SUM(CASE WHEN ((white_id = ?1 AND result = '1-0') OR (black_id = ?1 AND result = '0-1')) AND reason = 'checkmate' THEN 1 ELSE 0 END) AS mates,
      SUM(CASE WHEN ((white_id = ?1 AND result = '1-0') OR (black_id = ?1 AND result = '0-1')) AND CAST(tc AS INTEGER) BETWEEN 3 AND 9 THEN 1 ELSE 0 END) AS blitz_wins,
      SUM(CASE WHEN variant IS NOT NULL AND variant != '960' THEN 1 ELSE 0 END) AS variants,
      SUM(CASE WHEN tournament_id IS NOT NULL THEN 1 ELSE 0 END) AS tgames,
      SUM(CASE WHEN (white_id = ?1 AND white_acc >= 80) OR (black_id = ?1 AND black_acc >= 80) THEN 1 ELSE 0 END) AS acc80
      FROM games WHERE (white_id = ?1 OR black_id = ?1) AND created_at >= ?2 AND created_at < ?3 AND (rated = 1 OR (variant IS NOT NULL AND variant != '960'))`),
    puzzles: one('SELECT COUNT(*) AS n FROM puzzle_log WHERE user_id = ? AND solved = 1 AND created_at >= ? AND created_at < ?'),
    claimed: one('SELECT 1 AS x FROM challenge_claims WHERE user_id = ? AND key = ?'),
    claim: mirrored('INSERT OR IGNORE INTO challenge_claims (user_id, key, created_at) VALUES (?, ?, ?)'),
    stars: mirrored('UPDATE users SET stars = stars + ? WHERE id = ?'),
    logPuzzle: mirrored('INSERT INTO puzzle_log (user_id, solved, created_at) VALUES (?, ?, ?)'),
  };
  const DAILY = [
    ['play', 3, 'Spela {n} rankade partier'], ['wins', 2, 'Vinn {n} rankade partier'], ['puzzles', 5, 'Lös {n} schackproblem'],
    ['black_wins', 1, 'Vinn ett parti med svart'], ['mates', 1, 'Vinn ett parti på schackmatt'], ['blitz_wins', 1, 'Vinn ett blixtparti'],
    ['variants', 1, 'Spela ett parti i en schackvariant'], ['puzzles', 10, 'Lös {n} schackproblem'], ['acc80', 1, 'Spela ett parti med minst 80 i träffsäkerhet'],
    ['play', 5, 'Spela {n} rankade partier'], ['tgames', 2, 'Spela {n} turneringspartier'],
  ];
  const MONTHLY = [
    ['play', 50, 'Spela {n} rankade partier'], ['wins', 25, 'Vinn {n} rankade partier'], ['puzzles', 150, 'Lös {n} schackproblem'],
    ['black_wins', 10, 'Vinn {n} partier med svart'], ['mates', 10, 'Vinn {n} partier på schackmatt'], ['tgames', 20, 'Spela {n} turneringspartier'],
    ['variants', 15, 'Spela {n} partier i schackvarianter'], ['acc80', 10, 'Spela {n} partier med minst 80 i träffsäkerhet'],
  ];
  const hash = (s) => { let x = 2166136261; for (const ch of s) x = Math.imul(x ^ ch.charCodeAt(0), 16777619); return x >>> 0; };
  const pick = (pool, seed, n) => { const out = [], used = new Set(); for (let i = 0; out.length < n && i < 50; i++) { const k = hash(seed + i) % pool.length; if (!used.has(pool[k][0])) { used.add(pool[k][0]); out.push(pool[k]); } } return out; };
  const dayRange = (ts = Date.now()) => { const d = new Date(ts); const s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); return [s, s + DAY, new Date(s).toISOString().slice(0, 10)]; };
  const monthRange = (ts = Date.now()) => { const d = new Date(ts); return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), new Date(ts).toISOString().slice(0, 7)]; };
  function challengesFor(uid, grant = true) {
    const out = [];
    for (const [kind, pool, count, reward, [from, to, key]] of [['daily', DAILY, 3, 1, dayRange()], ['monthly', MONTHLY, 3, 10, monthRange()]]) {
      const g = cq.games.get(uid, from, to) || {}, pz = cq.puzzles.get(uid, from, to).n;
      const value = (m) => (m === 'puzzles' ? pz : m === 'play' ? g.n : g[m]) || 0;
      for (const [metric, n, text] of pick(pool, `${kind}:${key}`, count)) {
        const id = `${kind}:${key}:${metric}:${n}`, progress = Math.min(n, value(metric));
        let claimed = !!cq.claimed.get(uid, id);
        if (grant && !claimed && progress >= n) {
          cq.claim.run(uid, id, Date.now());
          cq.stars.run(reward, uid);
          claimed = true;
          notify(uid, 'challenge', `Utmaning klarad: ${text.replace('{n}', n)} (+${reward} stjärnor)`, '/challenges');
          const stars = q.userById.get(uid)?.stars || 0;
          if (stars >= 10) features.award(uid, 'stars_10');
          if (stars >= 100) features.award(uid, 'stars_100');
          if (kind === 'monthly') features.award(uid, 'monthly_challenge');
        }
        out.push({ id, kind, text: text.replace('{n}', n), n, progress, done: progress >= n, reward, endsAt: to });
      }
    }
    return out;
  }
  app.get('/api/challenges', (req, res) => {
    if (!needUser(req, res)) return;
    res.json({ challenges: challengesFor(req.user.id), stars: q.userById.get(req.user.id).stars || 0 });
  });

  // ======================================================================
  // Klubbligan: lagmatcher under en månad ger poäng (2 för vinst, 1 för oavgjort).
  // ======================================================================
  const cl = {
    result: mirrored('INSERT OR REPLACE INTO club_match_results (tournament_id, club_a, club_b, name_a, name_b, score_a, score_b, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    month: one('SELECT * FROM club_match_results WHERE finished_at >= ? AND finished_at < ? ORDER BY finished_at DESC'),
    champ: mirrored('INSERT OR IGNORE INTO club_league_champions (month, club_id, name, points) VALUES (?, ?, ?, ?)'),
    champs: one('SELECT * FROM club_league_champions ORDER BY month DESC LIMIT 24'),
    club: one('SELECT * FROM clubs WHERE id = ?'),
    members: one('SELECT user_id FROM club_members WHERE club_id = ?'),
  };
  function clubTable(from, to) {
    const t = new Map();
    const row = (id, name) => { if (!t.has(id)) t.set(id, { id, name: cl.club.get(id)?.name || name, played: 0, won: 0, drawn: 0, lost: 0, points: 0, boards: 0 }); return t.get(id); };
    const matches = cl.month.all(from, to);
    for (const m of matches) {
      const a = row(m.club_a, m.name_a), b = row(m.club_b, m.name_b);
      a.played++; b.played++; a.boards += m.score_a; b.boards += m.score_b;
      if (m.score_a > m.score_b) { a.won++; b.lost++; a.points += 2; } else if (m.score_b > m.score_a) { b.won++; a.lost++; b.points += 2; } else { a.drawn++; b.drawn++; a.points++; b.points++; }
    }
    return { table: [...t.values()].sort((x, y) => y.points - x.points || y.boards - x.boards), matches };
  }
  function settleClubLeague() {
    const [from] = monthRange(), prev = new Date(from - 1);
    const [pf, pt, key] = monthRange(prev.getTime());
    if (done(`clubleague-${key}`)) return;
    const { table } = clubTable(pf, pt);
    if (table[0]?.points > 0) {
      cl.champ.run(key, table[0].id, table[0].name, table[0].points);
      for (const m of cl.members.all(table[0].id)) { notify(m.user_id, 'club', `${table[0].name} vann klubbligan ${key}!`, '/clubleague'); features.award(m.user_id, 'club_league'); }
    }
    markDone.run(`clubleague-${key}`, Date.now());
  }
  app.get('/api/clubleague', (req, res) => {
    const [from, to, key] = monthRange();
    res.json({ month: key, endsAt: to, ...clubTable(from, to), champions: cl.champs.all() });
  });

  // ======================================================================
  // Veckofinal: topp åtta i veckoturneringen kvalificerar sig till en schweizerturnering dagen efter.
  // ======================================================================
  const fq = {
    add: mirrored('INSERT OR IGNORE INTO final_players (tournament_id, user_id) VALUES (?, ?)'),
    is: one('SELECT 1 AS x FROM final_players WHERE tournament_id = ? AND user_id = ?'),
    mark: mirrored('UPDATE tournaments SET final = 1, format = ?, rounds = ? WHERE id = ?'),
    current: one("SELECT * FROM tournaments WHERE final = 1 ORDER BY starts_at DESC LIMIT 1"),
    players: one('SELECT u.username FROM final_players f JOIN users u ON u.id = f.user_id WHERE f.tournament_id = ?'),
  };
  const qualified = (tid, uid) => !!fq.is.get(tid, uid);
  function tournamentFinished(t, players) {
    if (!t) return;
    if (t.club_a) { // lagmatch: spara resultatet till klubbligan
      const s = ctx.features2Match?.(t, players);
      const score = (cid) => players.reduce((a, p) => a + (clubIdOf(p.id) === cid ? p.score : 0), 0);
      cl.result.run(t.id, t.club_a, t.club_b, cl.club.get(t.club_a)?.name || '?', cl.club.get(t.club_b)?.name || '?', s?.a.score ?? score(t.club_a), s?.b.score ?? score(t.club_b), Date.now());
    }
    if (t.weekly) {
      const top = players.filter((p) => p.games > 0).slice(0, 8);
      if (top.length < 2) return;
      const starts = Date.now() + DAY, id = 'f' + newId();
      q.tInsert.run(id, `Veckofinal: ${t.name.replace(/^Veckoturnering /, '')}`, '5+3', 45, 0, 'Schack Online', starts, starts + 45 * 60000, Date.now());
      fq.mark.run('swiss', 3, id);
      for (const p of top) {
        fq.add.run(id, p.id);
        q.tJoin.run(id, p.id);
        notify(p.id, 'tournament', 'Du har kvalificerat dig till veckofinalen i morgon!', `/tournament/${id}`);
        features.award(p.id, 'finalist');
      }
      ctx.scheduleTournament(q.tById.get(id));
      broadcastAll({ t: 'tournament', id });
    }
    if (t.final) {
      const winner = players.find((p) => p.games > 0);
      if (winner) {
        features.award(winner.id, 'final_win');
        broadcastAll({ t: 'notice', text: `${winner.username} vann ${t.name}!` });
      }
    }
  }
  const clubIdOf = (uid) => one('SELECT club_id FROM club_members WHERE user_id = ?').get(uid)?.club_id || null;
  app.get('/api/final', (req, res) => {
    const t = fq.current.get();
    res.json({ tournament: t || null, players: t ? fq.players.all(t.id).map((p) => p.username) : [] });
  });

  // ======================================================================
  // Forum
  // ======================================================================
  const CATS = {
    allmant: ['Allmänt', 'Prata om allt som har med schack att göra.'],
    oppningar: ['Öppningar', 'Teori, fällor och favoritvarianter.'],
    partier: ['Visa ditt parti', 'Dela ett parti och få kommentarer.'],
    hjalp: ['Hjälp och frågor', 'Nybörjarfrågor och regler.'],
    klubbar: ['Klubbar och lag', 'Hitta en klubb eller utmana andra lag.'],
    sajten: ['Om sajten', 'Förslag, buggar och nyheter.'],
  };
  const fo = {
    catStats: one('SELECT cat, COUNT(*) AS threads, SUM(posts) AS posts, MAX(last_at) AS last FROM forum_threads GROUP BY cat'),
    threads: one('SELECT * FROM forum_threads WHERE cat = ? ORDER BY pinned DESC, last_at DESC LIMIT 30 OFFSET ?'),
    recent: one('SELECT * FROM forum_threads ORDER BY last_at DESC LIMIT 8'),
    thread: one('SELECT * FROM forum_threads WHERE id = ?'),
    posts: one('SELECT * FROM forum_posts WHERE thread_id = ? ORDER BY created_at LIMIT 500'),
    post: one('SELECT * FROM forum_posts WHERE id = ?'),
    newThread: mirrored('INSERT INTO forum_threads (id, cat, title, user_id, username, created_at, last_at, posts) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'),
    newPost: mirrored('INSERT INTO forum_posts (id, thread_id, user_id, username, text, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    bump: mirrored('UPDATE forum_threads SET last_at = ?, posts = posts + 1 WHERE id = ?'),
    delPost: mirrored('DELETE FROM forum_posts WHERE id = ?'),
    dec: mirrored('UPDATE forum_threads SET posts = posts - 1 WHERE id = ?'),
    delThread: mirrored('DELETE FROM forum_threads WHERE id = ?'),
    delThreadPosts: mirrored('DELETE FROM forum_posts WHERE thread_id = ?'),
    flag: mirrored('UPDATE forum_threads SET pinned = ?, locked = ? WHERE id = ?'),
    participants: one('SELECT DISTINCT user_id FROM forum_posts WHERE thread_id = ?'),
  };
  app.get('/api/forum', (req, res) => {
    const stats = new Map(fo.catStats.all().map((s) => [s.cat, s]));
    res.json({ cats: Object.entries(CATS).map(([id, [name, desc]]) => ({ id, name, desc, threads: stats.get(id)?.threads || 0, posts: stats.get(id)?.posts || 0, last: stats.get(id)?.last || null })), recent: fo.recent.all() });
  });
  app.get('/api/forum/c/:cat', (req, res) => {
    const cat = String(req.params.cat);
    if (!CATS[cat]) return res.status(404).json({ error: 'Kategorin finns inte.' });
    res.json({ cat: { id: cat, name: CATS[cat][0], desc: CATS[cat][1] }, threads: fo.threads.all(cat, Math.max(0, Number(req.query.page) || 0) * 30) });
  });
  app.post('/api/forum/c/:cat', (req, res) => {
    if (!needUser(req, res)) return;
    const cat = String(req.params.cat), title = clean(req.body?.title, 100), text = clean(req.body?.text, 5000);
    if (!CATS[cat]) return res.status(404).json({ error: 'Kategorin finns inte.' });
    if (title.length < 4) return res.status(400).json({ error: 'Rubriken måste vara minst fyra tecken.' });
    if (text.length < 2) return res.status(400).json({ error: 'Skriv något i inlägget.' });
    if (limited(req.user.id, 'thread', 3)) return res.status(429).json({ error: 'Vänta en stund innan du startar en ny tråd.' });
    const id = newId(), now = Date.now();
    fo.newThread.run(id, cat, title, req.user.id, req.user.username, now, now);
    fo.newPost.run(newId(), id, req.user.id, req.user.username, text, now);
    res.json({ id });
  });
  app.get('/api/forum/t/:id', (req, res) => {
    const t = fo.thread.get(String(req.params.id));
    if (!t) return res.status(404).json({ error: 'Tråden finns inte.' });
    res.json({ thread: { ...t, catName: CATS[t.cat]?.[0] }, posts: fo.posts.all(t.id), admin: isAdmin(req) });
  });
  app.post('/api/forum/t/:id', (req, res) => {
    if (!needUser(req, res)) return;
    const t = fo.thread.get(String(req.params.id)), text = clean(req.body?.text, 5000);
    if (!t) return res.status(404).json({ error: 'Tråden finns inte.' });
    if (t.locked && !isAdmin(req)) return res.status(400).json({ error: 'Tråden är låst.' });
    if (text.length < 2) return res.status(400).json({ error: 'Skriv något i inlägget.' });
    if (limited(req.user.id, 'post', 8)) return res.status(429).json({ error: 'Du skriver väldigt snabbt. Vänta en stund.' });
    const now = Date.now();
    fo.newPost.run(newId(), t.id, req.user.id, req.user.username, text, now);
    fo.bump.run(now, t.id);
    for (const p of fo.participants.all(t.id)) if (p.user_id && p.user_id !== req.user.id) notify(p.user_id, 'forum', `${req.user.username} svarade i tråden "${t.title}"`, `/forum/t/${t.id}`);
    res.json({ ok: true });
  });
  app.post('/api/forum/mod/:action', (req, res) => {
    if (!needUser(req, res)) return;
    const a = req.params.action;
    if (a === 'deletepost') {
      const p = fo.post.get(String(req.body?.id || ''));
      if (!p) return res.status(404).json({ error: 'Inlägget finns inte.' });
      if (p.user_id !== req.user.id && !isAdmin(req)) return res.status(403).json({ error: 'Du kan bara ta bort dina egna inlägg.' });
      fo.delPost.run(p.id); fo.dec.run(p.thread_id);
      return res.json({ ok: true });
    }
    const t = fo.thread.get(String(req.body?.id || ''));
    if (!t) return res.status(404).json({ error: 'Tråden finns inte.' });
    if (a === 'deletethread') {
      if (t.user_id !== req.user.id && !isAdmin(req)) return res.status(403).json({ error: 'Du kan bara ta bort dina egna trådar.' });
      fo.delThreadPosts.run(t.id); fo.delThread.run(t.id);
      return res.json({ ok: true });
    }
    if (!isAdmin(req)) return res.status(403).json({ error: 'Bara administratörer.' });
    if (a === 'pin') fo.flag.run(t.pinned ? 0 : 1, t.locked, t.id);
    else if (a === 'lock') fo.flag.run(t.pinned, t.locked ? 0 : 1, t.id);
    else return res.status(404).json({ error: 'Okänd åtgärd.' });
    res.json({ ok: true });
  });

  // ======================================================================
  // Bloggar: spelare skriver om sina partier.
  // ======================================================================
  const bl = {
    insert: mirrored('INSERT INTO blog_posts (id, user_id, username, title, body, game_id, created_at, likes) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'),
    list: one('SELECT id, user_id, username, title, substr(body, 1, 280) AS excerpt, game_id, created_at, likes, (SELECT COUNT(*) FROM blog_comments c WHERE c.post_id = blog_posts.id) AS comments FROM blog_posts ORDER BY created_at DESC LIMIT 40'),
    byUser: one('SELECT id, user_id, username, title, substr(body, 1, 280) AS excerpt, game_id, created_at, likes, (SELECT COUNT(*) FROM blog_comments c WHERE c.post_id = blog_posts.id) AS comments FROM blog_posts WHERE username = ? ORDER BY created_at DESC LIMIT 40'),
    get: one('SELECT * FROM blog_posts WHERE id = ?'),
    comments: one('SELECT * FROM blog_comments WHERE post_id = ? ORDER BY created_at'),
    comment: mirrored('INSERT INTO blog_comments (id, post_id, user_id, username, text, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    liked: one('SELECT 1 AS x FROM blog_likes WHERE post_id = ? AND user_id = ?'),
    like: mirrored('INSERT OR IGNORE INTO blog_likes (post_id, user_id) VALUES (?, ?)'),
    unlike: mirrored('DELETE FROM blog_likes WHERE post_id = ? AND user_id = ?'),
    count: mirrored('UPDATE blog_posts SET likes = (SELECT COUNT(*) FROM blog_likes WHERE post_id = ?1) WHERE id = ?1'),
    del: mirrored('DELETE FROM blog_posts WHERE id = ?'),
    delComments: mirrored('DELETE FROM blog_comments WHERE post_id = ?'),
  };
  app.get('/api/blog', (req, res) => res.json({ posts: req.query.user ? bl.byUser.all(String(req.query.user)) : bl.list.all() }));
  app.get('/api/blog/:id', (req, res) => {
    const p = bl.get.get(String(req.params.id));
    if (!p) return res.status(404).json({ error: 'Inlägget finns inte.' });
    const game = p.game_id ? q.gameById.get(p.game_id) : null;
    res.json({ post: p, comments: bl.comments.all(p.id), liked: !!(req.user && bl.liked.get(p.id, req.user.id)), mine: req.user?.id === p.user_id, admin: isAdmin(req),
      game: game && { id: game.id, white: game.white_name, black: game.black_name, result: game.result, moves: game.moves, variant: game.variant, startFen: game.start_fen } });
  });
  app.post('/api/blog', (req, res) => {
    if (!needUser(req, res)) return;
    const title = clean(req.body?.title, 120), body = clean(req.body?.body, 20000);
    let gameId = clean(req.body?.gameId, 80).replace(/^.*\/review\//, '').replace(/[^\w-]/g, '');
    if (title.length < 4) return res.status(400).json({ error: 'Rubriken måste vara minst fyra tecken.' });
    if (body.length < 20) return res.status(400).json({ error: 'Skriv minst ett par meningar.' });
    if (gameId && !q.gameById.get(gameId)) return res.status(400).json({ error: 'Partiet finns inte. Klistra in länken till partiets analyssida.' });
    if (limited(req.user.id, 'blog', 2)) return res.status(429).json({ error: 'Vänta en stund innan du publicerar igen.' });
    const id = newId();
    bl.insert.run(id, req.user.id, req.user.username, title, body, gameId || null, Date.now());
    for (const f of followersOf(req.user.id)) notify(f, 'blog', `${req.user.username} skrev ett nytt blogginlägg: ${title}`, `/blog/${id}`);
    res.json({ id });
  });
  app.post('/api/blog/:id/:action', (req, res) => {
    if (!needUser(req, res)) return;
    const p = bl.get.get(String(req.params.id)), a = req.params.action;
    if (!p) return res.status(404).json({ error: 'Inlägget finns inte.' });
    if (a === 'comment') {
      const text = clean(req.body?.text, 2000);
      if (text.length < 2) return res.status(400).json({ error: 'Skriv en kommentar.' });
      if (limited(req.user.id, 'comment', 6)) return res.status(429).json({ error: 'Vänta en stund.' });
      bl.comment.run(newId(), p.id, req.user.id, req.user.username, text, Date.now());
      if (p.user_id !== req.user.id) notify(p.user_id, 'blog', `${req.user.username} kommenterade "${p.title}"`, `/blog/${p.id}`);
    } else if (a === 'like') {
      if (bl.liked.get(p.id, req.user.id)) bl.unlike.run(p.id, req.user.id); else bl.like.run(p.id, req.user.id);
      bl.count.run(p.id);
    } else if (a === 'delete') {
      if (p.user_id !== req.user.id && !isAdmin(req)) return res.status(403).json({ error: 'Du kan bara ta bort dina egna inlägg.' });
      bl.delComments.run(p.id); bl.del.run(p.id);
    } else return res.status(404).json({ error: 'Okänd åtgärd.' });
    res.json({ ok: true });
  });

  // ======================================================================
  // Följa spelare: avisering när någon man följer börjar spela.
  // ======================================================================
  const fl = {
    add: mirrored('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)'),
    del: mirrored('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?'),
    is: one('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ?'),
    followers: one('SELECT follower_id FROM follows WHERE followee_id = ?'),
    following: one('SELECT u.id, u.username, u.country, u.rating, u.games FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? ORDER BY u.username'),
    nFollowers: one('SELECT COUNT(*) AS c FROM follows WHERE followee_id = ?'),
  };
  const followersOf = (uid) => fl.followers.all(uid).map((r) => r.follower_id);
  app.post('/api/follow/:username', (req, res) => {
    if (!needUser(req, res)) return;
    const u = q.userByName.get(String(req.params.username));
    if (!u || u.id === req.user.id) return res.status(400).json({ error: 'Du kan inte följa den spelaren.' });
    const on = !fl.is.get(req.user.id, u.id);
    if (on) { fl.add.run(req.user.id, u.id, Date.now()); notify(u.id, 'friend', `${req.user.username} följer dig nu.`, `/profile/${encodeURIComponent(req.user.username)}`); }
    else fl.del.run(req.user.id, u.id);
    res.json({ following: on, followers: fl.nFollowers.get(u.id).c });
  });
  app.get('/api/following', (req, res) => {
    if (!needUser(req, res)) return;
    res.json({ players: fl.following.all(req.user.id).map((u) => ({ username: u.username, country: u.country, online: sockets.has(u.id), gameId: [...gamesOf(u.id).keys()][0] || null })) });
  });
  const lastPing = new Map();
  function onGameStart(g) {
    for (const p of [g.white, g.black]) {
      if (Date.now() - (lastPing.get(p.id) || 0) < 20 * 60000) continue; // högst en avisering per spelare och 20 minuter
      lastPing.set(p.id, Date.now());
      const other = p === g.white ? g.black : g.white;
      for (const f of followersOf(p.id)) if (f !== other.id) notify(f, 'follow', `${p.name} spelar nu mot ${other.name} (${g.tc}).`, `/watch/${g.id}`);
    }
  }

  // ======================================================================
  // Partiöversikt efter ett parti: träffsäkerhet, största misstaget och bästa draget för var och en.
  // ======================================================================
  app.get('/api/games/:id/summary', async (req, res) => {
    const g = q.gameById.get(String(req.params.id));
    if (!g) return res.status(404).json({ error: 'Partiet finns inte.' });
    if (!g.analysis) return res.json({ ready: false, queued: g.rated === 1 && g.moves.split(' ').length >= 16 });
    const { wp, best } = JSON.parse(g.analysis);
    const { Chess } = ctx;
    const c = new Chess(), sans = g.moves.split(' '), moves = [];
    for (const s of sans) { try { moves.push(c.move(s)); } catch { break; } }
    const sanOf = (fen, uci) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return null; } };
    const side = (color) => {
      let worst = null, top = null;
      moves.forEach((m, k) => {
        if (m.color !== color || k + 1 >= wp.length) return;
        const mine = (x) => (color === 'w' ? x : 100 - x);
        const loss = mine(wp[k]) - mine(wp[k + 1]);
        const isBest = best[k] === m.from + m.to + (m.promotion || '');
        if (!worst || loss > worst.loss) worst = { ply: k, san: m.san, loss, best: best[k] && !isBest ? sanOf(m.before, best[k]) : null };
        const gain = mine(wp[k + 1]) - mine(k > 0 ? wp[k - 1] : wp[k]);
        if (isBest && k >= 6 && (!top || gain > top.gain)) top = { ply: k, san: m.san, gain };
      });
      return { acc: color === 'w' ? g.white_acc : g.black_acc, worst: worst && worst.loss >= 8 ? { ...worst, loss: Math.round(worst.loss) } : null, best: top && top.gain >= 5 ? { ...top, gain: Math.round(top.gain) } : null };
    };
    res.json({ ready: true, w: side('w'), b: side('b') });
  });

  // ======================================================================
  // Fuskanalys: jämför spelarnas drag med motorn över många partier.
  // ======================================================================
  const ch = {
    recent: one(`SELECT white_id, black_id, white_acc, black_acc, t1_w, t1_b, result, white_rating, black_rating, created_at FROM games
      WHERE rated = 1 AND quality IS NOT NULL AND (white_id = ?1 OR black_id = ?1) ORDER BY created_at DESC LIMIT 25`),
    active: one('SELECT DISTINCT white_id AS id FROM games WHERE rated = 1 AND quality IS NOT NULL AND created_at > ?1 UNION SELECT DISTINCT black_id FROM games WHERE rated = 1 AND quality IS NOT NULL AND created_at > ?1'),
    flag: mirrored('INSERT OR REPLACE INTO flags (user_id, username, reason, created_at) VALUES (?, ?, ?, ?)'),
  };
  function cheatStats(uid) {
    const rows = ch.recent.all(uid);
    if (!rows.length) return null;
    const mine = rows.map((r) => (r.white_id === uid ? { acc: r.white_acc, t1: r.t1_w, won: r.result === '1-0', opp: r.black_rating, me: r.white_rating } : { acc: r.black_acc, t1: r.t1_b, won: r.result === '0-1', opp: r.white_rating, me: r.black_rating }));
    const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
    const accs = mine.map((m) => m.acc).filter((x) => x != null), t1s = mine.map((m) => m.t1).filter((x) => x != null);
    const u = q.userById.get(uid);
    const s = {
      username: u?.username, games: mine.length, avgAcc: avg(accs), high: accs.filter((a) => a >= 92).length, t1: avg(t1s),
      upsets: mine.filter((m) => m.won && m.opp - m.me >= 200).length, ageDays: u ? Math.round((Date.now() - u.created_at) / DAY) : null, rating: u?.rating,
    };
    // Poäng 0–100: hög träffsäkerhet, många motordrag och många skrällar ger högre poäng. Bara en signal för en människa att granska.
    let score = 0;
    if (s.avgAcc != null) score += Math.max(0, (s.avgAcc - 80) * 3);
    if (s.t1 != null) score += Math.max(0, (s.t1 - 0.55) * 120);
    score += Math.min(20, (s.high / Math.max(1, accs.length)) * 40) + Math.min(10, s.upsets * 3);
    if (s.ageDays != null && s.ageDays < 14) score *= 1.15;
    s.score = Math.min(100, Math.round(score));
    s.reliable = accs.length >= 5;
    return s;
  }
  function afterQuality(gameId) {
    const g = q.gameById.get(gameId);
    if (!g) return;
    for (const uid of [g.white_id, g.black_id]) {
      if (!uid) continue;
      const s = cheatStats(uid);
      if (s?.reliable && s.score >= 60) ch.flag.run(uid, s.username, `Fuskanalys ${s.score}/100: träffsäkerhet ${s.avgAcc?.toFixed(1)}, motordrag ${s.t1 != null ? Math.round(s.t1 * 100) + ' %' : '–'}, ${s.upsets} skrällar i ${s.games} partier`, Date.now());
    }
  }
  app.get('/api/admin/cheat', (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Bara administratörer.' });
    const ids = ch.active.all(Date.now() - 30 * DAY).map((r) => r.id).filter(Boolean);
    res.json({ players: ids.map(cheatStats).filter((s) => s && s.games >= 3).sort((a, b) => b.score - a.score).slice(0, 50) });
  });

  // ======================================================================
  // Säkerhetskopior: en gång per dygn sparas hela databasen (komprimerad) i en egen tabell i Turso
  // – eller i mappen data/backups när Turso inte används. De sju senaste sparas.
  // ======================================================================
  const BACKUP_KEEP = 7;
  const backupDir = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'backups');
  function dump() {
    const out = { created_at: Date.now(), tables: {} };
    for (const t of TABLES) if (t !== 'sessions') out.tables[t] = db.prepare(`SELECT * FROM ${t}`).all();
    return zlib.gzipSync(JSON.stringify(out));
  }
  async function listBackups() {
    if (remote) {
      await remote.execute('CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL)');
      return (await remote.execute('SELECT id, created_at, size FROM backups ORDER BY created_at DESC')).rows.map((r) => ({ id: r.id, created_at: Number(r.created_at), size: Number(r.size) }));
    }
    if (!fs.existsSync(backupDir)) return [];
    return fs.readdirSync(backupDir).filter((f) => f.endsWith('.json.gz')).map((f) => ({ id: f.replace('.json.gz', ''), created_at: fs.statSync(path.join(backupDir, f)).mtimeMs, size: fs.statSync(path.join(backupDir, f)).size })).sort((a, b) => b.created_at - a.created_at);
  }
  async function makeBackup() {
    const data = dump(), id = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (remote) {
      await remote.execute('CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL)');
      await remote.execute({ sql: 'INSERT OR REPLACE INTO backups (id, created_at, size, data) VALUES (?, ?, ?, ?)', args: [id, Date.now(), data.length, data] });
      const old = (await listBackups()).slice(BACKUP_KEEP);
      for (const b of old) await remote.execute({ sql: 'DELETE FROM backups WHERE id = ?', args: [b.id] });
    } else {
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(path.join(backupDir, id + '.json.gz'), data);
      for (const b of (await listBackups()).slice(BACKUP_KEEP)) fs.rmSync(path.join(backupDir, b.id + '.json.gz'), { force: true });
    }
    console.log(`Säkerhetskopia ${id} sparad (${Math.round(data.length / 1024)} kB).`);
    return { id, size: data.length };
  }
  async function dailyBackup() {
    try {
      const last = (await listBackups())[0];
      if (!last || Date.now() - last.created_at > DAY - 3600000) await makeBackup();
    } catch (e) { console.error('Säkerhetskopian misslyckades:', e.message); }
  }
  app.get('/api/admin/backups', async (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Bara administratörer.' });
    try { res.json({ backups: await listBackups(), where: remote ? 'Turso (tabellen backups)' : 'mappen data/backups' }); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.post('/api/admin/backups', async (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Bara administratörer.' });
    try { res.json(await makeBackup()); } catch (e) { res.status(500).json({ error: e.message }); }
  });
  app.get('/api/admin/backups/:id', async (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Bara administratörer.' });
    const id = String(req.params.id);
    try {
      let data;
      if (id === 'now') data = dump();
      else if (remote) { const r = (await remote.execute({ sql: 'SELECT data FROM backups WHERE id = ?', args: [id] })).rows[0]; data = r && Buffer.from(r.data); }
      else if (/^[\w-]+$/.test(id) && fs.existsSync(path.join(backupDir, id + '.json.gz'))) data = fs.readFileSync(path.join(backupDir, id + '.json.gz'));
      if (!data) return res.status(404).json({ error: 'Säkerhetskopian finns inte.' });
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="schackonline-${id === 'now' ? new Date().toISOString().slice(0, 10) : id}.json.gz"`);
      res.end(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // ======================================================================
  // Krokar från server.js och features.js
  // ======================================================================
  function afterGame(g, info) {
    if (g.simul) simulGameOver(g);
    const standardRated = !info.unrated;
    for (const [uid, score] of [[g.white.id, info.sw], [g.black.id, 1 - info.sw]]) {
      if (standardRated) leagueGame(uid, score);
      challengesFor(uid);
    }
  }
  function onPuzzle(uid, solved) {
    cq.logPuzzle.run(uid, solved ? 1 : 0, Date.now());
    if (solved) challengesFor(uid);
  }
  function boot() {
    const tick = () => { try { settleLeagues(); settleClubLeague(); } catch (e) { console.error('Ligor:', e.message); } dailyBackup(); };
    setTimeout(tick, 30000).unref();
    setInterval(tick, 3600 * 1000).unref();
  }
  function profileExtra(u, viewer) {
    return { stars: u.stars || 0, followers: fl.nFollowers.get(u.id).c, following: !!(viewer && fl.is.get(viewer.id, u.id)), league: TIERS[lg.tier.get(u.id)?.tier ?? 0] };
  }
  return { onGameStart, afterGame, afterQuality, onPuzzle, boot, qualified, tournamentFinished, profileExtra, TIERS, makeBackup };
};
