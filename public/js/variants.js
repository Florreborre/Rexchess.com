// Schackvarianter: crazyhouse, King of the Hill, tre schackar och atomschack.
// Samma fil används i webbläsaren och på servern, därför tar den emot Chess-klassen (chess.js) som argument.
// Klassen har samma gränssnitt som chess.js (fen, turn, moves, move, undo, isCheckmate …) och lägger till
// variantEnd() för vinster som bara finns i varianten, pockets för crazyhouse och checks för tre schackar.

export const VARIANTS = {
  crazyhouse: { name: 'Crazyhouse', desc: 'Pjäser du slår hamnar i din ficka och kan sättas in på brädet som egna i stället för ett drag.' },
  koth: { name: 'King of the Hill', desc: 'Vanligt schack, men du vinner också om din kung når en av de fyra mittrutorna.' },
  '3check': { name: 'Tre schackar', desc: 'Vanligt schack, men den som först ger schack tre gånger vinner.' },
  atomic: { name: 'Atomschack', desc: 'Varje slag exploderar: alla pjäser utom bönder runt rutan försvinner. Spräng kungen för att vinna.' },
};
const FILES = 'abcdefgh';
const HILL = ['d4', 'e4', 'd5', 'e5'];
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Brädet som en karta ruta -> 'wn' osv.
function boardMap(fen) {
  const map = {};
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else { map[FILES[f] + (8 - r)] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase(); f++; }
    }
  });
  return map;
}
function placement(map) {
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let s = '', empty = 0;
    for (const f of FILES) {
      const p = map[f + r];
      if (!p) { empty++; continue; }
      if (empty) { s += empty; empty = 0; }
      s += p[0] === 'w' ? p[1].toUpperCase() : p[1];
    }
    rows.push(s + (empty || ''));
  }
  return rows.join('/');
}
const kingSq = (map, color) => Object.keys(map).find((sq) => map[sq] === color + 'k');
const xy = (sq) => [FILES.indexOf(sq[0]), Number(sq[1]) - 1];
const sqName = (x, y) => (x >= 0 && x < 8 && y >= 0 && y < 8 ? FILES[x] + (y + 1) : null);
// Anfalls rutan `sq` av någon pjäs med färgen `by`? Kungar räknas inte (i atomschack kan kungen inte slå).
function attacked(map, sq, by, withKing = false) {
  const [x, y] = xy(sq);
  const at = (dx, dy) => map[sqName(x + dx, y + dy)];
  const dir = by === 'w' ? -1 : 1;
  if (at(-1, dir) === by + 'p' || at(1, dir) === by + 'p') return true;
  for (const [dx, dy] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) if (at(dx, dy) === by + 'n') return true;
  if (withKing) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && at(dx, dy) === by + 'k') return true;
  const rays = [[[1, 0], [-1, 0], [0, 1], [0, -1]], [[1, 1], [1, -1], [-1, 1], [-1, -1]]];
  for (const [i, set] of rays.entries()) {
    for (const [dx, dy] of set) {
      for (let k = 1; k < 8; k++) {
        const s = sqName(x + dx * k, y + dy * k);
        if (!s) break;
        const p = map[s];
        if (!p) continue;
        if (p[0] === by && (p[1] === 'q' || p[1] === (i === 0 ? 'r' : 'b'))) return true;
        break;
      }
    }
  }
  return false;
}
const adjacent = (a, b) => { const [x1, y1] = xy(a), [x2, y2] = xy(b); return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)) === 1; };

export function makeVariant(Chess, variant) {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  return class VariantChess {
    constructor(startFen) {
      this.variant = variant;
      this.c = new Chess(startFen || START, { skipValidation: true });
      this.hist = [];
      this.stack = [];
      this.pockets = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
      this.promoted = new Set(); // crazyhouse: förvandlade pjäser blir bönder igen när de slås
      this.checks = { w: 0, b: 0 }; // tre schackar: antal givna schackar
      this.ended = null; // { winner, reason } när en variantregel har avgjort partiet
      this.atomicFen = null; // atomschack: ställning där en kung har sprängts (chess.js kan inte ladda den)
      this.reps = new Map();
      this._count();
    }
    _key() { return this.fen().split(' ').slice(0, 4).join(' ') + JSON.stringify(this.pockets) + JSON.stringify(this.checks); }
    _count() { const k = this._key(); this.reps.set(k, (this.reps.get(k) || 0) + 1); }
    _snap() { return { fen: this.c.fen(), pockets: JSON.parse(JSON.stringify(this.pockets)), promoted: new Set(this.promoted), checks: { ...this.checks }, ended: this.ended, atomicFen: this.atomicFen, reps: new Map(this.reps) }; }

    fen() { return this.atomicFen || this.c.fen(); }
    turn() { return this.fen().split(' ')[1]; }
    board() { return this.c.board(); }
    get(sq) { return this.c.get(sq); }
    history(opts) { return opts?.verbose ? [...this.hist] : this.hist.map((m) => m.san); }
    variantEnd() { return this.ended; }

    inCheck() {
      if (this.ended) return false;
      if (variant !== 'atomic') return this.c.inCheck();
      const map = boardMap(this.fen()), me = this.turn(), k = kingSq(map, me), ok = kingSq(map, me === 'w' ? 'b' : 'w');
      return !!k && !!ok && !adjacent(k, ok) && attacked(map, k, me === 'w' ? 'b' : 'w');
    }
    isCheckmate() { return !this.ended && this.inCheck() && this.moves().length === 0; }
    isStalemate() { return !this.ended && !this.inCheck() && this.moves().length === 0; }
    isInsufficientMaterial() {
      if (variant === 'crazyhouse' || variant === 'koth' || variant === 'atomic') return false;
      return this.c.isInsufficientMaterial();
    }
    isThreefoldRepetition() { return (this.reps.get(this._key()) || 0) >= 3; }
    isDraw() {
      if (this.ended) return false;
      const fifty = variant !== 'crazyhouse' && Number(this.fen().split(' ')[4]) >= 100;
      return this.isStalemate() || this.isInsufficientMaterial() || this.isThreefoldRepetition() || fifty;
    }
    isGameOver() { return !!this.ended || this.isCheckmate() || this.isDraw(); }

    // Alla lagliga drag (verbose: objekt med from/to/san …; drop-drag har drop: 'n' och from: null).
    moves(opts = {}) {
      if (this.ended) return opts.verbose ? [] : [];
      let list;
      if (variant === 'atomic') list = this._atomicMoves(opts.square);
      else {
        list = this.c.moves({ square: opts.square, verbose: true });
        if (variant === 'crazyhouse' && !opts.square) list = list.concat(this._drops());
      }
      return opts.verbose ? list : list.map((m) => m.san);
    }
    // Crazyhouse: insättningar från fickan. Bönder får inte sättas på första eller sista raden.
    _drops(onlyType) {
      const color = this.turn(), pocket = this.pockets[color], out = [];
      const types = Object.keys(pocket).filter((t) => pocket[t] > 0 && (!onlyType || t === onlyType));
      if (!types.length) return out;
      const map = boardMap(this.c.fen()), opp = color === 'w' ? 'b' : 'w';
      for (const t of types) {
        for (let r = 1; r <= 8; r++) {
          if (t === 'p' && (r === 1 || r === 8)) continue;
          for (const f of FILES) {
            const sq = f + r;
            if (map[sq]) continue;
            map[sq] = color + t;
            const k = kingSq(map, color);
            const legal = !k || !attacked(map, k, opp, true);
            delete map[sq];
            if (legal) out.push({ color, from: null, to: sq, piece: t, drop: t, flags: 'd', san: `${t.toUpperCase()}@${sq}` });
          }
        }
      }
      return out;
    }
    // Atomschack: dragen ur chess.js utan schackregeln, sedan egen kontroll av explosionen.
    _atomicMoves(square) {
      const raw = this.c._moves({ legal: false, square });
      const me = this.turn(), opp = me === 'w' ? 'b' : 'w', out = [];
      for (const m of raw) {
        const from = FILES[m.from & 15] + (8 - (m.from >> 4)), to = FILES[m.to & 15] + (8 - (m.to >> 4));
        if (m.piece === 'k' && m.captured) continue; // kungen kan inte slå i atomschack
        const after = this._atomicApply({ from, to, promotion: m.promotion }).map;
        const mine = kingSq(after, me), theirs = kingSq(after, opp);
        if (!mine) continue; // den egna kungen sprängs: olagligt
        if (theirs && !adjacent(mine, theirs) && attacked(after, mine, opp)) continue; // kungen lämnas i schack
        let san;
        try { san = this.c._moveToSan(m, raw).replace(/[+#]/g, ''); } catch { san = from + to; }
        const flags = (m.piece === 'k' && Math.abs(xy(from)[0] - xy(to)[0]) === 2) ? (xy(to)[0] > xy(from)[0] ? 'k' : 'q') : m.captured ? 'c' : 'n';
        out.push({ color: me, from, to, piece: m.piece, captured: m.captured, promotion: m.promotion, flags, san });
      }
      return out;
    }
    // Utför ett atomschackdrag på en kopia av brädet och returnerar den nya ställningen.
    _atomicApply({ from, to, promotion }) {
      const fen = this.c.fen(), parts = fen.split(' '), map = boardMap(fen), me = parts[1], p = map[from];
      let captured = map[to];
      const ep = p?.[1] === 'p' && from[0] !== to[0] && !captured;
      if (ep) { captured = (me === 'w' ? 'b' : 'w') + 'p'; delete map[to[0] + from[1]]; }
      delete map[from];
      if (p?.[1] === 'k' && Math.abs(xy(from)[0] - xy(to)[0]) === 2) { // rockad: tornet följer med
        const r = from[1], [rf, rt] = xy(to)[0] > xy(from)[0] ? ['h', 'f'] : ['a', 'd'];
        map[rt + r] = map[rf + r]; delete map[rf + r];
      }
      map[to] = promotion ? me + promotion : p;
      if (captured) { // explosion: pjäsen som slog, den slagna och alla pjäser utom bönder runt rutan försvinner
        delete map[to];
        const [x, y] = xy(to);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const s = sqName(x + dx, y + dy);
          if (s && map[s] && map[s][1] !== 'p') delete map[s];
        }
      }
      // Rockadrätter som finns kvar
      let castle = '';
      if (map.e1 === 'wk') { if (map.h1 === 'wr' && parts[2].includes('K')) castle += 'K'; if (map.a1 === 'wr' && parts[2].includes('Q')) castle += 'Q'; }
      if (map.e8 === 'bk') { if (map.h8 === 'br' && parts[2].includes('k')) castle += 'k'; if (map.a8 === 'br' && parts[2].includes('q')) castle += 'q'; }
      const big = p?.[1] === 'p' && Math.abs(Number(from[1]) - Number(to[1])) === 2;
      const half = p?.[1] === 'p' || captured ? 0 : Number(parts[4]) + 1;
      const full = Number(parts[5]) + (me === 'b' ? 1 : 0);
      const next = `${placement(map)} ${me === 'w' ? 'b' : 'w'} ${castle || '-'} ${big ? from[0] + (me === 'w' ? 3 : 6) : '-'} ${half} ${full}`;
      return { map, fen: next, captured };
    }

    move(arg) {
      if (this.ended) throw new Error('Partiet är slut');
      const list = this.moves({ verbose: true });
      let mv;
      if (typeof arg === 'string') {
        const s = arg.replace(/[+#!?]/g, '');
        mv = list.find((m) => m.san.replace(/[+#]/g, '') === s) || list.find((m) => (m.from || '') + m.to + (m.promotion || '') === s);
      } else if (arg.drop) mv = list.find((m) => m.drop === arg.drop && m.to === arg.to);
      else mv = list.find((m) => m.from === arg.from && m.to === arg.to && (!m.promotion || m.promotion === (arg.promotion || 'q')));
      if (!mv) throw new Error(`Olagligt drag: ${JSON.stringify(arg)}`);
      const snap = this._snap();
      const me = this.turn(), opp = me === 'w' ? 'b' : 'w';
      if (mv.drop) {
        const map = boardMap(this.c.fen()), parts = this.c.fen().split(' ');
        map[mv.to] = me + mv.drop;
        this.pockets[me][mv.drop]--;
        this.c.load(`${placement(map)} ${opp} ${parts[2]} - ${Number(parts[4]) + 1} ${Number(parts[5]) + (me === 'b' ? 1 : 0)}`, { skipValidation: true });
      } else if (variant === 'atomic') {
        const r = this._atomicApply(mv);
        if (!kingSq(r.map, opp)) { this.atomicFen = r.fen; this.ended = { winner: me, reason: 'explosion' }; }
        else this.c.load(r.fen, { skipValidation: true });
      } else {
        const res = this.c.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
        if (variant === 'crazyhouse') {
          if (res.captured) {
            const wasPromoted = this.promoted.has(res.to);
            this.pockets[me][wasPromoted ? 'p' : res.captured]++;
          }
          this.promoted.delete(res.to);
          if (this.promoted.has(res.from)) { this.promoted.delete(res.from); this.promoted.add(res.to); }
          if (res.promotion) this.promoted.add(res.to);
        }
        mv = { ...mv, flags: res.flags, captured: res.captured };
      }
      // Schack, matt och variantvinster
      if (!this.ended) {
        const check = this.inCheck();
        if (variant === '3check' && check) { this.checks[me]++; if (this.checks[me] >= 3) this.ended = { winner: me, reason: 'threecheck' }; }
        if (variant === 'koth' && mv.piece === 'k' && HILL.includes(mv.to)) this.ended = { winner: me, reason: 'hill' };
        const mate = !this.ended && check && this.moves().length === 0;
        mv = { ...mv, san: mv.san.replace(/[+#]/g, '') + (mate ? '#' : check ? '+' : '') };
      }
      mv = { ...mv, before: snap.fen, after: this.fen() };
      this.stack.push(snap);
      this.hist.push(mv);
      this._count();
      return mv;
    }
    undo() {
      const s = this.stack.pop();
      if (!s) return null;
      this.c.load(s.fen, { skipValidation: true });
      Object.assign(this, { pockets: s.pockets, promoted: s.promoted, checks: s.checks, ended: s.ended, atomicFen: s.atomicFen, reps: s.reps });
      return this.hist.pop();
    }
  };
}

// Skapar rätt schackobjekt för en variant (null = vanligt schack, '960' = Chess960).
export function chessFor(Chess, Chess960, variant, startFen) {
  if (variant === '960') return new Chess960(startFen);
  if (VARIANTS[variant]) { const V = makeVariant(Chess, variant); return new V(startFen); }
  return startFen ? new Chess(startFen) : new Chess();
}
export const isVariant = (v) => !!VARIANTS[v];
export { VAL as PIECE_VALUES };
