// Spegelbotens dragval. Profilen kommer från servern (mirror.js) och bygger bara på partier som spelats
// efter att boten skapades. Så väljer den drag:
//  1. Finns ställningen i spelarens öppningsbok spelar den oftast samma drag som spelaren brukar (viktat efter hur ofta).
//  2. Annars får Stockfish föreslå de bästa dragen, och varje förslag justeras efter spelarens stil:
//     den som slår och schackar ofta får en bot som gärna slår och schackar, den som rockerar tidigt får en bot som rockerar, osv.
//  3. Hur exakt den väljer styrs av spelarens träffsäkerhet och rating, så att den spelar på ungefär samma nivå.
import { getEngine } from './engine.js';

// Ungefärliga normalvärden för en genomsnittlig spelare, att jämföra stilen med.
const BASE = { capture: 0.17, check: 0.05, pawn: 0.27, castle: 0.75, earlyQueen: 0.25, pieces: { p: 0.27, n: 0.17, b: 0.15, r: 0.15, q: 0.13, k: 0.13 } };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
const ratio = (x, base) => (base ? x / base - 1 : 0);

// Hur mycket boten "litar" på stilen: lite data ger liten påverkan.
const confidence = (style) => clamp((style?.moves || 0) / 300, 0, 1);

export function mirrorRating(profile, is960) {
  return Math.round((is960 ? profile.rating960 : profile.rating) || 1200);
}

function styleBonus(m, style, fullmove) {
  if (!style || !style.moves) return 0;
  let b = 0;
  if (m.captured) b += clamp(120 * ratio(style.capture, BASE.capture), -60, 60);
  if (/[+#]/.test(m.san)) b += clamp(120 * ratio(style.check, BASE.check), -60, 60);
  b += clamp(80 * ratio(style.pieces?.[m.piece] || 0, BASE.pieces[m.piece]), -40, 40);
  if (m.san.startsWith('O-O')) {
    b += clamp(120 * (style.castle - BASE.castle), -60, 60);
    if (style.castleMove) b += fullmove <= style.castleMove ? 20 : -10;
  }
  if (m.piece === 'q' && fullmove < 8) b += clamp(120 * (style.earlyQueen - BASE.earlyQueen), -50, 50);
  return b * confidence(style);
}

export async function mirrorMove(profile, chess) {
  const is960 = typeof chess.fenX === 'function';
  const legal = chess.moves({ verbose: true });
  const rating = mirrorRating(profile, is960);
  const pickMove = (m) => ({ from: m.from, to: m.to, promotion: m.promotion });
  // 1. Spelarens egna drag i samma ställning
  const book = profile.book?.[key(chess.fen())];
  if (book) {
    const options = book.filter(([san]) => legal.some((m) => m.san === san));
    const total = options.reduce((a, [, n]) => a + n, 0);
    if (options.length && Math.random() < clamp(0.55 + total * 0.12, 0, 0.95)) {
      let r = Math.random() * total;
      for (const [san, n] of options) { r -= n; if (r <= 0) return pickMove(legal.find((m) => m.san === san)); }
    }
  }
  // Svaga spelare gör ibland helt slumpmässiga drag – det gör boten också.
  if (rating < 900 && Math.random() < (950 - rating) / 2500) return pickMove(legal[Math.floor(Math.random() * legal.length)]);
  // 2. Stockfish föreslår, stilen och nivån väljer
  const fen = is960 ? chess.fenX() : chess.fen();
  const depth = clamp(Math.round(rating / 210), 3, 14);
  const res = await getEngine().search(fen, { depth, multipv: Math.min(6, legal.length), chess960: is960 });
  const fullmove = Number(chess.fen().split(' ')[5]) || 1;
  const cands = res.lines.map((l) => {
    const u = l.pv[0], m = u && legal.find((x) => x.from === u.slice(0, 2) && x.to === u.slice(2, 4) && (!u[4] || x.promotion === u[4]));
    if (!m) return null;
    const val = l.mate != null ? (l.mate > 0 ? 10000 - l.mate * 10 : -10000 - l.mate * 10) : l.cp;
    return { m, val: val + styleBonus(m, profile.style, fullmove) };
  }).filter(Boolean);
  if (!cands.length) return res.best ? { from: res.best.slice(0, 2), to: res.best.slice(2, 4), promotion: res.best[4] } : pickMove(legal[0]);
  // Temperatur: hur mycket sämre drag den är beredd att välja. Hög träffsäkerhet ger en exakt bot.
  const acc = profile.style?.acc;
  const T = acc != null ? clamp((100 - acc) * 5, 15, 250) : clamp(320 - rating / 7, 20, 250);
  const top = Math.max(...cands.map((c) => c.val));
  const weights = cands.map((c) => Math.exp((c.val - top) / T));
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cands.length; i++) { r -= weights[i]; if (r <= 0) return pickMove(cands[i].m); }
  return pickMove(cands[0].m);
}

// Kort beskrivning av stilen, för sidan där man väljer motståndare.
export function describeStyle(style) {
  if (!style || style.moves < 30) return ['Har inte sett tillräckligt många av dina drag än för att känna igen din stil.'];
  const out = [];
  const pct = (x) => `${Math.round(x * 100)} %`;
  out.push(ratio(style.capture, BASE.capture) > 0.2 ? `Slår gärna pjäser (${pct(style.capture)} av dragen).` : ratio(style.capture, BASE.capture) < -0.2 ? `Slår sällan pjäser (${pct(style.capture)} av dragen).` : `Slår pjäser i normal takt (${pct(style.capture)} av dragen).`);
  if (ratio(style.check, BASE.check) > 0.3) out.push(`Ger ofta schack (${pct(style.check)} av dragen).`);
  out.push(style.castle >= 0.7 ? `Rockerar nästan alltid${style.castleMove ? `, i snitt i drag ${Math.round(style.castleMove)}` : ''}.` : style.castle >= 0.35 ? 'Rockerar ibland.' : 'Rockerar sällan.');
  if (style.earlyQueen > 0.4) out.push('Tar gärna ut damen tidigt.');
  const fav = Object.entries(style.pieces || {}).filter(([p]) => p !== 'p' && p !== 'k').sort((a, b) => ratio(b[1], BASE.pieces[b[0]]) - ratio(a[1], BASE.pieces[a[0]]))[0];
  if (fav && ratio(fav[1], BASE.pieces[fav[0]]) > 0.15) out.push(`Favoritpjäs: ${{ n: 'springaren', b: 'löparen', r: 'tornet', q: 'damen' }[fav[0]]}.`);
  if (style.acc != null) out.push(`Träffsäkerhet ungefär ${style.acc.toFixed(0)}, så den gör ungefär lika många misstag som du.`);
  return out;
}
