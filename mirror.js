// Spegelboten: en datormotståndare som lär sig spela som du.
// Den börjar helt blind när du skapar den och lär sig bara av de partier du spelar efter det (online, mot datorn,
// i Chess960 och mot spegelboten själv). Av partierna räknas fram:
//  - en öppningsbok: vilka drag du har spelat i vilka ställningar (de första 30 halvdragen),
//  - en spelstil: hur ofta du slår, schackar, flyttar bönder, vilka pjäser du använder, när du rockerar, om du tar ut damen tidigt,
//  - din träffsäkerhet och rating, så att den spelar på din nivå.
// Själva dragvalet görs i webbläsaren (public/js/mirror.js) med Stockfish plus den här profilen.
module.exports = (ctx) => {
  const { app, db, mirrored, needUser, q, Chess } = ctx;
  const { make960 } = require('./public/js/chess960.js');
  const Chess960 = make960(Chess);
  const mq = {
    get: db.prepare('SELECT * FROM mirror_bots WHERE user_id = ?'),
    create: mirrored('INSERT OR REPLACE INTO mirror_bots (user_id, created_at) VALUES (?, ?)'),
    games: db.prepare(`SELECT id, white_id, black_id, moves, variant, start_fen, white_acc, black_acc, result, reason FROM games
      WHERE (white_id = ?1 OR black_id = ?1) AND created_at >= ?2 AND moves != '' ORDER BY created_at DESC LIMIT 400`),
    count: db.prepare('SELECT COUNT(*) AS c, MAX(created_at) AS last FROM games WHERE (white_id = ?1 OR black_id = ?1) AND created_at >= ?2'),
  };
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
  const cache = new Map(); // user_id -> { stamp, profile }

  function compute(uid, since) {
    const book = new Map();
    const s = { moves: 0, captures: 0, checks: 0, pawns: 0, equalTrades: 0, pieces: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }, games: 0, castled: 0, castleMoves: 0, earlyQueen: 0, accs: [], w: 0, d: 0, l: 0, g960: 0, agreed: 0, agreedMoves: 0, resigned: 0, resignDeficit: 0, playedOut: 0 };
    for (const g of mq.games.all(uid, since)) {
      if (g.variant && g.variant !== '960') continue; // andra varianter har andra regler – lär inte av dem
      const color = g.white_id === uid ? 'w' : 'b';
      let c;
      try { c = g.variant === '960' ? new Chess960(g.start_fen) : new Chess(); } catch { continue; }
      s.games++;
      if (g.variant === '960') s.g960++;
      const won = (g.result === '1-0') === (color === 'w');
      if (g.result === '1/2-1/2') s.d++; else if (won) s.w++; else s.l++;
      const acc = color === 'w' ? g.white_acc : g.black_acc;
      if (acc != null) s.accs.push(acc);
      let castled = false, queenEarly = false;
      const sans = g.moves.split(' ');
      for (let ply = 0; ply < sans.length; ply++) {
        const mine = c.turn() === color, k = mine && ply < 30 ? key(c.fen()) : null;
        let mv;
        try { mv = c.move(sans[ply]); } catch { break; }
        if (!mine) continue;
        if (k) {
          const m = book.get(k) || {};
          m[mv.san] = (m[mv.san] || 0) + 1;
          book.set(k, m);
        }
        s.moves++;
        s.pieces[mv.piece]++;
        if (mv.captured) { s.captures++; if (VAL[mv.captured] === VAL[mv.piece]) s.equalTrades++; }
        if (/[+#]/.test(mv.san)) s.checks++;
        if (mv.piece === 'p') s.pawns++;
        const full = Math.floor(ply / 2) + 1;
        if (!castled && mv.san.startsWith('O-O')) { castled = true; s.castled++; s.castleMoves += full; }
        if (mv.piece === 'q' && full < 8) queenEarly = true;
      }
      if (queenEarly) s.earlyQueen++;
      // Remi och uppgivande: hur ofta, när, och hur mycket material du låg under när du gav upp.
      const lost = g.result !== '1/2-1/2' && !won;
      if (g.result === '1/2-1/2' && g.reason === 'agreement') { s.agreed++; s.agreedMoves += Math.ceil(sans.length / 2); }
      if (lost && g.reason === 'resign') {
        let mat = 0;
        for (const ch of c.fen().split(' ')[0]) { const t = ch.toLowerCase(); if (VAL[t] != null) mat += (ch === t ? -1 : 1) * VAL[t]; }
        s.resigned++;
        s.resignDeficit += Math.max(0, color === 'w' ? -mat : mat);
      }
      if (lost && g.reason === 'checkmate') s.playedOut++;
    }
    const n = Math.max(1, s.moves), games = Math.max(1, s.games);
    const style = {
      moves: s.moves, games: s.games, games960: s.g960,
      capture: s.captures / n, check: s.checks / n, pawn: s.pawns / n, trade: s.captures ? s.equalTrades / s.captures : null,
      pieces: Object.fromEntries(Object.entries(s.pieces).map(([p, x]) => [p, x / n])),
      castle: s.castled / games, castleMove: s.castled ? s.castleMoves / s.castled : null, earlyQueen: s.earlyQueen / games,
      acc: s.accs.length ? s.accs.reduce((a, b) => a + b, 0) / s.accs.length : null, score: { w: s.w, d: s.d, l: s.l },
      // null betyder "vet inte än" – då används normalvärden i webbläsaren.
      drawRate: s.games >= 3 ? s.agreed / s.games : null, drawMove: s.agreed ? s.agreedMoves / s.agreed : null,
      resignRate: s.resigned + s.playedOut >= 2 ? s.resigned / (s.resigned + s.playedOut) : null, resignDeficit: s.resigned ? s.resignDeficit / s.resigned : null,
      agreed: s.agreed, resigned: s.resigned, playedOut: s.playedOut,
    };
    // Bara de 1500 vanligaste ställningarna skickas med, så att profilen hålls liten.
    const entries = [...book.entries()].map(([k, m]) => [k, Object.entries(m).sort((a, b) => b[1] - a[1])])
      .sort((a, b) => b[1].reduce((x, [, c]) => x + c, 0) - a[1].reduce((x, [, c]) => x + c, 0)).slice(0, 1500);
    return { style, book: Object.fromEntries(entries), positions: book.size };
  }

  function profileFor(u) {
    const bot = mq.get.get(u.id);
    if (!bot) return null;
    const { c, last } = mq.count.get(u.id, bot.created_at);
    const stamp = `${bot.created_at}:${c}:${last}`;
    let hit = cache.get(u.id);
    if (!hit || hit.stamp !== stamp) { hit = { stamp, profile: compute(u.id, bot.created_at) }; cache.set(u.id, hit); }
    return { owner: u.username, createdAt: bot.created_at, rating: u.rating, rating960: u.v_960_g > 0 ? u.v_960 : u.rating, ...hit.profile };
  }

  // Alla spelare som har en spegelbot, för spegelbot mot spegelbot.
  const listQ = db.prepare('SELECT u.username, m.created_at FROM mirror_bots m JOIN users u ON u.id = m.user_id WHERE u.banned = 0 ORDER BY u.username COLLATE NOCASE LIMIT 300');
  app.get('/api/mirrors', (req, res) => res.json({ mirrors: listQ.all() }));
  app.get('/api/mirror/:username', (req, res) => {
    const u = q.userByName.get(String(req.params.username));
    if (!u) return res.status(404).json({ error: 'Det finns ingen spelare med det namnet.' });
    res.json({ mirror: profileFor(u) });
  });
  app.post('/api/mirror', (req, res) => {
    if (!needUser(req, res)) return;
    // Skapa – eller börja om från noll. Den lär sig bara av partier som spelas från och med nu.
    mq.create.run(req.user.id, Date.now());
    cache.delete(req.user.id);
    res.json({ mirror: profileFor(q.userById.get(req.user.id)) });
  });
  return { profileFor };
};
