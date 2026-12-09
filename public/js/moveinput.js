// Gör drag genom att skriva eller säga dem. Förstår vanlig notation (e4, Nf3, Sf3 med svenska bokstäver, exd5, O-O),
// koordinater (e2e4, e2-e4) och talat språk på svenska och engelska ("springare f3", "knight takes e5", "kort rockad").
const SV_PIECE = { K: 'K', D: 'Q', T: 'R', L: 'B', S: 'N' };
const WORDS = [
  [/\b(kung(en)?|king)\b/, 'K'], [/\b(dam(en)?|drottning(en)?|queen)\b/, 'Q'], [/\b(torn(et)?|rook|tower)\b/, 'R'],
  [/\b(löpare(n)?|lopare(n)?|bishop)\b/, 'B'], [/\b(springare(n)?|häst(en)?|hast(en)?|knight|horse)\b/, 'N'], [/\b(bonde(n)?|pawn)\b/, 'P'],
];
const NUMBERS = { ett: 1, en: 1, one: 1, två: 2, tva: 2, two: 2, to: 2, too: 2, tre: 3, three: 3, fyra: 4, four: 4, for: 4, fem: 5, five: 5, sex: 6, six: 6, sju: 7, seven: 7, åtta: 8, atta: 8, eight: 8 };
const strip = (s) => s.replace(/[x:+#=!?\s-]/g, '');

// Returnerar { move } (ett lagligt drag i chess.js-format), { error } eller null om texten inte liknar ett drag alls.
export function parseMove(text, chess) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const legal = chess.moves({ verbose: true });
  const one = (list, what) => (list.length === 1 ? { move: list[0] } : list.length > 1 ? { error: `Flera drag passar (${list.map((m) => m.san).join(', ')}). Skriv tydligare.` } : { error: `${what} är inte ett lagligt drag just nu.` });
  // 1. Koordinater: e2e4, e2-e4, e7e8q
  const uci = raw.toLowerCase().match(/^([a-h][1-8])\s*[-x]?\s*([a-h][1-8])\s*=?([qrbn])?$/);
  if (uci) return one(legal.filter((m) => m.from === uci[1] && m.to === uci[2] && (!m.promotion || m.promotion === (uci[3] || 'q'))), raw);
  // 2. Rockad
  const low = raw.toLowerCase();
  if (/^(0-0-0|o-o-o|ooo|000)$/.test(low.replace(/\s/g, '')) || /(lång|lang|long)\s*(rockad|castle)|(rockad|castle)\s*(lång|lang|long)|queenside/.test(low)) return one(legal.filter((m) => m.san.startsWith('O-O-O')), 'Lång rockad');
  if (/^(0-0|o-o|oo|00)$/.test(low.replace(/\s/g, '')) || /(kort|short)\s*(rockad|castle)|(rockad|castle)\s*(kort|short)|kingside|^rockad|^castle/.test(low)) return one(legal.filter((m) => /^O-O(?!-O)/.test(m.san)), 'Kort rockad');
  // 3. Notation: e4, Nf3, Sf3 (svenska bokstäver), exd5, e8=Q, N@e4 (crazyhouse)
  let s = strip(raw);
  if (SV_PIECE[s[0]] && /^[DTLSK]/.test(s)) s = SV_PIECE[s[0]] + s.slice(1);
  s = s.replace(/=?([DTLS])$/, (_, p) => SV_PIECE[p]); // förvandling med svensk bokstav
  let hits = legal.filter((m) => strip(m.san) === s);
  if (!hits.length && /^[nrqk]/.test(s)) hits = legal.filter((m) => strip(m.san) === s[0].toUpperCase() + s.slice(1));
  if (!hits.length && /^b[a-h]?[1-8]?[a-h][1-8]$/i.test(s)) hits = legal.filter((m) => strip(m.san) === 'B' + s.slice(1)); // "bc4" = löparen
  if (!hits.length && /^[a-h][1-8]$/.test(s)) hits = legal.filter((m) => m.to === s && m.piece === 'p' && !m.captured);
  if (!hits.length && /^[a-h][1-8][qrbn]$/i.test(s)) hits = legal.filter((m) => m.to === s.slice(0, 2).toLowerCase() && m.promotion === s[2].toLowerCase());
  if (hits.length) return one(hits.filter((m) => !m.promotion || m.promotion === (s.match(/[QRBN]$/)?.[0]?.toLowerCase() || 'q')), raw);
  if (/^[KQRBN]?[a-h]?[1-8]?[a-h][1-8][QRBN]?$/.test(s)) return { error: `${raw} är inte ett lagligt drag just nu.` };
  // 4. Talat språk: "springare f3", "knight takes e five", "bonde e fyra"
  let words = ` ${low.replace(/[.,!?]/g, ' ')} `;
  for (const [w, n] of Object.entries(NUMBERS)) words = words.replace(new RegExp(`(\\b[a-h])\\s+${w}\\b`, 'g'), `$1${n}`);
  const square = words.match(/\b([a-h])\s?([1-8])\b/g)?.map((x) => x.replace(/\s/g, ''));
  if (!square) return null;
  let piece = null;
  for (const [re, p] of WORDS) if (re.test(words)) { piece = p; break; }
  const to = square.at(-1), from = square.length > 1 ? square[0] : null;
  let cands = legal.filter((m) => m.to === to && (!from || m.from === from));
  if (piece) cands = cands.filter((m) => m.piece === piece.toLowerCase());
  else if (cands.length > 1 && cands.some((m) => m.piece === 'p')) cands = cands.filter((m) => m.piece === 'p');
  cands = cands.filter((m) => !m.promotion || m.promotion === 'q');
  return one(cands, words.trim());
}

// Taligenkänning i webbläsaren (finns i Chrome, Edge och Safari). Returnerar null om den saknas.
export function speech(lang, onText, onEnd) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  const rec = new SR();
  rec.lang = { sv: 'sv-SE', en: 'en-US', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' }[lang] || 'sv-SE';
  rec.maxAlternatives = 4;
  rec.interimResults = false;
  rec.onresult = (e) => onText([...e.results[0]].map((a) => a.transcript));
  rec.onend = () => onEnd?.();
  rec.onerror = () => onEnd?.();
  return rec;
}
