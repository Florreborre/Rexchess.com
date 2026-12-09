// Importera partier (PGN) från andra sajter, och öppningsrepertoaren.
// Repertoaren är en lista med linjer (drag från utgångsställningen) per färg. Servern jämför den med spelarens
// faktiska partier: hur ofta man följer den, var man avviker och vilka öppningar man spelar som inte finns med.
module.exports = (ctx) => {
  const { app, db, mirrored, needUser, q, Chess, crypto, buildPgn } = ctx;
  const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
  const rq = {
    get: db.prepare('SELECT color, data FROM repertoire WHERE user_id = ?'),
    set: mirrored('INSERT INTO repertoire (user_id, color, data, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id, color) DO UPDATE SET data = ?3, updated_at = ?4'),
    games: db.prepare("SELECT id, white_id, black_id, white_name, black_name, moves, created_at FROM games WHERE (white_id = ?1 OR black_id = ?1) AND variant IS NULL AND moves != '' ORDER BY created_at DESC LIMIT 200"),
    insert: mirrored(`INSERT INTO games (id, white_id, black_id, white_name, black_name, white_rating, black_rating, white_diff, black_diff, result, reason, moves, pgn, tc, rated, created_at, tournament_id)
      VALUES (?,?,?,?,?,?,?,0,0,?,?,?,?,?,0,?,NULL)`),
  };

  // ---------- Import ----------
  app.post('/api/games/import', (req, res) => {
    if (!needUser(req, res)) return;
    const pgn = String(req.body?.pgn || '').slice(0, 100000), color = req.body?.color === 'b' ? 'b' : 'w';
    const c = new Chess();
    try { c.loadPgn(pgn); } catch { return res.status(400).json({ error: 'Kunde inte läsa partiet. Kontrollera att det är en giltig PGN.' }); }
    const moves = c.history();
    if (moves.length < 2) return res.status(400).json({ error: 'Partiet har för få drag.' });
    const head = c.getHeaders();
    if (head.FEN && head.FEN !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') return res.status(400).json({ error: 'Bara partier från utgångsställningen kan sparas.' });
    let result = ['1-0', '0-1', '1/2-1/2'].includes(head.Result) ? head.Result : '*', reason = 'imported';
    if (c.isCheckmate()) { result = c.turn() === 'w' ? '0-1' : '1-0'; reason = 'checkmate'; }
    const opp = String((color === 'w' ? head.Black : head.White) || 'Okänd').slice(0, 30);
    const oppRating = Number(color === 'w' ? head.BlackElo : head.WhiteElo) || null, myRating = Number(color === 'w' ? head.WhiteElo : head.BlackElo) || req.user.rating;
    const me = { name: req.user.username, rating: myRating }, them = { name: opp, rating: oppRating };
    const [white, black] = color === 'w' ? [me, them] : [them, me];
    const id = crypto.randomBytes(6).toString('hex');
    const tc = /^\d+\+\d+$/.test(head.TimeControl || '') ? head.TimeControl : null;
    rq.insert.run(id, color === 'w' ? req.user.id : null, color === 'b' ? req.user.id : null, white.name, black.name, white.rating, black.rating, result, reason,
      moves.join(' '), buildPgn(c, white, black, result, tc), tc, Date.now());
    res.json({ id });
  });

  // ---------- Repertoar ----------
  const parse = (data) => { try { const d = JSON.parse(data); return Array.isArray(d) ? d : []; } catch { return []; } };
  // Bygger upp repertoaren: mina drag per ställning, och alla ställningar som ingår.
  function index(lines) {
    const mine = new Map(), positions = new Set();
    for (const line of lines) {
      const c = new Chess();
      positions.add(key(c.fen()));
      for (const san of line) {
        const k = key(c.fen());
        try { c.move(san); } catch { break; }
        positions.add(key(c.fen()));
        if (!mine.has(k)) mine.set(k, new Set());
        mine.get(k).add(san);
      }
    }
    return { mine, positions };
  }
  function stats(uid, color, lines) {
    const out = { games: 0, followed: 0, deviations: [], suggestions: [] };
    const { mine, positions } = index(lines);
    const prefixes = new Map();
    for (const g of rq.games.all(uid)) {
      if ((g.white_id === uid ? 'w' : 'b') !== color) continue;
      out.games++;
      const c = new Chess(), sans = g.moves.split(' ');
      let status = 'outside';
      for (let ply = 0; ply < sans.length && ply < 30; ply++) {
        const k = key(c.fen()), myTurn = c.turn() === color;
        if (myTurn && mine.has(k)) {
          if (mine.get(k).has(sans[ply])) status = 'followed';
          else { status = 'deviated'; if (out.deviations.length < 12) out.deviations.push({ id: g.id, moveNo: Math.floor(ply / 2) + 1, played: sans[ply], expected: [...mine.get(k)], opponent: color === 'w' ? g.black_name : g.white_name, at: g.created_at }); break; }
        } else if (myTurn || !positions.has(k)) break;
        try { c.move(sans[ply]); } catch { break; }
        if (!positions.has(key(c.fen()))) break;
      }
      if (status === 'followed') out.followed++;
      // Förslag: dina första sex halvdrag, om de inte redan finns i repertoaren
      const pre = sans.slice(0, 6);
      if (pre.length === 6) { const s = pre.join(' '); prefixes.set(s, (prefixes.get(s) || 0) + 1); }
    }
    const covered = (line) => { const c = new Chess(); for (const san of line) { if (!positions.has(key(c.fen()))) return false; try { c.move(san); } catch { return false; } } return positions.has(key(c.fen())); };
    out.suggestions = [...prefixes.entries()].filter(([s, n]) => n >= 2 && !covered(s.split(' '))).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s, n]) => ({ line: s.split(' '), games: n }));
    return out;
  }
  app.get('/api/repertoire', (req, res) => {
    if (!needUser(req, res)) return;
    const rows = Object.fromEntries(rq.get.all(req.user.id).map((r) => [r.color, parse(r.data)]));
    const w = rows.w || [], b = rows.b || [];
    res.json({ w, b, stats: { w: stats(req.user.id, 'w', w), b: stats(req.user.id, 'b', b) } });
  });
  app.post('/api/repertoire', (req, res) => {
    if (!needUser(req, res)) return;
    const color = req.body?.color === 'b' ? 'b' : 'w';
    const lines = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 300) : null;
    if (!lines) return res.status(400).json({ error: 'Ogiltig repertoar.' });
    const clean = [];
    for (const line of lines) {
      if (!Array.isArray(line) || !line.length || line.length > 40) continue;
      const c = new Chess(), ok = [];
      for (const san of line) { try { ok.push(c.move(String(san)).san); } catch { break; } }
      if (ok.length) clean.push(ok);
    }
    rq.set.run(req.user.id, color, JSON.stringify(clean), Date.now());
    res.json({ lines: clean });
  });
};
