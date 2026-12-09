// Spegelbot mot spegelbot: två spelares spegelbotar spelar mot varandra medan man tittar.
// Allt körs i webbläsaren med samma dragval som när man själv spelar mot en spegelbot.
import { Chess } from '/vendor/chess.js';
import { h, api, playSound, REASONS } from './util.js';
import { GameScreen } from './game.js';
import { make960, random960Fen } from './chess960.js';
import { mirrorMove, mirrorRating, mirrorShouldResign, mirrorShouldOfferDraw, mirrorAcceptsDraw } from './mirror.js';
const Chess960 = make960(Chess);
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

export function mirrorMatchView() {
  const root = h('div');
  let run = 0;
  const setup = h('div.card.wide', h('p.muted', 'Laddar spegelbotarna…'));
  root.append(setup);
  api('/api/mirrors').then(({ mirrors }) => {
    if (mirrors.length < 2) {
      fill(setup, h('h2', 'Spegelbot mot spegelbot'), h('p.muted', 'Det behövs minst två spelare med spegelbotar. Skapa din egen under Spela mot datorn.'), h('a.btn.primary', { href: '/bot' }, 'Till spegelboten'));
      return;
    }
    const opt = (sel) => h('select', mirrors.map((m, i) => h('option', { value: m.username, selected: i === sel }, m.username)));
    const white = opt(0), black = opt(1);
    const variant = h('select', h('option', { value: '' }, 'Vanligt schack'), h('option', { value: '960' }, 'Chess960'));
    const speed = h('select', [[1500, 'Långsamt'], [700, 'Normalt'], [250, 'Snabbt']].map(([v, l]) => h('option', { value: v, selected: v === 700 }, l)));
    const err = h('p.error');
    fill(setup, h('h2', 'Spegelbot mot spegelbot'),
      h('p.muted', 'Låt två spelares spegelbotar mötas och se vems stil som vinner. Varje bot spelar sin spelares öppningar, med sin spelares stil och på sin spelares nivå – och erbjuder remi eller ger upp som spelaren brukar.'),
      h('div.formrow', h('label', 'Vit ', white), h('label', 'Svart ', black), h('label', 'Variant ', variant), h('label', 'Tempo ', speed)),
      err,
      h('button.primary.big', {
        onclick: async () => {
          err.textContent = '';
          if (white.value === black.value) { err.textContent = 'Välj två olika spelare.'; return; }
          try {
            const [pw, pb] = await Promise.all([white.value, black.value].map((u) => api(`/api/mirror/${encodeURIComponent(u)}`).then((r) => r.mirror)));
            play(pw, pb, variant.value || null, Number(speed.value));
          } catch (e) { err.textContent = e.message; }
        },
      }, 'Starta matchen'));
  }).catch((e) => fill(setup, h('p.error', e.message)));

  async function play(pw, pb, variant, delay) {
    const my = ++run;
    const is960 = variant === '960', startFen = is960 ? random960Fen() : undefined;
    const chess = is960 ? new Chess960(startFen) : new Chess();
    const moves = [], memo = { w: {}, b: {} };
    let over = null, note = '';
    const screen = new GameScreen({ onMove() {} });
    const P = {
      w: { name: `Spegel: ${pw.owner}`, rating: mirrorRating(pw, is960), color: 'w' },
      b: { name: `Spegel: ${pb.owner}`, rating: mirrorRating(pb, is960), color: 'b' },
    };
    const draw = (status) => screen.update({
      moves, startFen, variant, orientation: 'w', movable: null, premovable: null, top: P.b, bottom: P.w, clocks: null,
      status: over ? `${over.result} · ${REASONS[over.reason] || over.reason}` : status,
      panel: [note && h('p', note), h('div.btnrow', over ? h('button.primary', { onclick: () => play(pw, pb, variant, delay) }, 'Spela igen') : h('button', { onclick: () => { run++; over = { result: '*', reason: 'aborted' }; draw(); } }, 'Avbryt'),
        h('button', { onclick: () => { run++; root.replaceChildren(setup); } }, 'Välj andra spelare'))],
    });
    root.replaceChildren(screen.el);
    playSound('start');
    draw('Matchen börjar…');
    while (my === run && !over) {
      const turn = chess.turn(), prof = turn === 'w' ? pw : pb, other = turn === 'w' ? pb : pw;
      draw(`${P[turn].name} tänker…`);
      const t0 = performance.now();
      const mv = await mirrorMove(prof, chess);
      if (my !== run) return;
      await new Promise((r) => setTimeout(r, Math.max(0, delay - (performance.now() - t0))));
      if (my !== run) return;
      if (mv.eval != null && mirrorShouldResign(prof, mv.eval, memo[turn])) { over = { result: turn === 'w' ? '0-1' : '1-0', reason: 'resign' }; note = `${P[turn].name} gav upp.`; break; }
      const m = chess.move(mv);
      moves.push(m.san);
      if (chess.isCheckmate()) over = { result: turn === 'w' ? '1-0' : '0-1', reason: 'checkmate' };
      else if (chess.isDraw()) over = { result: '1/2-1/2', reason: chess.isStalemate() ? 'stalemate' : chess.isInsufficientMaterial() ? 'insufficient' : chess.isThreefoldRepetition() ? 'repetition' : 'fifty' };
      else if (moves.length >= 300) { over = { result: '1/2-1/2', reason: 'fifty' }; note = 'Partiet avbröts efter 150 drag.'; }
      else if (mv.eval != null && mirrorShouldOfferDraw(prof, mv.eval, Math.ceil(moves.length / 2), memo[turn])) {
        // Motståndaren svarar som sin spelare brukar.
        if (mirrorAcceptsDraw(other, -mv.eval)) { over = { result: '1/2-1/2', reason: 'agreement' }; note = `${P[turn].name} erbjöd remi och ${P[turn === 'w' ? 'b' : 'w'].name} tackade ja.`; }
        else note = `${P[turn].name} erbjöd remi, men ${P[turn === 'w' ? 'b' : 'w'].name} tackade nej.`;
      }
    }
    if (my === run) { playSound('end'); draw(); }
  }
  return { el: root, destroy() { run++; } };
}
