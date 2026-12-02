// Studier: egna anteckningar med kapitel, varianter, kommentarer, pilar och markerade rutor. Kan delas med andra.
import { Chess } from '/vendor/chess.js';
import { h, state, api, go, userLink, playSound, moveSound, icon } from './util.js';
import { Board } from './board.js';
import { getEngine } from './engine.js';
// Fyller ett element; tomma värden (null, false) hoppas över i stället för att visas som text.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const ARROW = '#c8922a';

export function studiesView() {
  const el = h('div.card.wide', h('h2', 'Studier'), h('p.muted', 'Laddar…'));
  api('/api/studies').then(({ mine, public: pub }) => {
    const list = (rows, empty) => (rows.length ? h('div.studylist', rows.map((s) => h('a.studyrow', { href: `/study/${s.id}` }, h('strong', s.title),
      h('span.muted', `${s.owner_name} · ${new Date(s.updated_at).toLocaleDateString('sv-SE')}${s.public ? ' · delad' : ''}`)))) : h('p.muted', empty));
    fill(el, h('h2', 'Studier'),
      h('p.muted', 'Skriv egna anteckningar: spela in varianter, kommentera drag och rita pilar. Dela studien med en länk eller håll den privat.'),
      state.user ? h('button.primary', { onclick: async () => { const { id } = await api('/api/studies', { title: 'Ny studie' }); go(`/study/${id}`); } }, 'Ny studie')
        : h('p', h('a', { href: '/login' }, 'Logga in'), ' för att skapa egna studier.'),
      state.user && h('h3', 'Mina studier'), state.user && list(mine, 'Du har inga studier ännu.'),
      h('h3', 'Delade studier'), list(pub, 'Ingen har delat en studie ännu.'));
  }).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}

export function studyView(ctx, id) {
  const root = h('div', h('div.card', h('p.muted', 'Laddar studien…')));
  let alive = true, cleanup = () => {};
  api(`/api/studies/${id}`).then(({ study, owner }) => { if (alive) cleanup = mount(root, study, owner); })
    .catch((e) => root.replaceChildren(h('div.card', h('h2', 'Studien finns inte'), h('p.muted', e.message), h('a.btn', { href: '/studies' }, 'Till studierna'))));
  return { el: root, destroy() { alive = false; cleanup(); } };
}

function mount(root, study, owner) {
  let data = study.data, chap = 0, path = [], orientation = 'w', saveTimer = null, status = '', engineOn = false, engineRun = 0, engineText = '';
  let title = study.title, isPublic = !!study.public;
  const board = new Board({
    movableColor: () => chessAt().turn(),
    targets: (sq) => chessAt().moves({ square: sq, verbose: true }).map((m) => m.to),
    onMove(from, to, promotion) {
      const c = chessAt();
      let mv;
      try { mv = c.move({ from, to, promotion }); } catch { return; }
      playSound(moveSound(mv));
      const node = nodeAt();
      let i = node.children.findIndex((n) => n.san === mv.san);
      if (i < 0) { node.children.push({ san: mv.san, c: '', a: [], m: [], children: [] }); i = node.children.length - 1; changed(); }
      path = [...path, i];
      render(true);
    },
  });
  // Pilar och markeringar ritas med högerklick och sparas på draget man står på.
  board.el.addEventListener('pointerup', (e) => {
    if (e.button !== 2) return;
    setTimeout(() => {
      const node = nodeAt();
      node.a = board.userArrows.map(({ from, to }) => ({ from, to }));
      node.m = [...board.userMarks];
      changed();
    });
  });
  const chapter = () => data.chapters[chap];
  const nodeAt = (p = path) => p.reduce((n, i) => n.children[i], chapter().tree);
  function chessAt(p = path) {
    const c = new Chess(chapter().fen || START);
    let n = chapter().tree;
    for (const i of p) { n = n.children[i]; c.move(n.san); }
    return c;
  }
  function changed() {
    if (!owner) return;
    status = 'Sparar…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1200);
    renderStatus();
  }
  async function save() {
    clearTimeout(saveTimer);
    try { await api(`/api/studies/${study.id}`, { title, data, public: isPublic }); status = 'Sparad'; } catch (e) { status = e.message; }
    renderStatus();
  }
  const statusEl = h('span.muted.savestatus');
  const renderStatus = () => { statusEl.textContent = owner ? status : ''; };

  const side = h('div.side.flat.studyside');
  const evalEl = h('div.studyeval');
  root.replaceChildren(h('div.game-layout', h('div.board-col.solo', board.el, evalEl), side));
  const onKey = (e) => {
    if (e.target.matches?.('input, textarea, select')) return;
    if (e.key === 'ArrowLeft' && path.length) { path = path.slice(0, -1); render(); }
    else if (e.key === 'ArrowRight' && nodeAt().children.length) { path = [...path, 0]; render(true); }
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // Draglistan med varianter inom parentes och kommentarer.
  function tree() {
    const startBlack = (chapter().fen || START).split(' ')[1] === 'b';
    const startNum = Number((chapter().fen || START).split(' ')[5]) || 1;
    const label = (ply, force) => {
      const abs = ply + (startBlack ? 1 : 0), num = startNum + Math.floor(abs / 2);
      return abs % 2 === 0 ? `${num}. ` : force ? `${num}… ` : '';
    };
    const mv = (node, p, ply, force) => {
      const cur = p.length === path.length && p.every((x, i) => x === path[i]);
      return [h('button.mv.inline' + (cur ? '.current' : ''), { onclick: () => { path = p; render(); } }, label(ply, force) + node.san),
        node.c ? h('span.mvcomment', node.c) : null];
    };
    const seq = (parent, p, ply, force) => {
      const out = [];
      let par = parent, pp = p, k = ply, f = force;
      while (par.children.length) {
        const kids = par.children;
        out.push(...mv(kids[0], [...pp, 0], k, f));
        f = false;
        for (let v = 1; v < kids.length; v++) { out.push(h('span.variation', '(', ...mv(kids[v], [...pp, v], k, true), ...seq(kids[v], [...pp, v], k + 1, false), ')')); f = true; }
        par = kids[0]; pp = [...pp, 0]; k++;
      }
      return out;
    };
    const items = seq(chapter().tree, [], 0, true);
    return h('div.studytree', items.length ? items : h('span.muted', 'Gör ett drag på brädet för att börja.'));
  }

  function addChapterForm() {
    const name = h('input', { placeholder: 'Kapitlets namn', maxlength: 40 });
    const fen = h('input', { placeholder: 'Startställning (FEN), valfritt' });
    const pgn = h('textarea', { rows: 3, placeholder: 'Drag eller PGN att börja med, valfritt (t.ex. 1. e4 e5 2. Nf3)' });
    const err = h('p.error');
    const form = h('div.chapform', name, fen, pgn, err, h('div.btnrow.left',
      h('button.primary', {
        onclick: () => {
          let start = null;
          if (fen.value.trim()) { try { start = new Chess(fen.value.trim()).fen(); } catch { err.textContent = 'Ogiltig FEN.'; return; } }
          const tr = { children: [] };
          if (pgn.value.trim()) {
            const c = new Chess(start || START);
            try { c.loadPgn(pgn.value.trim()); } catch {
              try { c.load(start || START); for (const t of pgn.value.replace(/\{[^}]*\}|\d+\.(\.\.)?|[*]|1-0|0-1|1\/2-1\/2/g, ' ').split(/\s+/).filter(Boolean)) c.move(t); } catch { err.textContent = 'Kunde inte läsa dragen.'; return; }
            }
            let n = tr;
            for (const san of c.history()) { const child = { san, c: '', a: [], m: [], children: [] }; n.children.push(child); n = child; }
            if (c.getHeaders?.().FEN) start = c.getHeaders().FEN;
          }
          if (data.chapters.length >= 64) { err.textContent = 'En studie kan ha högst 64 kapitel.'; return; }
          data.chapters.push({ name: name.value.trim() || `Kapitel ${data.chapters.length + 1}`, fen: start, tree: tr });
          chap = data.chapters.length - 1; path = [];
          changed(); render();
        },
      }, 'Lägg till kapitel'),
      h('button', { onclick: () => form.remove() }, 'Avbryt')));
    return form;
  }

  async function runEngine() {
    const my = ++engineRun;
    if (!engineOn) { evalEl.replaceChildren(); return; }
    const c = chessAt();
    if (c.isGameOver()) { evalEl.replaceChildren(h('span.muted', c.isCheckmate() ? 'Schackmatt' : 'Remi')); return; }
    evalEl.replaceChildren(h('span.muted', 'Motorn tänker…'));
    const eng = getEngine();
    eng.stop();
    const r = await eng.search(c.fen(), { depth: 16, multipv: 1 });
    if (my !== engineRun) return;
    const l = r.lines[0];
    if (!l) return;
    const sign = c.turn() === 'w' ? 1 : -1;
    const ev = l.mate != null ? `${l.mate * sign > 0 ? '+' : '-'}M${Math.abs(l.mate)}` : `${l.cp * sign >= 0 ? '+' : ''}${((l.cp * sign) / 100).toFixed(1)}`;
    const t = new Chess(c.fen()), line = [];
    for (const u of l.pv.slice(0, 6)) { try { line.push(t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } }
    evalEl.replaceChildren(h('strong.evalchip', ev), h('span.muted', ` djup ${l.depth} · `), h('span', line.join(' ')));
  }

  function render(animate = false) {
    const node = nodeAt(), c = chessAt();
    const last = c.history({ verbose: true }).at(-1);
    board.set({ fen: c.fen(), orientation, lastMove: last && { from: last.from, to: last.to }, animate });
    board.userArrows = (node.a || []).map((a) => ({ ...a, color: ARROW }));
    board.userMarks = new Set(node.m || []);
    board.render();
    const titleEl = owner ? h('input.studytitle', { value: title, maxlength: 60, onchange: (e) => { title = e.target.value.trim() || 'Ny studie'; changed(); } }) : h('h2', title);
    const comment = owner && path.length ? h('textarea.studycomment', { rows: 3, placeholder: 'Kommentar till draget…', oninput: (e) => { node.c = e.target.value.slice(0, 2000); changed(); } }) : null;
    if (comment) comment.value = node.c || '';
    fill(side, 
      h('a.muted.back', { href: '/studies' }, '‹ Alla studier'),
      titleEl,
      h('p.muted', 'Av ', userLink(study.owner_name), ' ', statusEl),
      h('div.tabs.small.wrap.chapters', data.chapters.map((ch, i) => h('button' + (i === chap ? '.active' : ''), { onclick: () => { chap = i; path = []; render(); } }, ch.name)),
        owner && h('button', { title: 'Nytt kapitel', onclick: (e) => e.currentTarget.parentNode.after(addChapterForm()) }, '+')),
      tree(),
      !owner && node.c ? h('p.studynote', node.c) : null,
      comment,
      h('div.navrow',
        h('button.icon', { title: 'Början', onclick: () => { path = []; render(); } }, icon('first')),
        h('button.icon', { title: 'Tillbaka', onclick: () => { path = path.slice(0, -1); render(); } }, icon('prev')),
        h('button.icon', { title: 'Framåt', onclick: () => { if (node.children.length) { path = [...path, 0]; render(true); } } }, icon('next')),
        h('button.icon', { title: 'Vänd brädet', onclick: () => { orientation = orientation === 'w' ? 'b' : 'w'; render(); } }, icon('flip')),
        h('button.small' + (engineOn ? '.active' : ''), { onclick: () => { engineOn = !engineOn; render(); } }, engineOn ? 'Motor på' : 'Motor av')),
      h('p.muted.small-note', 'Högerklicka och dra för att rita pilar, högerklicka på en ruta för att markera den.'),
      owner && h('div.btnrow.left',
        path.length > 0 && h('button.small', { onclick: () => { const p = path.slice(0, -1), parent = nodeAt(p); parent.children.splice(path.at(-1), 1); path = p; changed(); render(); } }, 'Ta bort draget och resten'),
        path.length > 0 && path.at(-1) > 0 && h('button.small', { onclick: () => { const p = path.slice(0, -1), parent = nodeAt(p), [n] = parent.children.splice(path.at(-1), 1); parent.children.unshift(n); path = [...p, 0]; changed(); render(); } }, 'Gör till huvudvariant'),
        data.chapters.length > 1 && h('button.small', { onclick: () => { if (!confirm('Ta bort kapitlet?')) return; data.chapters.splice(chap, 1); chap = 0; path = []; changed(); render(); } }, 'Ta bort kapitlet')),
      owner && h('label.check', h('input', { type: 'checkbox', checked: isPublic, onchange: (e) => { isPublic = e.target.checked; changed(); render(); } }), ' Dela studien (alla med länken kan se den)'),
      isPublic && h('button.small', { onclick: (e) => navigator.clipboard?.writeText(location.href).then(() => { e.target.textContent = 'Länken är kopierad'; }) }, 'Kopiera länk'),
      owner && h('button.small.danger', { onclick: async () => { if (!confirm('Ta bort hela studien? Det går inte att ångra.')) return; await api(`/api/studies/${study.id}`, { delete: true }); go('/studies'); } }, 'Ta bort studien'));
    renderStatus();
    side.querySelector('.mv.current')?.scrollIntoView({ block: 'nearest' });
    runEngine();
  }
  render();
  return () => { document.removeEventListener('keydown', onKey); if (saveTimer) save(); engineRun++; if (engineOn) getEngine().stop(); };
}
