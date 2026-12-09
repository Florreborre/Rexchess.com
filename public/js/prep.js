// Importera partier från andra sajter (PGN) och bygga en egen öppningsrepertoar.
import { Chess } from '/vendor/chess.js';
import { h, state, api, go, playSound, moveSound } from './util.js';
import { Board } from './board.js';
import { matchOpening } from './openings.js';

const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const lineText = (line) => line.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + s).join(' ');

// ---------- Importera ----------
export function importView() {
  const el = h('div.card.wide');
  const text = h('textarea', { rows: 12, placeholder: '[Event "…"]\n[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 Nc6 …' });
  let color = 'w', save = !!state.user;
  const err = h('p.error');
  const draw = () => fill(el,
    h('h2', 'Importera ett parti'),
    h('p.muted', 'Klistra in ett parti i PGN-format, till exempel exporterat från en annan schacksajt eller skrivet för hand. Du får samma analys som för dina egna partier, med förklaringar till varje drag.'),
    text,
    h('div.formrow',
      h('span.muted', 'Jag spelade '), h('div.tabs.small', [['w', 'Vit'], ['b', 'Svart']].map(([c, l]) => h('button' + (color === c ? '.active' : ''), { onclick: () => { color = c; draw(); } }, l)))),
    state.user && h('label.check', h('input', { type: 'checkbox', checked: save, onchange: (e) => { save = e.target.checked; } }),
      ' Spara partiet på mitt konto (då lär sig också spegelboten av det)'),
    err,
    h('button.primary.big', { onclick: analyse }, 'Analysera partiet'));
  text.addEventListener('input', () => { // gissa färg utifrån användarnamnet i PGN-huvudet
    if (!state.user) return;
    const name = state.user.username.toLowerCase();
    const w = text.value.match(/\[White "([^"]*)"\]/)?.[1]?.toLowerCase(), b = text.value.match(/\[Black "([^"]*)"\]/)?.[1]?.toLowerCase();
    const guess = w === name ? 'w' : b === name ? 'b' : null;
    if (guess && guess !== color) { color = guess; draw(); text.focus(); }
  });
  async function analyse() {
    err.textContent = '';
    const c = new Chess();
    try { c.loadPgn(text.value.trim()); } catch { err.textContent = 'Kunde inte läsa partiet. Kontrollera att det är en giltig PGN.'; return; }
    if (c.history().length < 2) { err.textContent = 'Partiet har för få drag.'; return; }
    if (save && state.user) {
      try { const { id } = await api('/api/games/import', { pgn: text.value, color }); go(`/review/${id}`); return; } catch (e) { err.textContent = e.message; return; }
    }
    const hd = c.getHeaders();
    const start = hd.FEN || undefined;
    state.review = {
      moves: c.history(), startFen: start, result: hd.Result || '*', reason: null, flip: color === 'b',
      white: { name: hd.White || 'Vit', rating: Number(hd.WhiteElo) || null }, black: { name: hd.Black || 'Svart', rating: Number(hd.BlackElo) || null },
    };
    go('/review/local');
  }
  draw();
  return { el };
}

// ---------- Öppningsrepertoar ----------
export function repertoireView() {
  if (!state.user) return { el: h('div.card', h('h2', 'Öppningsrepertoar'), h('p', 'Logga in för att bygga din repertoar.'), h('a.btn.primary', { href: '/login' }, 'Logga in')) };
  let color = 'w', data = null, mode = 'build', chess = new Chess(), line = [], drill = null, msg = '', msgCls = '';
  const side = h('div.side.flat.repside');
  const board = new Board({
    movableColor: () => (mode === 'build' ? chess.turn() : drill && !drill.done && chess.turn() === color ? color : null),
    targets: (sq) => chess.moves({ square: sq, verbose: true }).map((m) => m.to),
    onMove(from, to, promotion) {
      let mv;
      try { mv = chess.move({ from, to, promotion }); } catch { return; }
      playSound(moveSound(mv));
      if (mode === 'build') { line.push(mv.san); return render(mv); }
      // Öva: rätt drag enligt repertoaren?
      const want = drill.line[line.length];
      if (mv.san !== want && !drill.alts.has(`${line.join(' ')}|${mv.san}`)) {
        chess.undo();
        msg = `Inte i din repertoar. Här spelar du ${want}.`; msgCls = 'bad';
        drill.errors++;
        return render();
      }
      line.push(mv.san);
      msg = 'Rätt!'; msgCls = 'good';
      render(mv);
      setTimeout(opponentMove, 450);
    },
  });
  const lines = () => data[color];
  const save = async () => { const r = await api('/api/repertoire', { color, lines: lines() }); data[color] = r.lines; await reload(); };
  const reload = async () => { const r = await api('/api/repertoire'); data = r; render(); };

  // Öva en slumpad linje: motståndarens drag spelas automatiskt.
  function startDrill() {
    const ls = lines();
    if (!ls.length) return;
    const pick = ls[Math.floor(Math.random() * ls.length)];
    // Alla drag i repertoaren som är rätt från samma ställning räknas som rätt.
    const alts = new Set();
    for (const l of ls) for (let i = 0; i < l.length; i++) alts.add(`${l.slice(0, i).join(' ')}|${l[i]}`);
    drill = { line: pick, errors: 0, done: false, alts };
    chess = new Chess(); line = []; msg = ''; mode = 'drill';
    render();
    setTimeout(opponentMove, 400);
  }
  function opponentMove() {
    if (mode !== 'drill' || !drill || drill.done) return;
    if (line.length >= drill.line.length) {
      drill.done = true;
      msg = drill.errors ? `Linjen klar med ${drill.errors} fel.` : 'Linjen klar utan fel!'; msgCls = 'good';
      return render();
    }
    if (chess.turn() === color) return render();
    // Motståndaren: välj bland repertoarens svar i den här ställningen (om det finns flera).
    const prefix = line.join(' '), options = new Set();
    for (const l of lines()) if (l.slice(0, line.length).join(' ') === prefix && l[line.length]) options.add(l[line.length]);
    const choices = [...options], san = choices.length ? choices[Math.floor(Math.random() * choices.length)] : drill.line[line.length];
    const mv = chess.move(san);
    line.push(mv.san);
    // Byt till en linje som fortsätter från det valda svaret.
    const fits = lines().filter((l) => l.slice(0, line.length).join(' ') === line.join(' ') && l.length > line.length);
    if (fits.length && drill.line.slice(0, line.length).join(' ') !== line.join(' ')) drill.line = fits[Math.floor(Math.random() * fits.length)];
    playSound(moveSound(mv));
    render(mv);
    if (line.length >= drill.line.length) setTimeout(opponentMove, 300);
  }

  function render(last) {
    if (!data) return;
    board.set({ fen: chess.fen(), orientation: color, lastMove: last && { from: last.from, to: last.to }, animate: !!last });
    const st = data.stats[color];
    const opening = matchOpening(line).name;
    fill(side,
      h('h2', 'Öppningsrepertoar'),
      h('div.tabs.small', [['w', 'Som vit'], ['b', 'Som svart']].map(([c, l]) => h('button' + (color === c ? '.active' : ''), { onclick: () => { color = c; mode = 'build'; chess = new Chess(); line = []; msg = ''; render(); } }, l))),
      h('div.tabs.small', [['build', 'Bygg'], ['drill', 'Öva']].map(([m, l]) => h('button' + (mode === m ? '.active' : ''), { disabled: m === 'drill' && !lines().length, onclick: () => { if (m === 'drill') startDrill(); else { mode = 'build'; chess = new Chess(); line = []; msg = ''; render(); } } }, l))),
      mode === 'build' ? [
        h('p.muted', `Spela in en linje på brädet – både dina drag och motståndarens svar – och spara den. Bygg upp vad du spelar som ${color === 'w' ? 'vit' : 'svart'} mot de vanligaste svaren.`),
        h('p.pgnline', line.length ? lineText(line) : 'Gör ett drag på brädet.'), opening && h('p.opening-name', opening),
        h('div.btnrow.left',
          h('button.primary', { disabled: !line.length, onclick: async () => { lines().push([...line]); await save(); msg = 'Linjen är sparad.'; msgCls = 'good'; render(); } }, 'Spara linjen'),
          h('button', { disabled: !line.length, onclick: () => { chess.undo(); line.pop(); render(); } }, 'Ångra'),
          h('button', { disabled: !line.length, onclick: () => { chess = new Chess(); line = []; render(); } }, 'Börja om')),
      ] : [
        h('p.muted', 'Datorn spelar motståndarens drag från din repertoar. Spela ditt drag.'),
        h('p.pgnline', line.length ? lineText(line) : '…'),
        drill?.done && h('button.primary', { onclick: startDrill }, 'Nästa linje'),
      ],
      msg && h('p.lessonmsg.' + msgCls, msg),
      h('h3', `Dina linjer (${lines().length})`),
      lines().length ? h('div.replines', lines().map((l, i) => h('div.repline',
        h('button.linkbtn', { onclick: () => { mode = 'build'; chess = new Chess(); for (const s of l) chess.move(s); line = [...l]; render(); } }, lineText(l)),
        h('button.small', { title: 'Ta bort', onclick: async () => { lines().splice(i, 1); await save(); } }, '×'))))
        : h('p.muted', 'Inga linjer ännu.'),
      h('h3', 'Jämfört med dina partier'),
      st.games ? h('p', `Du följde repertoaren genom öppningen i ${st.followed} av dina ${st.games} senaste partier som ${color === 'w' ? 'vit' : 'svart'}.`) : h('p.muted', `Du har inga partier som ${color === 'w' ? 'vit' : 'svart'} än.`),
      st.deviations.length > 0 && h('div', h('p.muted', 'Här avvek du från repertoaren:'), st.deviations.map((d) => h('p.small-note',
        h('a', { href: `/review/${d.id}` }, `Mot ${d.opponent || 'okänd'}`), `: drag ${d.moveNo} spelade du ${d.played}, repertoaren säger ${d.expected.join(' eller ')}.`))),
      st.suggestions.length > 0 && h('div', h('p.muted', 'Öppningar du ofta spelar som inte finns i repertoaren:'), st.suggestions.map((s) => h('div.repline',
        h('span', `${lineText(s.line)} `, h('small.muted', `(${s.games} partier)`)),
        h('button.small', { onclick: async () => { lines().push(s.line); await save(); } }, 'Lägg till')))));
  }
  reload().catch((e) => fill(side, h('p.error', e.message)));
  return { el: h('div.game-layout', h('div.board-col.solo', board.el), side) };
}
