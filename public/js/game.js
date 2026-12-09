// Spelvyer: lobby, onlineparti och parti mot datorn.
import { Chess } from '/vendor/chess.js';
import { h, state, api, fmtClock, REASONS, playSound, moveSound, endSound, roman, go, flagOf, avatarImg, icon, pieceSvg, settings, keepVisible, saveSettings } from './util.js';
import { parseMove, speech } from './moveinput.js';
import { gotwCard, topCard } from './social.js';
import { finalCard } from './community.js';
import { chatBox } from './chat.js';
import { Board, parseFen } from './board.js';
import { net, send, on } from './net.js';
import { BOTS, botMove, botFromElo, getEngine } from './engine.js';
import { make960, random960Fen } from './chess960.js';
import { mirrorRating, describeStyle, mirrorShouldResign, mirrorShouldOfferDraw, mirrorAcceptsDraw } from './mirror.js';
import { chessFor, VARIANTS } from './variants.js';
const Chess960 = make960(Chess);
export const variantName = (v) => (v === '960' ? 'Chess960' : VARIANTS[v]?.name || null);

const TCS = [['1+0', 'Bullet'], ['2+1', 'Bullet'], ['3+0', 'Blixt'], ['3+2', 'Blixt'], ['5+0', 'Blixt'], ['5+3', 'Blixt'], ['10+0', 'Snabb'], ['10+5', 'Snabb'], ['15+10', 'Snabb']];

function playerBar() {
  const name = h('span.pname'), rating = h('span.prating'), clock = h('span.clock'), title = h('span.title'), flag = h('span.cc'), crown = h('span.crown', icon('crown', 15));
  const pic = h('span.pfp-slot');
  const el = h('div.playerbar', h('div.pinfo', pic, h('span.avatar'), title, flag, crown, name, rating), clock);
  return {
    el, clock,
    set(p) {
      name.textContent = p.name;
      if (pic.dataset.src !== (p.avatar || '')) { pic.dataset.src = p.avatar || ''; pic.replaceChildren(...(p.avatar ? [avatarImg(p.avatar, 30)] : [])); }
      title.textContent = p.title || '';
      title.hidden = !p.title;
      flag.textContent = /^[A-Z]{2}$/.test(p.country || '') ? p.country : '';
      flag.hidden = !flag.textContent;
      crown.hidden = !p.crown;
      rating.textContent = p.rating ? `(${p.rating})` : '';
      el.querySelector('.avatar').className = 'avatar ' + (p.color === 'w' ? 'white' : 'black');
      clock.hidden = !p.hasClock;
    },
  };
}

// Gemensam skärm för ett pågående parti: bräde, spelare, klockor, draglista.
export class GameScreen {
  constructor({ onMove }) {
    this.startFen = undefined;
    this.moves = [];
    this.chess = new Chess();
    this.fens = [this.chess.fen()];
    this.hist = [];
    this.viewPly = 0;
    this.model = null;
    this.premoves = []; // förberedda drag, spelas i tur och ordning
    this.onMove = onMove;
    this.blind = settings.blind || new URLSearchParams(location.search).has('blind');
    this.board = new Board({
      movableColor: () => (this.viewPly === this.moves.length ? this.model?.movable : null),
      premoveColor: () => (this.viewPly === this.moves.length ? this.model?.premovable : null),
      targets: (sq) => this.chess.moves({ square: sq, verbose: true }).map((m) => m.to),
      onMove,
      dropPiece: () => this.dropSel,
      dropTargets: () => (this.dropSel ? this.chess.moves({ verbose: true }).filter((m) => m.drop === this.dropSel).map((m) => m.to) : []),
      onDrop: (piece, sq) => { this.dropSel = null; onMove(null, sq, undefined, piece); },
      onDropCancel: () => { this.dropSel = null; this.render(); },
      onPremove: (from, to, promotion) => { if (this.premoves.length < 12) this.premoves.push({ from, to, promotion }); this.render(); },
      onCancelPremove: () => { this.premoves = []; this.render(); },
    });
    this.top = playerBar();
    this.bottom = playerBar();
    this.topPocket = h('div.pocket');
    this.bottomPocket = h('div.pocket');
    this.dropSel = null;
    this.status = h('div.status');
    this.moveList = h('div.movelist');
    this.panel = h('div.panel');
    const nav = (name, title, fn) => h('button.icon', { title, onclick: () => { fn(); this.render(); } }, icon(name, 18));
    // Skriv eller säg ditt drag: "e4", "Sf3", "e2e4", "springare f3", "kort rockad".
    this.inputMsg = h('span.muted.inputmsg');
    this.moveInput = h('input', { placeholder: 'Skriv ditt drag, t.ex. e4 eller Sf3', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Skriv ditt drag' });
    const tryText = (texts) => {
      for (const t of texts) {
        const r = parseMove(t, this.chess);
        if (r?.move) {
          if (this.viewPly !== this.moves.length || !this.model?.movable) { this.inputMsg.textContent = 'Det är inte din tur.'; return false; }
          this.inputMsg.textContent = '';
          this.onMove(r.move.from, r.move.to, r.move.promotion, r.move.drop);
          return true;
        }
      }
      const r = parseMove(texts[0], this.chess);
      this.inputMsg.textContent = r?.error || `Förstod inte "${texts[0]}".`;
      return false;
    };
    const mic = h('button.icon', { type: 'button', title: 'Säg ditt drag', hidden: !(window.SpeechRecognition || window.webkitSpeechRecognition) }, icon('mic', 18));
    mic.onclick = () => {
      const rec = speech(settings.lang, (alts) => { this.moveInput.value = alts[0]; if (tryText(alts)) this.moveInput.value = ''; }, () => mic.classList.remove('active'));
      if (!rec) return;
      mic.classList.add('active'); this.inputMsg.textContent = 'Lyssnar…';
      try { rec.start(); } catch { mic.classList.remove('active'); }
    };
    this.inputRow = h('form.moveinput', { hidden: !settings.moveInput, onsubmit: (e) => { e.preventDefault(); if (tryText([this.moveInput.value])) this.moveInput.value = ''; } },
      this.moveInput, mic, h('button.small', { type: 'submit' }, 'Dra'), this.inputMsg);
    this.el = h('div.game-layout',
      h('div.board-col', this.top.el, this.topPocket, this.board.el, this.bottomPocket, this.bottom.el),
      this.side = h('div.side', this.status, this.moveList,
        h('div.navrow',
          h('button.icon' + (settings.moveInput ? '.active' : ''), { title: 'Skriv eller säg dragen', onclick: (e) => { const on = this.inputRow.hidden; this.inputRow.hidden = !on; e.currentTarget.classList.toggle('active', on); saveSettings({ moveInput: on }); if (on) this.moveInput.focus(); } }, icon('keyboard', 18)),
          h('button.icon' + (this.blind ? '.active' : ''), { title: 'Dölj pjäserna (blindschack)', onclick: (e) => { this.blind = !this.blind; this.board.el.classList.toggle('blind', this.blind); e.currentTarget.classList.toggle('active', this.blind); } }, icon('compass', 18)),
          nav('first', 'Första', () => (this.viewPly = 0)),
          nav('prev', 'Föregående', () => (this.viewPly = Math.max(0, this.viewPly - 1))),
          nav('next', 'Nästa', () => (this.viewPly = Math.min(this.moves.length, this.viewPly + 1))),
          nav('last', 'Sista', () => (this.viewPly = this.moves.length))),
        this.inputRow,
        this.panel));
    this.onKey = (e) => {
      if (e.target.matches?.('input, textarea')) return;
      if (e.key === 'ArrowLeft') this.viewPly = Math.max(0, this.viewPly - 1);
      else if (e.key === 'ArrowRight') this.viewPly = Math.min(this.moves.length, this.viewPly + 1);
      else return;
      this.render();
    };
    document.addEventListener('keydown', this.onKey);
    this.timer = setInterval(() => this.renderClocks(), 100);
    this.board.el.classList.toggle('blind', this.blind);
  }
  destroy() {
    document.removeEventListener('keydown', this.onKey);
    clearInterval(this.timer);
  }

  update(model) {
    this.model = model;
    const changed = model.startFen !== this.startFen || model.moves.length !== this.moves.length || model.moves.some((m, i) => m !== this.moves[i]);
    if (changed) {
      const grew = model.startFen === this.startFen && model.moves.length > this.moves.length;
      this.startFen = model.startFen;
      this.moves = [...model.moves];
      this.chess = chessFor(Chess, Chess960, model.variant, model.startFen);
      this.fens = [this.chess.fen()];
      this.hist = [];
      for (const san of this.moves) {
        this.hist.push(this.chess.move(san));
        this.fens.push(this.chess.fen());
      }
      this.viewPly = this.moves.length;
      if (grew) playSound(moveSound(this.hist.at(-1)));
      this.animateNext = grew;
    }
    if (!model.movable && !model.premovable) this.premoves = [];
    // Det har blivit vår tur: spela nästa förberedda drag om det är lagligt. Är det inte det strycks alla.
    if (this.premoves.length && model.movable) {
      const pm = this.premoves.shift();
      if (this.chess.moves({ verbose: true }).some((m) => m.from === pm.from && m.to === pm.to)) {
        setTimeout(() => { if (this.model?.movable) this.onMove(pm.from, pm.to, pm.promotion); });
      } else this.premoves = [];
    }
    this.render();
  }

  render() {
    const m = this.model;
    if (!m) return;
    const last = this.viewPly > 0 ? this.hist[this.viewPly - 1] : null;
    let check = null;
    if (last && /[+#]/.test(last.san)) {
      const king = (last.color === 'w' ? 'b' : 'w') + 'k';
      check = Object.entries(parseFen(this.fens[this.viewPly])).find(([, p]) => p === king)?.[0];
    }
    this.board.set({ fen: this.fens[this.viewPly], lastMove: last && { from: last.from, to: last.to }, check, orientation: m.orientation, premoves: this.viewPly === this.moves.length ? this.premoves : [],
      animate: this.animateNext && this.viewPly === this.moves.length });
    this.animateNext = false;
    // Crazyhouse: fickorna med slagna pjäser. Klicka på en egen pjäs och sedan på en tom ruta för att sätta in den.
    const pocketOf = (bar, color) => {
      const p = this.chess.pockets;
      bar.hidden = !p;
      if (!p) return;
      const mine = m.movable === color && this.viewPly === this.moves.length;
      bar.replaceChildren(...['q', 'r', 'b', 'n', 'p'].map((t) => h('button.pocketpc' + (this.dropSel === t && mine ? '.sel' : '') + (p[color][t] ? '' : '.empty'),
        { disabled: !mine || !p[color][t], title: 'Sätt in', onclick: () => { this.dropSel = this.dropSel === t ? null : t; this.board.selected = null; this.render(); } },
        pieceSvg(color + t), p[color][t] > 1 ? h('span', p[color][t]) : null)));
    };
    pocketOf(this.topPocket, m.top.color);
    pocketOf(this.bottomPocket, m.bottom.color);
    this.top.set({ ...m.top, hasClock: !!m.clocks });
    this.bottom.set({ ...m.bottom, hasClock: !!m.clocks });
    this.status.textContent = (m.status || '') + (this.chess.checks ? ` · schackar: vit ${this.chess.checks.w}/3, svart ${this.chess.checks.b}/3` : '');

    const rows = [];
    for (let i = 0; i < this.moves.length; i += 2) {
      const cell = (ply) => this.moves[ply] && h('button.mv' + (this.viewPly === ply + 1 ? '.current' : ''),
        { onclick: () => { this.viewPly = ply + 1; this.render(); } }, this.moves[ply]);
      rows.push(h('div.mvrow', h('span.mvnum', `${roman(i / 2 + 1)}.`), cell(i), cell(i + 1)));
    }
    this.moveList.replaceChildren(...(rows.length ? rows : [h('div.muted', 'Inga drag ännu.')]));
    keepVisible(this.moveList.querySelector('.current'));
    this.panel.replaceChildren(...(m.panel || []).filter(Boolean));
    this.renderClocks();
  }

  renderClocks() {
    const c = this.model?.clocks;
    if (!c) return;
    for (const bar of [this.top, this.bottom]) {
      const color = bar === this.top ? this.model.top.color : this.model.bottom.color;
      let ms = c[color];
      if (c.running === color) ms -= performance.now() - c.at;
      bar.clock.textContent = fmtClock(ms);
      bar.clock.classList.toggle('running', c.running === color);
      bar.clock.classList.toggle('low', ms < 20000);
      // Varningsljud en gång när den egna klockan går under 10 sekunder.
      if (bar === this.bottom && c.running === color && ms < 10000 && ms > 0 && !this.lowWarned) { this.lowWarned = true; playSound('lowtime'); }
    }
  }
}

function resultText(over, myColor) {
  if (over.result === '*') return 'Partiet avbröts';
  if (over.result === '1/2-1/2') return `Remi – ${REASONS[over.reason]}`;
  const won = (over.result === '1-0') === (myColor === 'w');
  return `${won ? 'Du vann' : 'Du förlorade'} – ${REASONS[over.reason]}`;
}

function confirmButton(label, onConfirm, cls = '') {
  let armed = false;
  const btn = h('button' + cls, {
    onclick: () => {
      if (armed) return onConfirm();
      armed = true;
      btn.textContent = 'Säker? Klicka igen';
      setTimeout(() => { armed = false; btn.textContent = label; }, 3000);
    },
  }, label);
  return btn;
}

// ---------- Lobby ----------
let lobbyVariant = null; // null = vanligt schack, '960' = Chess960
export function lobbyView() {
  const online = h('div.card');
  const draw = () => {
    online.replaceChildren(h('h2', 'Spela online'),
      h('div.tabs.small.wrap', [[null, 'Standard'], ['960', 'Chess960'], ...Object.entries(VARIANTS).map(([k, v]) => [k, v.name])].map(([v, label]) => h('button' + (lobbyVariant === v ? '.active' : ''), { onclick: () => { lobbyVariant = v; draw(); } }, label))),
      h('p.muted', lobbyVariant === '960' ? 'Chess960: pjäserna på första raden ställs upp slumpvis (kungen alltid mellan tornen). Egen rating för Chess960.'
        : VARIANTS[lobbyVariant] ? `${VARIANTS[lobbyVariant].desc} Egen rating för varianten.` : 'Rankade partier mot andra spelare. Välj betänketid: minuter + sekunder som läggs till per drag.'));
    if (!state.user) {
      online.append(h('p', 'Du behöver ett konto för att spela online.'), h('a.btn.primary', { href: '/login' }, 'Logga in / skapa konto'));
    } else if (net.seeking) {
      online.append(h('div.seeking', h('span.spinner'), `Söker motståndare (${net.seeking})…`, net.seekingVariant ? ` · ${variantName(net.seekingVariant)}` : ''),
        h('button', { onclick: () => send({ t: 'cancel' }) }, 'Avbryt'));
    } else {
      online.append(h('div.tcgrid', TCS.map(([tc, label]) =>
        h('button.tc', { onclick: () => send({ t: 'seek', tc, variant: lobbyVariant }) }, h('strong', tc), h('span', label)))));
      const others = liveGames();
      if (others.length) online.append(h('p.muted', 'Du kan spela flera partier samtidigt.'), gameLinks(others));
      if (!net.connected) online.append(h('p.muted', 'Ansluter till servern…'));
    }
  };
  draw();
  const off = on(draw);
  online.id = 'online';
  const top = heroSection(), weekly = weeklyBanner();
  const grid = h('div.lobby', online,
    h('div.card', h('h2', 'Spela mot datorn'), h('p.muted', 'Fjorton motståndare från nybörjare till full Stockfish, eller välj en egen styrka. Orankat.'),
      h('a.btn.primary', { href: '/bot' }, 'Välj motståndare')),
    h('div.card', h('h2', 'Turneringar'), h('p.muted', 'Samla spelare i en arena: alla paras ihop om och om igen tills tiden är ute. Flest poäng vinner.'),
      h('div.btnrow', h('a.btn.primary', { href: '/tournaments/new' }, 'Skapa en turnering'), h('a.btn', { href: '/tournaments' }, 'Visa alla'))),
    h('div.card', h('h2', 'Träna'), h('p.muted', 'Schackproblem, analysbräde, öppningar och slutspel.'),
      h('div.btnrow', h('a.btn.primary', { href: '/puzzles' }, 'Lös problem'), h('a.btn', { href: '/training' }, 'All träning'))),
    h('div.card', h('h2', 'Veckoligan'), h('p.muted', 'Rankade partier ger poäng. Varje vecka flyttas de bästa upp en division, från Brons till Mästare.'),
      h('div.btnrow', h('a.btn.primary', { href: '/league' }, 'Min grupp'), h('a.btn', { href: '/challenges' }, 'Dagens utmaningar'))),
    h('div.card', h('h2', 'Lär dig schack'), h('p.muted', 'Ny i schack? Korta lektioner med uppgifter på brädet tar dig från pjäsernas drag till taktik och slutspel.'),
      h('a.btn.primary', { href: '/learn' }, 'Börja lära dig')),
    liveCard(), inviteCard(), finalCard(),
    gotwCard(), topCard(),
    h('div.card', h('h2', 'Klubbar'), h('p.muted', 'Gå med i en klubb eller starta en egen. Klubbar tävlar som lag i turneringar.'),
      h('a.btn', { href: '/clubs' }, 'Visa klubbar')),
    h('div.card', h('h2', 'Korrespondens'), h('p.muted', 'Partier utan klocka: du har en eller flera dagar på dig per drag.'),
      h('a.btn', { href: '/corr' }, 'Korrespondenspartier')),
    h('div.card', h('h2', 'Vänner'), h('p.muted', 'Lägg till vänner, se vilka som är online och utmana dem på ett parti.'),
      h('a.btn', { href: '/friends' }, 'Vänlista')),
    h('div.card', h('h2', 'Analysera'), h('p.muted', 'Gå igenom dina partier drag för drag med träffsäkerhet, bedömning av varje drag och bästa drag.'),
      h('a.btn', { href: '/games' }, 'Mina partier')));
  // Varje kort får en stor pjäs som bild i hörnet.
  const arts = ['wn', 'bq', 'wk', 'bb', 'wp', 'bn', null, 'wq', 'wr', 'bp', 'wb', 'bk'];
  [...grid.children].forEach((card, i) => { if (arts[i]) { card.classList.add('has-art'); card.append(h('div.card-art', pieceSvg(arts[i]))); } });
  const el = h('div.home', top.el, weekly.el, grid);
  return { el, destroy() { off(); top.destroy(); weekly.destroy(); } };
}

// Stor startsektion överst: rubrik, knappar, levande siffror och ett svävande bräde som spelar upp ett klassiskt parti.
const CLASSICS = [
  { white: 'Paul Morphy', black: 'Hertigen av Braunschweig och greve Isouard', place: 'Paris', year: 1858, label: 'Operapartiet',
    moves: 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#' },
  { white: 'Adolf Anderssen', black: 'Lionel Kieseritzky', place: 'London', year: 1851, label: 'Det odödliga partiet',
    moves: 'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6 Nf3 Qh6 d3 Nh5 Nh4 Qg5 Nf5 c6 g4 Nf6 Rg1 cxb5 h4 Qg6 h5 Qg5 Qf3 Ng8 Bxf4 Qf6 Nc3 Bc5 Nd5 Qxb2 Bd6 Bxg1 e5 Qxa1+ Ke2 Na6 Nxg7+ Kd8 Qf6+ Nxf6 Be7#' },
];
function heroSection() {
  const stat = (label) => { const v = h('strong', '–'); return { v, el: h('div.hstat', v, h('span', label)) }; };
  const online = stat('spelare online'), playing = stat('partier just nu'), players = stat('registrerade spelare');
  const board = new Board({});
  const caption = h('div.hero-caption'), moveLine = h('div.hero-moves');
  let gameIx = 0, ply = 0, plan = null, alive = true, timer = null;
  function prepare() { // räkna fram alla ställningar i partiet en gång
    const g = CLASSICS[gameIx % CLASSICS.length], c = new Chess(), steps = [{ fen: c.fen() }];
    for (const san of g.moves.split(' ')) { const m = c.move(san); steps.push({ fen: c.fen(), from: m.from, to: m.to, san: m.san, check: /[+#]/.test(m.san) && m.color }); }
    plan = { g, steps };
    caption.replaceChildren(h('strong', g.label), h('span', `${g.white} – ${g.black}`), h('span.muted', `${g.place} ${g.year}`));
  }
  function show() {
    const s = plan.steps[ply];
    let check = null;
    if (s.check) check = Object.entries(parseFen(s.fen)).find(([, p]) => p === (s.check === 'w' ? 'bk' : 'wk'))?.[0];
    board.set({ fen: s.fen, lastMove: s.from && { from: s.from, to: s.to }, check, animate: ply > 0 });
    const recent = plan.steps.slice(Math.max(1, ply - 5), ply + 1).map((st, i, arr) => {
      const n = plan.steps.indexOf(st), num = n % 2 === 1 ? `${(n + 1) / 2}. ` : '';
      return h('span' + (i === arr.length - 1 ? '.cur' : ''), num + st.san);
    }).filter((x, i) => ply > 0 || i < 0);
    moveLine.replaceChildren(...(ply === 0 ? [h('span.muted', 'Utgångsställningen')] : recent));
  }
  function step() {
    if (!alive) return;
    if (ply < plan.steps.length - 1) { ply++; show(); timer = setTimeout(step, ply === plan.steps.length - 1 ? 5200 : 1350); }
    else { gameIx++; ply = 0; prepare(); show(); timer = setTimeout(step, 1600); }
  }
  prepare(); show(); timer = setTimeout(step, 1200);
  const load = () => api('/api/stats').then((s) => { online.v.textContent = s.online; playing.v.textContent = s.playing; players.v.textContent = s.players; }).catch(() => {});
  load();
  const statTimer = setInterval(load, 15000);
  const el = h('section.hero',
    h('div.hero-text',
      h('div.kicker', h('span.rule'), 'Schack sedan 1500-talet. Online sedan i dag.'),
      h('h1', 'Spela schack ', h('em', 'online')),
      h('p.lead', 'Rankade partier mot spelare från hela världen, en turnering varje söndag, tusentals problem och analys av varje drag med Stockfish. Helt gratis.'),
      h('div.hero-cta',
        h('a.btn.primary.big-cta', { href: '/play', onclick: (e) => { e.preventDefault(); e.stopPropagation(); document.getElementById('online')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 'Spela online'),
        h('a.btn.outline', { href: '/bot' }, 'Mot datorn'),
        h('a.btn.outline', { href: '/puzzles/daily' }, 'Dagens problem')),
      h('div.hero-stats', online.el, playing.el, players.el)),
    h('div.hero-art',
      h('div.hero-glow'),
      h('div.hero-stage', h('div.hero-board', board.el)),
      h('div.hero-info', caption, moveLine)));
  return { el, destroy() { alive = false; clearTimeout(timer); clearInterval(statTimer); } };
}

// Guldbanner för veckoturneringen med nedräkning och belöning.
function weeklyBanner() {
  const el = h('section.weekly');
  let data = null, offset = 0, timer = null;
  const clock = h('div.countdown');
  const unit = (n, label) => h('div', h('strong', String(n).padStart(2, '0')), h('span', label));
  function tick() {
    const t = data?.tournament;
    if (!t) return;
    const now = Date.now() + offset;
    if (t.status === 'running') { clock.replaceChildren(h('div.livebadge', h('span.livedot'), 'Pågår nu')); return; }
    const ms = Math.max(0, t.starts_at - now), s = Math.floor(ms / 1000);
    clock.replaceChildren(unit(Math.floor(s / 86400), 'dagar'), unit(Math.floor(s / 3600) % 24, 'tim'), unit(Math.floor(s / 60) % 60, 'min'), unit(s % 60, 'sek'));
  }
  function draw() {
    const t = data?.tournament;
    if (!t) { el.hidden = true; return; }
    el.hidden = false;
    const join = () => (state.user ? api(`/api/tournaments/${t.id}/join`, {}).then(() => go(`/tournament/${t.id}`)).catch((e) => alert(e.message)) : go('/login'));
    el.replaceChildren(
      h('div.weekly-crown', icon('crown', 64)),
      h('div.weekly-main',
        h('span.eyebrow', 'Veckoturnering'),
        h('h2', t.name),
        h('p', `Arena ${t.tc} · ${t.duration} min · varje söndag kl. 18 · ${t.players} anmälda`),
        h('ul.rewards', h('li', icon('crown', 14), 'Krona vid namnet i en vecka'), h('li', icon('spark', 14), 'Exklusivt guldbräde'), h('li', icon('trophy', 14), 'Pokal och prestation')),
        data.lastWinner && h('p.muted', 'Förra veckans mästare: ', h('a.user', { href: `/profile/${encodeURIComponent(data.lastWinner.username)}` }, data.lastWinner.username))),
      h('div.weekly-side', clock,
        t.joined ? h('a.btn.primary', { href: `/tournament/${t.id}` }, icon('check', 16), ' Du är anmäld') : h('button.primary', { onclick: join }, 'Anmäl dig'),
        h('a.btn.outline', { href: `/tournament/${t.id}` }, 'Visa turneringen')));
    tick();
  }
  api('/api/weekly').then((d) => { data = d; offset = d.now - Date.now(); draw(); timer = setInterval(tick, 1000); }).catch(() => { el.hidden = true; });
  el.hidden = true;
  return { el, destroy() { clearInterval(timer); } };
}

// Kort på startsidan: partier som spelas just nu.
function liveCard() {
  const el = h('div.card', h('h2', 'Pågående partier'), h('p.muted', 'Laddar…'));
  api('/api/live').then(({ games }) => {
    el.replaceChildren(h('h2', 'Pågående partier'),
      games.length ? h('div.livelist', games.slice(0, 4).map((g) => h('a', { href: `/watch/${g.id}` }, `${g.white.name} – ${g.black.name}`, h('span', g.tc))))
        : h('p.muted', 'Inga partier spelas just nu.'),
      h('a.btn', { href: '/live' }, 'Visa alla'));
  }).catch(() => {});
  return el;
}
// Kort på startsidan: skapa en länk som en kompis kan öppna för att börja ett parti.
function inviteCard() {
  const tc = h('select', TCS.map(([t]) => h('option', { value: t, selected: t === '5+0' }, t)));
  const err = h('p.error');
  return h('div.card', h('h2', 'Utmana via länk'), h('p.muted', 'Skapa en länk och skicka den till en kompis. Partiet börjar när den öppnas.'),
    h('div.btnrow', tc, h('button.primary', {
      onclick: () => (state.user ? api('/api/invites', { tc: tc.value }).then(({ id }) => go(`/join/${id}`)).catch((e) => { err.textContent = e.message; }) : go('/login')),
    }, 'Skapa länk')), err);
}

// ---------- Onlineparti ----------
// Pågående partier för den inloggade spelaren, och länkar till dem.
export const liveGames = (except) => [...net.games.values()].filter((g) => !g.over && g.id !== except);
export function gameLinks(games) {
  return h('div.livelist', games.map((g) => {
    const opp = g.you === 'w' ? g.black : g.white, mine = g.turn === g.you;
    return h('a', { href: `/game/${g.id}` }, `${opp.name} · ${g.tc}${g.variant ? ' · ' + variantName(g.variant) : ''}`, h('span', mine ? 'Din tur' : 'Motståndarens tur'));
  }));
}

// Partiöversikt direkt efter partiet: träffsäkerhet, största misstaget och bästa draget. Servern analyserar
// rankade partier i bakgrunden, så översikten fylls i efter en liten stund.
const summaries = new Map();
function summaryBox(g, me) {
  if (summaries.has(g.id)) return summaries.get(g.id);
  const box = h('div.gamesummary', h('p.muted', 'Partiöversikt: motorn går igenom partiet…'));
  summaries.set(g.id, box);
  let tries = 0;
  const num = (ply) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}`;
  const poll = async () => {
    const r = await api(`/api/games/${g.id}/summary`).catch(() => null);
    if (!r) return;
    if (!r.ready) {
      if (r.queued && tries++ < 40) return setTimeout(poll, 4000);
      return box.replaceChildren(h('p.muted', 'Ingen snabböversikt för det här partiet. Analysera det för att se alla drag.'));
    }
    const mine = r[me], opp = r[me === 'w' ? 'b' : 'w'];
    box.replaceChildren(h('h4', 'Partiöversikt'),
      h('div.sumacc', h('div', h('strong', mine.acc != null ? mine.acc.toFixed(1) : '–'), h('small', 'Din träffsäkerhet')), h('div', h('strong', opp.acc != null ? opp.acc.toFixed(1) : '–'), h('small', 'Motståndarens'))),
      mine.best && h('p', h('span.dot', { style: { background: '#4a90d9' } }, '!'), ' Ditt bästa drag: ', h('strong', `${num(mine.best.ply)} ${mine.best.san}`)),
      mine.worst ? h('p', h('span.dot', { style: { background: '#d9362b' } }, '?'), ' Ditt största misstag: ', h('strong', `${num(mine.worst.ply)} ${mine.worst.san}`), mine.worst.best ? ` – bättre var ${mine.worst.best}` : '')
        : h('p', h('span.dot', { style: { background: '#6aa84f' } }, '✓'), ' Inga stora misstag. Bra spelat!'));
  };
  setTimeout(poll, 1500);
  return box;
}

export function onlineGameView(ctx, id) {
  const gameId = id || liveGames()[0]?.id;
  if (!gameId) { go('/play'); return { el: h('div') }; }
  if (!id) { history.replaceState(null, '', `/game/${gameId}`); }
  if (!net.games.has(gameId)) { // sidan laddades om: vänta på att servern skickar partiet
    const off = on((m) => { if (m.t === 'game' && m.game.id === gameId) ctx.refresh(); });
    const t = setTimeout(() => { if (!net.games.has(gameId)) go('/play'); }, 4000);
    return { el: h('div.card.narrow', h('p.muted', 'Hämtar partiet…')), destroy() { off(); clearTimeout(t); } };
  }
  const cur = () => net.games.get(gameId);
  let endSounded = !!cur().over;
  if (!cur().over && !cur().moves.length) playSound('start');
  const others = h('div.others');
  const screen = new GameScreen({
    onMove(from, to, promotion, drop) {
      const g = cur();
      if (!g || g.over) return;
      let mv;
      try { mv = screen.chess.move(drop ? { drop, to } : { from, to, promotion }); } catch { return; }
      const now = performance.now();
      g.clocks[g.you] -= now - g.at;
      g.at = now;
      g.turn = g.you === 'w' ? 'b' : 'w';
      g.moves.push(mv.san);
      send({ t: 'move', id: gameId, from, to, promotion, drop });
      refresh();
    },
  });

  function refresh() {
    const g = cur();
    if (!g) return;
    const me = g.you, opp = me === 'w' ? 'b' : 'w';
    const P = { w: { ...g.white, color: 'w' }, b: { ...g.black, color: 'b' } };
    if (g.over?.ratings) for (const c of ['w', 'b']) if (g.over.ratings[c]) P[c].rating = g.over.ratings[c][1];
    let panel;
    if (g.over) {
      if (!endSounded) { endSounded = true; playSound(endSound(g.over, me)); }
      const r = g.over.ratings?.[me];
      const diff = r ? r[1] - r[0] : 0;
      panel = [h('div.result',
        h('h3', resultText(g.over, me)),
        !r && g.over.result !== '*' && g.variant !== '960' && h('p.muted', 'Placeringsparti: din rating visas när du har spelat fem rankade partier.'),
        r && h('p.ratingchange', 'Rating: ', h('strong', r[1]), ' ', h('span.' + (diff >= 0 ? 'up' : 'down'), `${diff >= 0 ? '+' : ''}${diff}`)),
        g.over.result !== '*' && !g.variant && summaryBox(g, me),
        h('div.btnrow',
          g.over.result !== '*' && h('a.btn.primary', { href: `/review/${g.id}` }, 'Analysera partiet'),
          !g.tournament && g.over.result !== '*' && h('button', { onclick: () => send({ t: 'rematch', id: g.id }) }, 'Returmatch'),
          g.tournament
            ? h('a.btn', { href: `/tournament/${g.tournament}` }, 'Till turneringen')
            : h('button', { onclick: () => { net.games.delete(g.id); send({ t: 'seek', tc: g.tc, variant: g.variant }); go('/play'); } }, 'Nytt parti')))];
    } else {
      panel = [
        g.takebackOffer === opp && h('div.offer', 'Motståndaren vill ta tillbaka sitt senaste drag.',
          h('div.btnrow', h('button.primary', { onclick: () => send({ t: 'takeback', id: gameId }) }, 'Tillåt'), h('button', { onclick: () => send({ t: 'decline', id: gameId }) }, 'Avböj'))),
        g.drawOffer === opp && h('div.offer', 'Motståndaren erbjuder remi.',
          h('div.btnrow', h('button.primary', { onclick: () => send({ t: 'draw', id: gameId }) }, 'Acceptera'), h('button', { onclick: () => send({ t: 'decline', id: gameId }) }, 'Avböj'))),
        h('div.btnrow',
          g.drawOffer !== opp && h('button', { disabled: g.drawOffer === me, onclick: () => send({ t: 'draw', id: gameId }) }, g.drawOffer === me ? 'Remi erbjuden' : 'Erbjud remi'),
          g.takebackOffer !== opp && h('button', { disabled: g.takebackOffer === me || g.moves.length < (g.turn === me ? 2 : 1), onclick: () => send({ t: 'takeback', id: gameId }) }, g.takebackOffer === me ? 'Väntar på svar' : 'Ångra drag'),
          confirmButton('Ge upp', () => send({ t: 'resign', id: gameId }))),
      ];
    }
    screen.update({
      moves: g.moves, startFen: g.startFen || undefined, variant: g.variant, orientation: me, movable: !g.over && g.turn === me ? me : null,
      premovable: !g.over && g.turn !== me ? me : null,
      top: P[opp], bottom: P[me],
      clocks: { w: g.clocks.w, b: g.clocks.b, running: g.over ? null : g.turn, at: g.at },
      status: g.over ? 'Partiet är slut' : `${g.tc} · ${g.variant ? variantName(g.variant) : g.tournament ? 'turnering' : 'rankat'} · ${g.turn === me ? 'din tur' : 'motståndarens tur'}`,
      panel,
    });
    const rest = liveGames(gameId);
    others.replaceChildren(...(rest.length ? [h('h3', 'Dina andra partier'), gameLinks(rest)] : []));
  }
  refresh();
  screen.side.append(others);
  const chat = chatBox(`game:${gameId}`);
  screen.side.append(chat.el);
  const off = on((m) => { if (m.t === 'game') refresh(); });
  return { el: screen.el, destroy() { off(); chat.destroy(); screen.destroy(); if (cur()?.over) net.games.delete(gameId); } };
}

// ---------- Åskådare: följ ett pågående parti ----------
export function watchView(ctx, id) {
  const screen = new GameScreen({ onMove() {} });
  const wrap = h('div', h('div.card.narrow', h('p.muted', 'Hämtar partiet…')));
  let shown = false;
  const ask = () => send({ t: 'watch', id });
  const off = on((m) => {
    if (m.t === 'conn' && net.connected) ask();
    if (m.t !== 'watch') return;
    const g = m.game;
    if (!g) return wrap.replaceChildren(h('div.card.narrow', h('h2', 'Partiet pågår inte'), h('p.muted', 'Partiet är slut eller finns inte.'), h('a.btn', { href: '/live' }, 'Pågående partier')));
    if (!shown) { shown = true; wrap.replaceChildren(screen.el); }
    const P = { w: { ...g.white, color: 'w' }, b: { ...g.black, color: 'b' } };
    screen.update({
      moves: g.moves, startFen: g.startFen || undefined, variant: g.variant, orientation: 'w', movable: null, top: P.b, bottom: P.w,
      clocks: { w: g.clocks.w, b: g.clocks.b, running: g.over ? null : g.turn, at: g.at },
      status: g.over ? `Partiet är slut: ${g.over.result} (${REASONS[g.over.reason] || g.over.reason})` : `Du tittar · ${g.tc}`,
      panel: [g.over && g.over.result !== '*' && h('a.btn.primary', { href: `/review/${g.id}` }, 'Analysera partiet')],
    });
  });
  ask();
  const chat = chatBox(`game:${id}`, { readonly: true });
  screen.side.append(chat.el);
  if (!state.user) wrap.replaceChildren(h('div.card.narrow', h('h2', 'Titta på parti'), h('p.muted', 'Du behöver vara inloggad för att följa partier live.'), h('a.btn.primary', { href: '/login' }, 'Logga in')));
  return { el: wrap, destroy() { off(); send({ t: 'unwatch' }); chat.destroy(); screen.destroy(); } };
}

// ---------- Parti mot datorn ----------
let bot = null; // { cfg, color (spelarens färg), moves, over, thinking, savedId, draw, variant, startFen }

function chessFrom(moves, fen, variant = null) {
  const c = variant === '960' ? new Chess960(fen) : new Chess(fen);
  for (const san of moves) c.move(san);
  return c;
}

// Klocka mot datorn: dra av tiden för den som just drog och lägg till tillägget.
const BOT_TCS = [[null, 'Ingen klocka'], ['3+2', '3+2'], ['5+3', '5+3'], ['10+5', '10+5'], ['15+10', '15+10']];
function newBot(o) {
  const b = { moves: [], over: null, thinking: false, savedId: null, draw: null, ...o };
  if (b.tc) { const [m, i] = b.tc.split('+').map(Number); b.clocks = { w: m * 60000, b: m * 60000 }; b.inc = i * 1000; b.lastTs = performance.now(); }
  return b;
}
function clockMove(b, color) {
  if (!b.clocks || b.over) return;
  const now = performance.now();
  b.clocks[color] = Math.max(0, b.clocks[color] - (now - b.lastTs)) + b.inc;
  b.lastTs = now;
}
function botAfterMove(b) {
  const c = chessFrom(b.moves, b.startFen, b.variant);
  if (c.isCheckmate()) b.over = { result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  else if (c.isDraw()) {
    b.over = { result: '1/2-1/2', reason: c.isStalemate() ? 'stalemate' : c.isInsufficientMaterial() ? 'insufficient' : c.isThreefoldRepetition() ? 'repetition' : 'fifty' };
  }
  if (b.over) botFinish(b);
  else if (c.turn() !== b.color) botThink(b);
  b.draw?.();
}
async function botThink(b) {
  if (b.thinking) return;
  b.thinking = true;
  b.draw?.();
  const c = chessFrom(b.moves, b.startFen, b.variant);
  const mv = await botMove(b.cfg, c);
  b.thinking = false;
  if (bot !== b || b.over) return;
  // Spegelboten ger upp, som du brukar, när ställningen är hopplös.
  if (b.cfg.mirror && mv.eval != null && mirrorShouldResign(b.cfg.mirror, mv.eval, b)) {
    b.over = { result: b.color === 'w' ? '1-0' : '0-1', reason: 'resign' };
    b.note = `${b.cfg.name} gav upp.`;
    botFinish(b, { botResigned: true });
    b.draw?.();
    return;
  }
  clockMove(b, c.turn());
  b.moves.push(c.move(mv).san);
  b.playerOffer = false;
  if (b.cfg.mirror && mv.eval != null && mirrorShouldOfferDraw(b.cfg.mirror, mv.eval, Math.ceil(b.moves.length / 2), b)) b.botOffer = true;
  botAfterMove(b);
}
function botFinish(b, extra = {}) {
  const resigned = extra === true || !!extra.resigned;
  playSound(endSound(b.over, b.color));
  if (state.user && (!b.startFen || b.variant === '960') && b.moves.length >= 2) {
    api('/api/games/bot', { moves: b.moves, playerColor: b.color, botName: b.cfg.name, botRating: b.cfg.rating, resigned, botResigned: !!extra.botResigned, drawAgreed: !!extra.drawAgreed, timeout: extra.timeout || null, variant: b.variant, startFen: b.variant === '960' ? b.startFen : undefined })
      .then((r) => { b.savedId = r.id; b.draw?.(); })
      .catch(() => {});
  }
}

// Tränarläget: innan datorn svarar kontrolleras spelarens drag. Är det ett misstag eller en blunder visas varför,
// och man kan ta tillbaka draget. Samma förklaringar som i partianalysen.
const winPct = (s) => (s.mate != null ? (s.mate > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.cp)) - 1));
async function coachCheck(b, mv, fenBefore, fenXBefore, chessAfter) {
  b.checking = true;
  b.draw?.();
  try {
    const eng = getEngine(), is960 = b.variant === '960';
    const line = (r) => { const l = r.lines[0] || { cp: 0, pv: [] }; return { score: { cp: l.cp, mate: l.mate }, pv: l.pv }; };
    const before = line(await eng.search(is960 ? fenXBefore : fenBefore, { depth: 12, chess960: is960 }));
    const after = chessAfter.isGameOver() ? null : line(await eng.search(is960 ? chessAfter.fenX() : chessAfter.fen(), { depth: 12, chess960: is960 }));
    if (bot !== b || b.over) return;
    const loss = after ? winPct(before.score) - (100 - winPct(after.score)) : 0;
    if (loss >= 12) {
      const { badReasons, bestReasons } = await import('./explain.js');
      let why = [], bestWhy = [], best = null;
      try { why = badReasons({ mv, fenBefore, fenAfter: chessAfter.fen(), before, after }); } catch { /* ingen förklaring */ }
      try { bestWhy = bestReasons({ fenBefore, before, ply: b.moves.length - 1, threatMate: after?.score?.mate > 0 }); } catch { /* */ }
      try { const t = new Chess(fenBefore), u = before.pv[0]; best = t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { /* */ }
      b.coachWarn = { san: mv.san, kind: loss >= 20 ? 'en blunder' : 'ett misstag', why, best, bestWhy };
    }
  } finally { b.checking = false; }
  if (b.coachWarn) b.draw?.();
  else botAfterMove(b);
}

export function botView(ctx) {
  if (!bot) return botSetup(ctx);
  const b = bot;
  // Klockan: den som har tiden igång och når noll förlorar.
  const flagTimer = setInterval(() => {
    if (!b.clocks || b.over || bot !== b) return;
    const turn = chessFrom(b.moves, b.startFen, b.variant).turn(), left = b.clocks[turn] - (performance.now() - b.lastTs);
    if (left > 0) return;
    b.clocks[turn] = 0;
    b.over = { result: turn === 'w' ? '0-1' : '1-0', reason: 'timeout' };
    b.note = turn === b.color ? 'Din tid tog slut.' : `${b.cfg.name}s tid tog slut.`;
    botFinish(b, { timeout: turn });
    b.draw?.();
  }, 200);
  const meName = state.user?.username || 'Gäst';
  const screen = new GameScreen({
    onMove(from, to, promotion) {
      if (b.over || b.thinking || b.checking || b.coachWarn) return;
      const fenBefore = screen.chess.fen(), fenX = screen.chess.fenX?.();
      let mv;
      try { mv = screen.chess.move({ from, to, promotion }); } catch { return; }
      b.botOffer = false; // ett drag är ett nej till botens remierbjudande
      clockMove(b, b.color);
      b.moves.push(mv.san);
      if (b.coach) return coachCheck(b, mv, fenBefore, fenX, screen.chess);
      botAfterMove(b);
    },
  });
  const players = () => {
    const me = { name: meName, rating: state.user?.provisional ? null : state.user?.rating, title: state.user?.title, country: state.user?.country, avatar: state.user?.avatar, color: b.color };
    const it = { name: b.cfg.name, rating: b.cfg.rating, color: b.color === 'w' ? 'b' : 'w' };
    return { me, it };
  };
  b.draw = () => {
    const { me, it } = players();
    const turn = chessFrom(b.moves, b.startFen, b.variant).turn();
    let panel;
    if (b.over) {
      panel = [h('div.result', h('h3', resultText(b.over, b.color)),
        b.note && h('p', b.note),
        h('p.muted', state.user ? 'Partier mot datorn påverkar inte din rating.' : 'Logga in för att spara dina partier.'),
        h('div.btnrow',
          (!b.startFen || b.variant === '960') && h('button.primary', {
            onclick: () => {
              const [white, black] = b.color === 'w' ? [me, it] : [it, me];
              state.review = { moves: [...b.moves], white, black, result: b.over.result, reason: b.over.reason, variant: b.variant, startFen: b.variant === '960' ? b.startFen : undefined };
              go(b.savedId ? `/review/${b.savedId}` : '/review/local');
            },
          }, 'Analysera partiet'),
          h('button', { onclick: () => { bot = null; ctx.refresh(); } }, 'Nytt parti')))];
    } else {
      const agree = () => { b.botOffer = false; b.over = { result: '1/2-1/2', reason: 'agreement' }; botFinish(b, { drawAgreed: true }); b.draw(); };
      panel = [
        b.checking && h('p.muted', 'Tränaren tittar på ditt drag…'),
        b.coachWarn && h('div.offer.coachwarn', h('strong', `Tränaren: ${b.coachWarn.san} är ${b.coachWarn.kind}.`),
          b.coachWarn.why.length > 0 && h('ul.why', b.coachWarn.why.slice(0, 2).map((t) => h('li', t))),
          b.coachWarn.best && h('p', 'Bättre var ', h('strong', b.coachWarn.best), '.'),
          b.coachWarn.bestWhy.length > 0 && h('ul.why.best', b.coachWarn.bestWhy.map((t) => h('li', t))),
          h('div.btnrow', h('button.primary', { onclick: () => { b.moves.pop(); b.coachWarn = null; b.draw(); } }, 'Ta tillbaka draget'),
            h('button', { onclick: () => { b.coachWarn = null; botAfterMove(b); } }, 'Spela ändå'))),
        b.botOffer && h('div.offer', `${b.cfg.name} erbjuder remi.`,
          h('div.btnrow', h('button.primary', { onclick: agree }, 'Acceptera'), h('button', { onclick: () => { b.botOffer = false; b.draw(); } }, 'Avböj'))),
        b.note && h('p.muted', b.note),
        h('div.btnrow',
        h('button', {
          disabled: b.thinking || b.playerOffer || b.moves.length < 10,
          title: 'Remi kan erbjudas efter fem drag',
          onclick: async () => {
            // Boten svarar utifrån ställningen: står den bättre spelar den vidare. Spegelboten svarar som du brukar.
            b.playerOffer = true; b.note = `${b.cfg.name} funderar på remierbjudandet…`; b.draw();
            const c = chessFrom(b.moves, b.startFen, b.variant), is960 = typeof c.fenX === 'function';
            const r = await getEngine().search(is960 ? c.fenX() : c.fen(), { depth: 10, chess960: is960 });
            if (bot !== b || b.over) return;
            const l = r.lines[0] || { cp: 0 };
            let ev = l.mate != null ? (l.mate > 0 ? 10000 : -10000) : l.cp;
            if (c.turn() === b.color) ev = -ev; // värderingen gäller sidan vid draget – vänd den till botens sida
            const yes = b.cfg.mirror ? mirrorAcceptsDraw(b.cfg.mirror, ev) : ev <= 30;
            if (yes) { b.note = `${b.cfg.name} tackade ja till remi.`; agree(); } else { b.note = `${b.cfg.name} tackade nej till remi.`; b.draw(); }
          },
        }, 'Erbjud remi'),
        h('button', {
          disabled: b.thinking || b.moves.length < (b.color === 'w' ? 2 : 3),
          onclick: () => { b.moves.splice(-2); Object.assign(b, { botOffer: false, playerOffer: false, note: null, lowCount: 0, evenCount: 0, coachWarn: null }); if (b.clocks) b.lastTs = performance.now(); b.draw(); },
        }, 'Ångra drag'),
        confirmButton('Ge upp', () => {
          b.over = { result: b.color === 'w' ? '0-1' : '1-0', reason: 'resign' };
          botFinish(b, { resigned: true });
          b.draw();
        }))].filter(Boolean);
    }
    screen.update({
      moves: b.moves, startFen: b.startFen, variant: b.variant, orientation: b.color, movable: !b.over && !b.thinking && !b.checking && !b.coachWarn && turn === b.color ? b.color : null,
      premovable: !b.over && !b.coach && (b.thinking || turn !== b.color) ? b.color : null,
      top: it, bottom: me, clocks: b.clocks ? { w: b.clocks.w, b: b.clocks.b, running: b.over ? null : turn, at: b.lastTs } : null,
      status: (b.variant === '960' ? 'Chess960 · ' : '') + (b.tc ? `${b.tc} · ` : '') + (b.coach ? 'tränarläge · ' : '') + (b.over ? 'Partiet är slut' : b.thinking ? `${b.cfg.name} tänker…` : 'Din tur'),
      panel,
    });
  };
  b.draw();
  if (!b.over && !b.thinking && chessFrom(b.moves, b.startFen, b.variant).turn() !== b.color) botThink(b);
  return { el: screen.el, destroy() { b.draw = null; clearInterval(flagTimer); screen.destroy(); } };
}

// Startar ett parti mot datorn från en given ställning (används av slutspelsträningen).
export function startBotGame({ cfg, color, startFen }) {
  bot = newBot({ cfg, color, startFen });
  playSound('start');
  go('/bot');
}

// Spelar mot en spelares spegelbot (används även från profilsidan).
export function startMirrorGame(profile, variant = null, color = null) {
  const is960 = variant === '960';
  const cfg = { name: `Spegel: ${profile.owner}`, rating: mirrorRating(profile, is960), mirror: profile };
  const mine = color || (Math.random() < 0.5 ? 'w' : 'b');
  bot = newBot({ cfg, color: mine, variant: is960 ? '960' : null, startFen: is960 ? random960Fen() : undefined, tc: botCoach ? null : botTc, coach: botCoach });
  playSound('start');
  go('/bot');
}

let botVariant = null; // null = vanligt schack, '960' = Chess960
let botTc = null, botCoach = false; // betänketid och tränarläge
function botSetup(ctx) {
  let chosen = BOTS[5], color = 'w', mirror = undefined;
  const el = h('div.card.wide');
  if (state.user) api(`/api/mirror/${encodeURIComponent(state.user.username)}`).then((r) => { mirror = r.mirror; draw(); }).catch(() => {});
  const mirrorCard = () => {
    if (!state.user) return h('div.mirrorcard', h('h3', 'Spegelboten'), h('p.muted', 'Logga in för att skapa en bot som lär sig spela precis som du.'));
    if (mirror === undefined) return h('div.mirrorcard', h('p.muted', 'Laddar spegelboten…'));
    if (!mirror) {
      return h('div.mirrorcard', h('h3', icon('users', 18), ' Din spegelbot'),
        h('p', 'En motståndare som lär sig spela som du. Den börjar helt blind och tittar inte på dina gamla partier – den lär sig bara av de partier du spelar från och med att du skapar den: vilka öppningar du väljer, hur ofta du slår och schackar, när du rockerar och hur exakt du spelar. Ju mer du spelar, desto mer lik dig blir den.'),
        h('button.primary', { onclick: () => api('/api/mirror', {}).then((r) => { mirror = r.mirror; draw(); }).catch((e) => alert(e.message)) }, 'Skapa min spegelbot'));
    }
    const s = mirror.style;
    return h('div.mirrorcard',
      h('h3', icon('users', 18), ' Din spegelbot'),
      h('p.muted', `Skapad ${new Date(mirror.createdAt).toLocaleDateString('sv-SE')} · har lärt sig av ${s.games} ${s.games === 1 ? 'parti' : 'partier'} och ${s.moves} av dina drag · ${mirror.positions} ställningar i din öppningsbok · spelar på din nivå (${mirrorRating(mirror, botVariant === '960')})`),
      h('ul.why', describeStyle(s).map((t) => h('li', t))),
      h('div.btnrow.left',
        h('button.primary', { onclick: () => startMirrorGame(mirror, botVariant, color === 'r' ? null : color) }, botVariant === '960' ? 'Spela Chess960 mot spegelboten' : 'Spela mot spegelboten'),
        h('a.btn.small', { href: '/mirrormatch' }, 'Spegelbot mot spegelbot'),
        h('button.small', { onclick: () => confirm('Börja om från noll? Spegelboten glömmer allt den har lärt sig och börjar lära sig igen från och med nu.') && api('/api/mirror', {}).then((r) => { mirror = r.mirror; draw(); }) }, 'Börja om från noll')));
  };
  const custom = h('input.num', { type: 'number', min: 250, max: 3200, step: 50, value: 1500 });
  const draw = () => {
    el.replaceChildren(
      h('h2', 'Spela mot datorn'),
      h('div.tabs.small', [[null, 'Vanligt schack'], ['960', 'Chess960']].map(([v, label]) => h('button' + (botVariant === v ? '.active' : ''), { onclick: () => { botVariant = v; draw(); } }, label))),
      botVariant === '960' ? h('p.muted', 'Chess960: pjäserna på första raden ställs upp slumpvis. Alla motståndare, även spegelboten, kan spela det.') : '',
      mirrorCard(),
      h('h3', 'Välj motståndare'),
      h('div.botgrid', BOTS.map((b) =>
        h('button.bot' + (b === chosen ? '.active' : ''), { onclick: () => { chosen = b; draw(); } },
          h('strong', b.name), h('span.prating', b.rating), h('span.muted', b.desc)))),
      h('h3', 'Egen styrka'),
      h('form.inline', { onsubmit: (e) => { e.preventDefault(); chosen = botFromElo(Math.max(250, Math.min(3200, Math.round(Number(custom.value)) || 1200))); draw(); } },
        custom, h('button', { type: 'submit' }, 'Välj den styrkan')),
      h('h3', 'Betänketid'),
      h('div.tabs.small.wrap', BOT_TCS.map(([v, label]) => h('button' + (botTc === v && !botCoach ? '.active' : ''), { disabled: botCoach, onclick: () => { botTc = v; draw(); } }, label))),
      h('label.check', h('input', { type: 'checkbox', checked: botCoach, onchange: (e) => { botCoach = e.target.checked; draw(); } }),
        ' Tränarläge: varnar när du är på väg att göra ett misstag och förklarar varför (utan klocka)'),
      h('h3', 'Din färg'),
      h('div.btnrow', [['w', 'Vit'], ['r', 'Slumpa'], ['b', 'Svart']].map(([c, label]) =>
        h('button' + (color === c ? '.active' : ''), { onclick: () => { color = c; draw(); } }, label))),
      h('button.primary.big', {
        onclick: () => {
          const mine = color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
          bot = newBot({ cfg: chosen, color: mine, variant: botVariant, startFen: botVariant === '960' ? random960Fen() : undefined, tc: botCoach ? null : botTc, coach: botCoach });
          playSound('start');
          ctx.refresh();
        },
      }, `Spela mot ${chosen.name}`));
  };
  draw();
  return { el };
}
