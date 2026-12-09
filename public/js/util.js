// Små hjälpfunktioner som delas av hela klienten.
export const state = { user: null, review: null, training: null, after: null };

// Inställningar som sparas i webbläsaren (per enhet).
export const BOARD_THEMES = {
  marmor: ['Marmor', '#f1e7cf', '#b07f56'], oliv: ['Oliv', '#ecebd0', '#7d9a5f'], hav: ['Hav', '#e6ebf0', '#6f8fad'],
  sten: ['Sten', '#e6e3dc', '#8f8a80'], valnot: ['Valnöt', '#e9cfa6', '#9c6a3c'],
  guld: ['Guld', '#f6e7b4', '#b8862b'], // belöning: bara för den som har vunnit en veckoturnering
  tra: ['Trä', '#e6c79c', '#a8703f', 'wood'], ebenholts: ['Ebenholts', '#dcc6a3', '#4f3626', 'wood'], rosentra: ['Rosenträ', '#ecd0b2', '#8e4c3b', 'wood'],
  vitmarmor: ['Vit marmor', '#efece6', '#9da3a8', 'marble'], skiffer: ['Skiffer', '#cfd2d6', '#5c636c', 'slate'],
  turnering: ['Turnering', '#eeeed2', '#769656'], is: ['Is', '#e3edf6', '#8eb0cf'], vin: ['Vinröd', '#f1dfc8', '#8a2f2f'],
};
// Pjäsuppsättningar. Alla bygger på fria pjäsritningar (se sidfoten); några är omfärgade varianter av Cburnett.
export const PIECE_SETS = { cburnett: 'Klassisk', staunty: 'Staunty', elfenben: 'Elfenben och ebenholts', rodguld: 'Rött och guld', silver: 'Silver och skiffer' };
// Ikoner som ritas av sidan själv (24×24, linjer i textfärgen). Inga emojis, så de ser likadana ut överallt.
const ICONS = {
  crown: [['path', { d: 'M3.5 17.5h17l1-10-5.2 4.3L12 4.5l-4.3 7.3L2.5 7.5z', fill: 'currentColor', stroke: 'none' }], ['path', { d: 'M4 20.5h16', 'stroke-width': 2.2 }]],
  trophy: [['path', { d: 'M7 3.5h10v4.5a5 5 0 0 1-10 0z' }], ['path', { d: 'M7 5.5H4v1.5a4 4 0 0 0 3.6 4M17 5.5h3v1.5a4 4 0 0 1-3.6 4M12 13v4M8 20.5h8M9.5 17h5v3.5h-5z' }]],
  medal: [['path', { d: 'M8 3l4 7 4-7' }], ['circle', { cx: 12, cy: 15.5, r: 5 }], ['path', { d: 'M12 13l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z', fill: 'currentColor', stroke: 'none' }]],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6' }]],
  moon: [['path', { d: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z' }]],
  settings: [['path', { d: 'M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1' }], ['circle', { cx: 15, cy: 6.5, r: 2 }], ['circle', { cx: 9, cy: 12, r: 2 }], ['circle', { cx: 17, cy: 17.5, r: 2 }]],
  first: [['path', { d: 'M17.5 6l-6 6 6 6M7 6v12' }]],
  prev: [['path', { d: 'M15 6l-6 6 6 6' }]],
  next: [['path', { d: 'M9 6l6 6-6 6' }]],
  last: [['path', { d: 'M6.5 6l6 6-6 6M17 6v12' }]],
  flip: [['path', { d: 'M7.5 20V4M4.5 7l3-3 3 3M16.5 4v16M13.5 17l3 3 3-3' }]],
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5', 'stroke-width': 2.2 }]],
  spark: [['path', { d: 'M12 3l1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9z', fill: 'currentColor', stroke: 'none' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
  tv: [['rect', { x: 3, y: 6, width: 18, height: 12.5, rx: 2 }], ['path', { d: 'M8.5 2.5L12 6l3.5-3.5M8 21h8' }]],
  bell: [['path', { d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z' }], ['path', { d: 'M10 20.5a2 2 0 0 0 4 0' }]],
  mail: [['rect', { x: 3, y: 5.5, width: 18, height: 13, rx: 2 }], ['path', { d: 'M3.5 7l8.5 6 8.5-6' }]],
  users: [['circle', { cx: 9, cy: 8.5, r: 3.5 }], ['path', { d: 'M2.5 20a6.5 6.5 0 0 1 13 0M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.5a6 6 0 0 1 3.5 5.5' }]],
  shield: [['path', { d: 'M12 3l8 3v5.5c0 4.5-3.4 8.2-8 9.5-4.6-1.3-8-5-8-9.5V6z' }]],
  share: [['circle', { cx: 6, cy: 12, r: 2.5 }], ['circle', { cx: 18, cy: 6, r: 2.5 }], ['circle', { cx: 18, cy: 18, r: 2.5 }], ['path', { d: 'M8.3 10.8l7.4-3.6M8.3 13.2l7.4 3.6' }]],
  link: [['path', { d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' }]],
  download: [['path', { d: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14' }]],
  film: [['rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }], ['path', { d: 'M7.5 4.5v15M16.5 4.5v15M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4' }]],
  compass: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M15.5 8.5l-2 5-5 2 2-5z' }]],
  keyboard: [['rect', { x: 2.5, y: 6, width: 19, height: 12, rx: 2 }], ['path', { d: 'M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6', 'stroke-width': 2.2 }]],
  mic: [['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7' }]],
  menu: [['path', { d: 'M4 7h16M4 12h16M4 17h16' }]],
  board: [['rect', { x: 3.5, y: 3.5, width: 17, height: 17, rx: 1.5 }], ['path', { d: 'M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17' }]],
  book: [['path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5' }]],
  user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21a8 8 0 0 1 16 0' }]],
};
// Visar ett element (t.ex. aktuellt drag i draglistan) genom att bara skrolla listan det ligger i – aldrig hela sidan.
// scrollIntoView skrollar alla föräldrar, och på mobil (där draglistan ligger under brädet) hoppade sidan då ner efter varje drag.
export function keepVisible(item) {
  if (!item) return;
  let box = item.parentElement;
  while (box && box !== document.body) {
    const o = getComputedStyle(box).overflowY;
    if ((o === 'auto' || o === 'scroll') && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box || box === document.body) return;
  const b = box.getBoundingClientRect(), r = item.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop += r.top - b.top;
  else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
}
export function icon(name, size = 18, cls = '') {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: ('ico ' + cls).trim(), fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, ...(ICONS[name] || []).map(([tag, attrs]) => svg(tag, attrs)));
}
// Krona vid namnet för veckans mästare.
export const crownEl = (on) => (on ? h('span.crown', { title: 'Veckans mästare' }, icon('crown', 15)) : null);
export const settings = { moveInput: false, pieces: 'cburnett', blind: false, board: 'marmor', sound: true, volume: 0.8, autoQueen: false, hints: true, coords: true, theme: 'auto', lang: 'sv' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('settings') || '{}')); } catch { /* standardvärden */ }
export function applySettings() {
  const [, light, dark] = BOARD_THEMES[settings.board] || BOARD_THEMES.marmor;
  document.documentElement.style.setProperty('--light-sq', light);
  document.documentElement.style.setProperty('--dark-sq', dark);
  document.documentElement.dataset.boardtex = (BOARD_THEMES[settings.board] || [])[3] || '';
  document.body.classList.toggle('nocoords', !settings.coords);
  // Ljust eller mörkt läge; "auto" följer datorns eller telefonens inställning.
  const darkMode = settings.theme === 'dark' || (settings.theme === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
  document.documentElement.lang = settings.lang;
}
export const isDark = () => document.documentElement.dataset.theme === 'dark';
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applySettings());
export function saveSettings(change) {
  Object.assign(settings, change);
  try { localStorage.setItem('settings', JSON.stringify(settings)); } catch { /* går inte att spara */ }
  applySettings();
}

export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props != null && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) {
    kids.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
// Pjäsbilderna läggs in i sidan en gång vid start. Då kan brädet ritas om utan att bilderna hämtas på nytt
// (annars blinkar alla pjäser till varje gång man rör en pjäs).
let spriteReady = false;
const pieceUrl = () => `/vendor/pieces-${PIECE_SETS[settings.pieces] ? settings.pieces : 'cburnett'}.svg`;
export const spriteLoaded = fetch(pieceUrl()).then((r) => r.text()).then((text) => {
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  holder.innerHTML = text.slice(text.indexOf('<svg'));
  document.body.prepend(holder);
  spriteReady = true;
}).catch(() => { /* då används filen direkt, som förut */ });
export function pieceSvg(code) {
  return svg('svg', { viewBox: '0 0 40 40', class: 'piece' }, svg('use', { href: spriteReady ? `#${code}` : `${pieceUrl()}#${code}` }));
}

export async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Något gick fel.');
  return data;
}

export function fmtClock(ms) {
  ms = Math.max(0, ms);
  const s = Math.floor(ms / 1000);
  if (ms < 20000) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const REASONS = {
  checkmate: 'schackmatt', resign: 'uppgivet', timeout: 'tiden tog slut', stalemate: 'patt',
  insufficient: 'otillräckligt material', repetition: 'trefaldig upprepning', fifty: '50-dragsregeln',
  agreement: 'överenskommelse', aborted: 'partiet avbröts',
  explosion: 'kungen sprängdes', threecheck: 'tre schackar', hill: 'kungen nådde mitten',
};

// Byter sida utan omladdning (adressen blir t.ex. /play i stället för /#/play).
export function go(path) {
  if (path !== location.pathname) history.pushState(null, '', path);
  setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate')));
}

// Spelarnamn som länk till spelarens profil.
export function userLink(name) {
  return h('a.user', { href: `/profile/${encodeURIComponent(name)}` }, name);
}

// Länder: flagga (som emoji; på Windows visas landskoden i stället) och namn på det valda språket.
export const LANGUAGES = { sv: 'Svenska', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français' };
const COUNTRY_CODES = ('AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET '
  + 'FI FJ FM FO FR GA GB GD GE GH GL GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK '
  + 'ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO '
  + 'TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW').split(' ');
let regionNames = null;
export function countryName(code) {
  try { return (regionNames ??= new Intl.DisplayNames([settings.lang], { type: 'region' })).of(code) || code; } catch { return code; }
}
export const flagOf = (code) => (/^[A-Z]{2}$/.test(code || '') ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0))) : '');
export function flagEl(code) {
  return /^[A-Z]{2}$/.test(code || '') ? h('span.cc', { title: countryName(code) }, code) : null;
}
export function countrySelect(value, onchange) {
  const list = COUNTRY_CODES.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], settings.lang));
  return h('select', { onchange }, h('option', { value: '' }, '–'), list.map(([c, n]) => h('option', { value: c, selected: c === value }, n)));
}

// Profilbild (rund). Visas bara när spelaren har laddat upp en.
export function avatarImg(src, size = 32) {
  return h('img.pfp', { src, alt: '', width: size, height: size, loading: 'lazy' });
}
// Skalar ner en bildfil till en kvadratisk 128×128 JPEG (mitten beskärs) och returnerar den som data-adress.
export function resizeImage(file, size = 128) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Bilden kunde inte läsas.'));
    img.src = URL.createObjectURL(file);
  });
}

// Litet märke med spelarens titel (Nybörjare, Amatör, Klubbspelare …).
export function titleEl(title) {
  return title ? h('span.title', { title: 'Titel' }, title) : null;
}

export function roman(n) {
  let out = '';
  for (const [v, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) {
    while (n >= v) { out += s; n -= v; }
  }
  return out;
}

// Ljud: görs direkt i webbläsaren. Ett drag låter som en träpjäs som sätts ner på brädet –
// en kort brusstöt genom ett filter (själva "klacket") plus en dov ton (brädets resonans).
let audio, noise;
function audioCtx() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
  return audio;
}
function knock(t, { freq = 950, gain = 0.55, decay = 0.055, thump = 150 } = {}) {
  const a = audioCtx();
  if (!noise) {
    noise = a.createBuffer(1, Math.floor(a.sampleRate * 0.25), a.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource(), band = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise;
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = 2.2;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + decay);
  src.connect(band).connect(g).connect(a.destination);
  src.start(t, Math.random() * 0.1);
  src.stop(t + decay + 0.02);
  const o = a.createOscillator(), og = a.createGain();
  o.frequency.setValueAtTime(thump * 1.7, t);
  o.frequency.exponentialRampToValueAtTime(thump, t + 0.045);
  og.gain.setValueAtTime(gain * 0.8, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  o.connect(og).connect(a.destination);
  o.start(t);
  o.stop(t + 0.11);
}
function chime(t, freq, dur, gain = 0.09) {
  const a = audioCtx(), o = a.createOscillator(), g = a.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
// Inspelade pjäsljud (Lichess ljuduppsättning "sfx", se public/sounds/LICENSE.txt).
const SOUND_FILES = {
  move: 'Move', castle: 'Move', promote: 'Move', capture: 'Capture', check: 'Check', start: 'GenericNotify',
  victory: 'Victory', defeat: 'Defeat', draw: 'Draw', end: 'Draw', lowtime: 'LowTime', challenge: 'NewChallenge',
};
const soundCache = {};
// kind: move | capture | castle | check | promote | start | victory | defeat | draw | lowtime | challenge
export function playSound(kind = 'move') {
  if (!settings.sound) return;
  try {
    const wood = WOOD[SOUND_FILES[kind]];
    if (wood && canOgg()) {
      // Drag och slag: en träpjäs som sätts ner. Fem inspelningar var, slumpvis vald så att det inte låter likadant varje gång.
      const knock = (delay) => setTimeout(() => play(`${wood}${1 + Math.floor(Math.random() * 5)}.ogg`, 0.65, kind), delay);
      knock(0);
      if (kind === 'castle') knock(120); // kung och torn
      return;
    }
    play(`${SOUND_FILES[kind] || 'Move'}.mp3`, 0.8, kind);
  } catch { synth(kind); }
}
const WOOD = { Move: 'move', Capture: 'capture' };
let oggOk = null;
const canOgg = () => (oggOk ??= !!new Audio().canPlayType('audio/ogg; codecs="vorbis"'));
function play(file, volume, kind) {
  const a = (soundCache[file] ??= new Audio(`/sounds/${file}`)).cloneNode();
  a.volume = Math.max(0, Math.min(1, volume * (settings.volume / 0.8)));
  a.play().catch(() => synth(kind)); // går filen inte att spela används det inbyggda reservljudet
}
// Ljudet när partiet är slut, ur spelarens synvinkel.
export function endSound(over, myColor) {
  if (over.result === '1/2-1/2' || over.result === '*') return 'draw';
  return (over.result === '1-0') === (myColor === 'w') ? 'victory' : 'defeat';
}

// Reservljud som görs direkt i webbläsaren.
function synth(kind = 'move') {
  try {
    const t = audioCtx().currentTime + 0.005;
    if (kind === 'capture') { // två pjäser som slår ihop: ett vasst klack följt av ett tyngre
      knock(t, { freq: 1500, gain: 0.7, decay: 0.04, thump: 190 });
      knock(t + 0.05, { freq: 750, gain: 0.6, decay: 0.08, thump: 115 });
    } else if (kind === 'castle') { // kung och torn: två drag i följd
      knock(t);
      knock(t + 0.12, { freq: 1050, thump: 135 });
    } else if (kind === 'check') {
      knock(t, { freq: 1150, gain: 0.65 });
      chime(t + 0.03, 1320, 0.22, 0.05);
    } else if (kind === 'promote') {
      knock(t);
      chime(t + 0.04, 784, 0.15, 0.06);
      chime(t + 0.13, 1175, 0.3, 0.06);
    } else if (kind === 'start') {
      knock(t, { freq: 800 });
      knock(t + 0.14, { freq: 1000 });
    } else if (['end', 'victory', 'defeat', 'draw', 'lowtime', 'challenge'].includes(kind)) { // dov klocka
      knock(t, { freq: 600, gain: 0.5, decay: 0.09, thump: 100 });
      chime(t + 0.02, 392, 1.1, 0.09);
      chime(t + 0.02, 587, 0.9, 0.05);
    } else knock(t);
  } catch { /* ljud är inte viktigt */ }
}

// Ljudet för ett drag, utifrån chess.js dragobjekt.
export function moveSound(mv) {
  if (/[+#]/.test(mv.san)) return 'check';
  if (mv.san.startsWith('O-O')) return 'castle';
  if (mv.promotion) return 'promote';
  return mv.captured ? 'capture' : 'move';
}
