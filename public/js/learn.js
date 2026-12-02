// Lektioner för nybörjare (interaktiva uppgifter på brädet) och brädseende (hitta rutan, namnge rutan).
import { Chess } from '/vendor/chess.js';
import { h, state, playSound, moveSound, icon, settings } from './util.js';
import { Board } from './board.js';
// Fyller ett element; tomma värden (null, false) hoppas över i stället för att visas som text.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

// Varje uppgift: fen, text och antingen goal: 'mate' (vilket matt som helst) eller accept: [drag] / line: [mitt, svar, mitt …].
export const LESSONS = [
  { id: 'pieces', title: 'Hur pjäserna går', intro: 'Varje pjäs rör sig på sitt eget sätt. Slå den svarta pjäsen i varje uppgift.', tasks: [
    { fen: '7k/p7/8/8/R7/8/8/7K w - - 0 1', text: 'Tornet går rakt fram, bakåt och åt sidorna, hur långt som helst. Slå bonden.', accept: ['Rxa7'] },
    { fen: '4k3/6p1/8/8/8/2B5/8/4K3 w - - 0 1', text: 'Löparen går diagonalt och stannar alltid på samma färg. Slå bonden.', accept: ['Bxg7'] },
    { fen: '4k3/8/8/7p/8/8/8/3QK3 w - - 0 1', text: 'Damen är starkast: hon går både som tornet och löparen. Slå bonden.', accept: ['Qxh5'] },
    { fen: '4k3/8/8/8/8/2p5/8/1N2K3 w - - 0 1', text: 'Springaren hoppar i ett L: två steg åt ett håll och ett åt sidan. Den kan hoppa över andra pjäser. Slå bonden.', accept: ['Nxc3'] },
    { fen: '7k/8/8/3p4/4K3/8/8/8 w - - 0 1', text: 'Kungen går ett steg åt vilket håll som helst. Slå bonden.', accept: ['Kxd5'] },
    { fen: '4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 1', text: 'Bonden går rakt fram men slår snett framåt. Slå springaren.', accept: ['exd5'] },
  ] },
  { id: 'mate', title: 'Schack och matt', intro: 'Schack betyder att kungen är anfallen. Kan kungen inte undkomma är det matt, och partiet är slut. Hitta matt i ett drag.', tasks: [
    { fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', text: 'Kungen är instängd bakom sina egna bönder. Sätt matt på sista raden.', goal: 'mate' },
    { fen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1', text: 'Kungen och damen samarbetar. Sätt matt.', goal: 'mate' },
    { fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', text: 'Kungen är omringad av sina egna pjäser. Springaren kan sätta kvävningsmatt.', goal: 'mate' },
    { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', text: 'Den svaga punkten f7 skyddas bara av kungen. Sätt matt.', goal: 'mate' },
  ] },
  { id: 'tactics', title: 'Taktik', intro: 'Taktik är korta drag-följder som vinner material. Här är de vanligaste mönstren.', tasks: [
    { fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', text: 'Gaffel: en pjäs anfaller två saker samtidigt. Ge schack och anfall tornet på samma gång.', line: ['Nc7+', 'Kd7', 'Nxa8'] },
    { fen: '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', text: 'Bindning: springaren får inte flytta, för då står kungen i schack. Bind den med löparen.', accept: ['Bb5'] },
    { fen: '1q6/8/8/1k6/8/8/6K1/7R w - - 0 1', text: 'Spett: anfall kungen så att den måste flytta, och slå sedan damen bakom.', line: ['Rb1+', 'Kc6', 'Rxb8'] },
    { fen: 'q3k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1', text: 'Avdragsschack: flytta löparen så att tornet ger schack, och slå samtidigt något.', accept: ['Bxa8+'] },
  ] },
  { id: 'opening', title: 'Öppningens grunder', intro: 'I öppningen vill du ta plats i centrum, få ut pjäserna och få kungen i säkerhet.', tasks: [
    { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', text: 'Ta plats i centrum med en bonde.', accept: ['e4', 'd4'] },
    { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', text: 'Utveckla en springare mot centrum.', accept: ['Nf3', 'Nc3'] },
    { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', text: 'Utveckla löparen till ett aktivt fält.', accept: ['Bc4', 'Bb5'] },
    { fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', text: 'Rockera kort: kungen hamnar i säkerhet och tornet kommer in i spelet. Flytta kungen två steg mot tornet.', accept: ['O-O'] },
  ] },
  { id: 'endgame', title: 'Slutspel', intro: 'När få pjäser är kvar handlar det om att göra dam av en bonde och att sätta matt med få pjäser.', tasks: [
    { fen: '8/4P3/8/8/8/8/k7/4K3 w - - 0 1', text: 'En bonde som når sista raden förvandlas. Gör den till en dam.', accept: ['e8=Q', 'e8=Q+'] },
    { fen: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', text: 'Dam och kung mot ensam kung. Sätt matt.', goal: 'mate' },
    { fen: '4k3/8/4K3/8/8/8/8/R7 w - - 0 1', text: 'Torn och kung mot ensam kung: tryck kungen mot kanten och sätt matt.', goal: 'mate' },
  ] },
];

const progressKey = 'lessons';
const loadProgress = () => { try { return JSON.parse(localStorage.getItem(progressKey) || '{}'); } catch { return {}; } };
const saveProgress = (p) => { try { localStorage.setItem(progressKey, JSON.stringify(p)); } catch { /* inget utrymme */ } };

export function learnView(ctx, lessonId) {
  const progress = loadProgress();
  if (!lessonId) {
    return {
      el: h('div.learn',
        h('div.card.wide', h('h2', 'Lär dig schack'), h('p.muted', 'Korta lektioner med uppgifter på brädet. Börja från början om du är ny, eller hoppa direkt till det du vill öva på.')),
        h('div.lobby', LESSONS.map((l, i) => {
          const solved = (progress[l.id] || []).length, total = l.tasks.length;
          return h('div.card.lesson',
            h('span.lessonnum', `Lektion ${i + 1}`), h('h2', l.title), h('p.muted', l.intro),
            h('div.lessonbar', h('b', { style: { width: `${(100 * solved) / total}%` } })),
            h('small.muted', `${solved} av ${total} uppgifter klara`),
            h('a.btn.primary', { href: `/learn/${l.id}` }, solved >= total ? 'Repetera' : solved ? 'Fortsätt' : 'Börja'));
        })),
        h('div.card.wide', h('h2', 'Brädseende'), h('p.muted', 'Lär dig rutornas namn och se brädet framför dig utan att titta.'), h('a.btn', { href: '/vision' }, 'Öva brädseende'))),
    };
  }
  const lesson = LESSONS.find((l) => l.id === lessonId);
  if (!lesson) return { el: h('div.card', h('h2', 'Lektionen finns inte'), h('a.btn', { href: '/learn' }, 'Till lektionerna')) };
  let index = Math.min((progress[lesson.id] || []).length, lesson.tasks.length - 1), chess, step, done, locked;
  const msg = h('p.lessonmsg'), side = h('div.side.flat');
  const board = new Board({
    movableColor: () => (!done && !locked ? chess.turn() : null),
    targets: (sq) => chess.moves({ square: sq, verbose: true }).map((m) => m.to),
    onMove(from, to, promotion) {
      let mv;
      try { mv = chess.move({ from, to, promotion }); } catch { return; }
      const task = lesson.tasks[index];
      const ok = task.goal === 'mate' ? chess.isCheckmate()
        : task.line ? mv.san.replace(/[+#]/g, '') === task.line[step].replace(/[+#]/g, '')
          : task.accept.some((a) => a.replace(/[+#]/g, '') === mv.san.replace(/[+#]/g, ''));
      playSound(moveSound(mv));
      if (!ok) {
        msg.className = 'lessonmsg bad'; msg.textContent = 'Inte riktigt. Försök igen!';
        locked = true;
        draw(mv);
        setTimeout(() => { chess.undo(); locked = false; draw(); }, 700);
        return;
      }
      if (task.line && step + 1 < task.line.length) { // motståndarens svar, sedan nästa drag i linjen
        step += 2;
        msg.className = 'lessonmsg good'; msg.textContent = 'Bra! Fortsätt.';
        locked = true;
        draw(mv);
        setTimeout(() => { const r = chess.move(task.line[step - 1]); playSound(moveSound(r)); locked = false; draw(r); }, 600);
        return;
      }
      done = true;
      const p = loadProgress();
      p[lesson.id] = [...new Set([...(p[lesson.id] || []), index])];
      saveProgress(p);
      msg.className = 'lessonmsg good'; msg.textContent = chess.isCheckmate() ? 'Schackmatt! Snyggt.' : 'Rätt! Snyggt.';
      draw(mv);
    },
  });
  function load(i) {
    index = i; chess = new Chess(lesson.tasks[i].fen); step = 0; done = false; locked = false;
    msg.className = 'lessonmsg'; msg.textContent = '';
    draw();
  }
  function draw(last) {
    board.set({ fen: chess.fen(), orientation: 'w', lastMove: last && { from: last.from, to: last.to }, animate: !!last });
    const t = lesson.tasks[index], solved = new Set(loadProgress()[lesson.id] || []);
    fill(side, 
      h('a.muted.back', { href: '/learn' }, '‹ Alla lektioner'),
      h('h2', lesson.title),
      h('div.taskdots', lesson.tasks.map((_, i) => h('button.taskdot' + (i === index ? '.current' : '') + (solved.has(i) ? '.solved' : ''), { onclick: () => load(i), title: `Uppgift ${i + 1}` }, i + 1))),
      h('p.lessontext', t.text), msg,
      h('div.btnrow.left',
        done && index + 1 < lesson.tasks.length && h('button.primary', { onclick: () => load(index + 1) }, 'Nästa uppgift'),
        done && index + 1 >= lesson.tasks.length && (() => {
          const next = LESSONS[LESSONS.indexOf(lesson) + 1];
          return next ? h('a.btn.primary', { href: `/learn/${next.id}` }, `Nästa lektion: ${next.title}`) : h('a.btn.primary', { href: '/puzzles' }, 'Fortsätt med schackproblem');
        })(),
        !done && h('button', { onclick: () => load(index) }, 'Börja om uppgiften'),
        !done && h('button', {
          onclick: () => {
            const t2 = lesson.tasks[index];
            const hint = t2.line ? t2.line[step] : t2.accept ? t2.accept[0] : chess.moves({ verbose: true }).find((m) => { chess.move(m.san); const mate = chess.isCheckmate(); chess.undo(); return mate; })?.san;
            msg.className = 'lessonmsg'; msg.textContent = hint ? `Tips: ${hint}` : '';
          },
        }, 'Visa tips')));
  }
  load(index);
  return { el: h('div.game-layout', h('div.board-col.solo', board.el), side) };
}

// ---------- Brädseende ----------
const FILES = 'abcdefgh';
const randomSquare = () => FILES[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8));
export function visionView() {
  let mode = 'find', orientation = 'w', running = false, score = 0, misses = 0, target = null, endAt = 0, timer = null, mark = null, options = [];
  const best = () => { try { return JSON.parse(localStorage.getItem('vision') || '{}'); } catch { return {}; } };
  const board = new Board({});
  const side = h('div.side.flat');
  const big = h('div.visiontarget');
  const clock = h('span.visionclock');
  board.el.addEventListener('pointerdown', (e) => {
    if (!running || mode !== 'find') return;
    const sq = board.squareAt(e);
    if (!sq) return;
    if (sq === target) { score++; playSound('move'); next(); } else { misses++; playSound('lowtime'); flash(sq); }
  });
  function flash(sq) { board.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', orientation, lastMove: { from: sq, to: sq, color: '#d9362b' } }); setTimeout(() => paint(), 250); }
  function paint() {
    board.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', orientation, lastMove: mode === 'name' && mark ? { from: mark, to: mark, color: '#c8922a' } : null });
    big.textContent = running && mode === 'find' ? target : '';
  }
  function next() {
    if (mode === 'find') { let s; do s = randomSquare(); while (s === target); target = s; }
    else {
      let s; do s = randomSquare(); while (s === mark); mark = s;
      const set = new Set([mark]);
      while (set.size < 4) set.add(randomSquare());
      options = [...set].sort(() => Math.random() - 0.5);
    }
    paint(); render();
  }
  function start() {
    running = true; score = 0; misses = 0; endAt = Date.now() + 30000;
    clearInterval(timer);
    timer = setInterval(() => {
      const left = Math.max(0, endAt - Date.now());
      clock.textContent = `${Math.ceil(left / 1000)} s`;
      if (!left) stop();
    }, 100);
    next();
  }
  function stop() {
    running = false; clearInterval(timer); mark = null;
    const b = best(), key = `${mode}-${orientation}`;
    if (score > (b[key] || 0)) { b[key] = score; try { localStorage.setItem('vision', JSON.stringify(b)); } catch { /* */ } }
    paint(); render();
  }
  function render() {
    const b = best(), key = `${mode}-${orientation}`;
    fill(side, 
      h('h2', 'Brädseende'),
      h('div.tabs.small', [['find', 'Hitta rutan'], ['name', 'Namnge rutan']].map(([k, l]) => h('button' + (mode === k ? '.active' : ''), { disabled: running, onclick: () => { mode = k; paint(); render(); } }, l))),
      h('p.muted', mode === 'find' ? 'En ruta visas. Klicka på den på brädet så snabbt du kan. Du har 30 sekunder.' : 'En ruta lyses upp. Välj rätt namn så snabbt du kan. Du har 30 sekunder.'),
      h('label.check', h('input', { type: 'checkbox', checked: orientation === 'b', disabled: running, onchange: (e) => { orientation = e.target.checked ? 'b' : 'w'; paint(); render(); } }), ' Se brädet från svarts sida'),
      running ? h('div.visionrun', clock, h('strong', `${score} rätt`), misses ? h('span.muted', ` · ${misses} fel`) : null)
        : h('div', score || misses ? h('p', h('strong', `${score} rätt`), ` och ${misses} fel.`) : null, h('button.primary', { onclick: start }, score || misses ? 'Spela igen' : 'Starta')),
      running && mode === 'name' && h('div.nameopts', options.map((o) => h('button', {
        onclick: () => { if (o === mark) { score++; playSound('move'); } else { misses++; playSound('lowtime'); } next(); },
      }, o))),
      h('p.muted', `Ditt rekord: ${b[key] || 0}`),
      h('h3', 'Blindschack'),
      h('p.muted', 'Spela utan att se pjäserna. Slå på "Dölj pjäserna" under brädet i ett parti, eller börja här mot datorn.'),
      h('a.btn', { href: '/bot?blind=1' }, 'Blindschack mot datorn'));
  }
  paint(); render();
  return { el: h('div.game-layout', h('div.board-col.solo.visionboard', big, board.el), side), destroy() { clearInterval(timer); } };
}
