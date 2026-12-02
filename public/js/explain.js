// Förklaringar till drag i partianalysen: varför ett drag är en blunder, vad bästa draget gör och så vidare.
// Motorn ger värdering och bästa linje; här läses ställningen och linjen av för att hitta orsaken
// (pjäs som hänger, gaffel, matt, materialvinst, missad chans …). Texterna är svenska och översätts av i18n.js.
import { Chess } from '/vendor/chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const DEF = { p: 'bonden', n: 'springaren', b: 'löparen', r: 'tornet', q: 'damen', k: 'kungen' };
const INDEF = { p: 'en bonde', n: 'en springare', b: 'en löpare', r: 'ett torn', q: 'en dam', k: 'kungen' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const side = (c) => (c === 'w' ? 'vit' : 'svart');

function material(fen) {
  let s = 0;
  for (const ch of fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (VAL[t] != null) s += ch === t ? -VAL[t] : VAL[t];
  }
  return s;
}
// Spelar upp en motorlinje (UCI-drag) från en ställning. Returnerar de verbose dragen och ställningarna.
function playLine(fen, pv = [], max = 6) {
  const out = { moves: [], fens: [fen] };
  let c;
  try { c = new Chess(fen); } catch { return out; }
  for (const u of pv.slice(0, max)) {
    try { out.moves.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); out.fens.push(c.fen()); } catch { break; }
  }
  return out;
}
const sanLine = (line, n = 6) => line.moves.slice(0, n).map((m) => m.san).join(' ');
function matWord(n) {
  if (n >= 8) return 'mycket material';
  if (n >= 5) return 'ett torn';
  if (n >= 3) return 'en pjäs';
  if (n === 2) return 'två bönder';
  return 'en bonde';
}
// Hänger pjäsen på rutan? Den är anfallen och antingen oskyddad eller anfallen av något billigare.
function hanging(c, sq) {
  const p = c.get(sq);
  if (!p || p.type === 'k') return null;
  const opp = p.color === 'w' ? 'b' : 'w';
  const att = c.attackers(sq, opp);
  if (!att.length) return null;
  const def = c.attackers(sq, p.color);
  const cheapest = Math.min(...att.map((a) => VAL[c.get(a).type] || 0));
  if (!def.length) return 'undefended';
  if (cheapest < VAL[p.type]) return 'cheaper';
  return null;
}
// Vilka motståndarpjäser pjäsen på `sq` anfaller och som är värda att anfalla (kungen, dyrare eller oskyddade pjäser).
function forkTargets(c, sq) {
  const me = c.get(sq);
  if (!me) return [];
  const out = [];
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color === me.color) continue;
    if (!c.attackers(p.square, me.color).includes(sq)) continue;
    const undefended = !c.attackers(p.square, p.color).length;
    if (p.type === 'k' || VAL[p.type] > VAL[me.type] || (undefended && VAL[p.type] >= 3)) out.push(p);
  }
  return out;
}
const pieceAt = (p) => (p.type === 'k' ? 'kungen' : `${DEF[p.type]} på ${p.square}`);
const evalText = (s) => (s.mate != null ? (s.mate > 0 ? `matt i ${s.mate}` : `matt emot i ${-s.mate}`) : `${s.cp >= 0 ? '+' : ''}${(s.cp / 100).toFixed(1)}`);

// Varför ett drag är bra. `mv` är ett verbose chess.js-drag, `after` motorns bedömning efter draget (motståndarens perspektiv).
export function goodReasons({ mv, fenBefore, fenAfter, after, ply, cls }) {
  const out = [];
  const opp = mv.color === 'w' ? 'b' : 'w';
  let cb, ca;
  try { cb = new Chess(fenBefore); ca = new Chess(fenAfter); } catch { return out; }
  if (mv.san.endsWith('#')) return ['Schackmatt!'];
  if (after?.score?.mate != null && after.score.mate < 0) {
    const line = playLine(fenAfter, after.pv, -2 * after.score.mate);
    out.push(line.moves.length ? `Leder till matt i ${-after.score.mate}: ${mv.san} ${sanLine(line, 8)}` : `Leder till matt i ${-after.score.mate}.`);
  }
  if (cls === 'brilliant') out.push(`Ett offer: ${DEF[mv.piece]} kan slås, men det lönar sig för ${side(mv.color)}.`);
  const line = playLine(fenAfter, after?.pv || [], 5);
  const gain = (mv.color === 'w' ? 1 : -1) * (material(line.fens.at(-1)) - material(fenBefore));
  const fork = forkTargets(ca, mv.to);
  if (fork.length >= 2) out.push(`${cap(DEF[mv.piece])} gafflar ${fork.slice(0, 3).map(pieceAt).join(' och ')}.`);
  const capVal = mv.captured ? VAL[mv.captured] : 0;
  if (gain >= 2 && gain > capVal + 1) out.push(`Vinner ${matWord(gain)}: ${mv.san} ${sanLine(line, 5)}`);
  else if (mv.captured) {
    const h = hanging(cb, mv.to);
    if (h === 'undefended') out.push(`Slår ${INDEF[mv.captured]} på ${mv.to} som stod oskyddad.`);
    else if (h === 'cheaper') out.push(`Slår ${INDEF[mv.captured]} med en billigare pjäs och vinner material.`);
  }
  if (hanging(cb, mv.from) && !hanging(ca, mv.to)) out.push(`Räddar ${DEF[mv.piece]}, som var hotad.`);
  else {
    for (const row of cb.board()) for (const p of row) {
      if (!p || p.color !== mv.color || p.square === mv.from || out.length > 2) continue;
      if (hanging(cb, p.square) && ca.get(p.square)?.type === p.type && !hanging(ca, p.square)) out.push(`Skyddar ${pieceAt(p)}, som var hotad.`);
    }
  }
  if (mv.flags.includes('k') || mv.flags.includes('q')) out.push('Kungen kommer i säkerhet och tornen kopplas ihop.');
  if (mv.promotion) out.push(`Bonden förvandlas till ${DEF[mv.promotion]}.`);
  if (!out.length && mv.san.includes('+')) out.push(`Schack – ${side(opp)} måste ta hand om kungen först.`);
  if (!out.length && ply < 24) {
    const home = mv.color === 'w' ? '1' : '8';
    if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === home) out.push(`Utvecklar ${DEF[mv.piece]} till ett aktivt fält.`);
    else if (mv.piece === 'p' && 'de'.includes(mv.from[0])) out.push('Tar plats i centrum med bonden.');
  }
  if (cls === 'great') out.push('Det enda draget som håller ställningen – de andra dragen är klart sämre.');
  return out;
}

// Varför ett drag är dåligt. `before`/`after` är motorns bedömning före och efter draget.
export function badReasons({ mv, fenBefore, fenAfter, before, after }) {
  const out = [];
  const me = mv.color, opp = me === 'w' ? 'b' : 'w', sign = me === 'w' ? 1 : -1;
  let cb, ca;
  try { cb = new Chess(fenBefore); ca = new Chess(fenAfter); } catch { return out; }
  // 1. Motståndaren får matt.
  if (after?.score?.mate != null && after.score.mate > 0) {
    const line = playLine(fenAfter, after.pv, 2 * after.score.mate - 1);
    if (after.score.mate === 1 && line.moves[0]) out.push(`Nu kan ${side(opp)} göra matt direkt med ${line.moves[0].san}.`);
    else out.push(line.moves.length ? `Nu har ${side(opp)} matt i ${after.score.mate}: ${sanLine(line, 9)}` : `Nu har ${side(opp)} matt i ${after.score.mate}.`);
  } else {
    // 2. Material går förlorat efter motståndarens bästa svar.
    const reply = playLine(fenAfter, after?.pv || [], 6);
    const change = sign * (material(reply.fens.at(-1)) - material(fenBefore));
    const r = reply.moves[0];
    if (change <= -2 && r) {
      if (r.captured && r.to === mv.to) {
        out.push(hanging(ca, mv.to) === 'undefended'
          ? `${cap(DEF[mv.piece])} på ${mv.to} står oskyddad och slås med ${r.san}.`
          : `${cap(DEF[mv.piece])} på ${mv.to} kan slås med ${r.san}, och du förlorar material.`);
      } else if (r.captured) {
        const was = cb.get(r.to);
        if (was && was.color === me && hanging(cb, r.to)) out.push(`Draget gör inget åt hotet mot ${DEF[was.type]} på ${r.to}, som slås med ${r.san}.`);
        else out.push(`Draget lämnar ${DEF[r.captured]} på ${r.to} utan skydd – ${r.san} vinner den.`);
      } else {
        let cr; try { cr = new Chess(reply.fens[1]); } catch { cr = null; }
        const fork = cr ? forkTargets(cr, r.to) : [];
        if (fork.length >= 2) out.push(`Efter ${r.san} gafflar ${DEF[r.piece]} ${fork.slice(0, 3).map(pieceAt).join(' och ')}.`);
        else if (r.san.includes('+')) out.push(`${r.san} är schack, och efter ${sanLine(reply, 5)} förlorar du ${matWord(-change)}.`);
        else out.push(`Efter ${sanLine(reply, 5)} förlorar du ${matWord(-change)}.`);
      }
    }
  }
  // 3. Missad chans: det fanns matt eller materialvinst.
  if (before?.score?.mate != null && before.score.mate > 0 && !(after?.score?.mate < 0)) {
    const line = playLine(fenBefore, before.pv, 2 * before.score.mate - 1);
    out.push(line.moves.length ? `Du missade matt i ${before.score.mate}: ${sanLine(line, 9)}` : `Du missade matt i ${before.score.mate}.`);
  } else if (before?.pv?.length) {
    const best = playLine(fenBefore, before.pv, 6);
    const gain = sign * (material(best.fens.at(-1)) - material(fenBefore));
    const reply = playLine(fenAfter, after?.pv || [], 5);
    const got = sign * (material(reply.fens.at(-1)) - material(fenBefore));
    const b0 = best.moves[0];
    if (b0 && gain >= 2 && gain - got >= 2) {
      if (b0.captured && hanging(cb, b0.to) && VAL[b0.captured] >= gain - 1) out.push(`${b0.san} hade slagit ${INDEF[b0.captured]} som stod oskyddad.`);
      else out.push(`Med ${sanLine(best, 5)} hade du vunnit ${matWord(gain)}.`);
    }
  }
  // 4. Inget konkret: beskriv hur värderingen ändrades.
  if (!out.length && before?.score && after?.score) {
    const a = after.score.mate != null ? { mate: -after.score.mate } : { cp: -after.score.cp };
    out.push(`Ställningen försämras från ${evalText(before.score)} till ${evalText(a)} (sett från ${side(me)}).`);
    const rights = fenBefore.split(' ')[2] || '-', canCastle = me === 'w' ? /[KQ]/.test(rights) : /[kq]/.test(rights);
    if (mv.piece === 'k' && !mv.flags.includes('k') && !mv.flags.includes('q') && canCastle) out.push('Kungen blir mer utsatt och kan inte längre rockera.');
    else if (mv.piece === 'p') out.push('Bondedrag går inte att ta tillbaka och kan försvaga rutorna runt omkring.');
    else if (mv.piece === 'q' && Number(fenBefore.split(' ')[5]) < 10) out.push('Att flytta ut damen tidigt gör att den kan jagas med tempo.');
  }
  return out;
}

// Vad bästa draget (UCI) hade gjort, för att förklara alternativet.
export function bestReasons({ fenBefore, before, ply, threatMate = false }) {
  if (!before?.pv?.length) return [];
  const line = playLine(fenBefore, before.pv, 1);
  const mv = line.moves[0];
  if (!mv) return [];
  const rest = { score: before.score?.mate != null ? { mate: -before.score.mate } : { cp: -(before.score?.cp || 0) }, pv: before.pv.slice(1) };
  const out = goodReasons({ mv, fenBefore, fenAfter: line.fens[1], after: rest, ply, cls: 'best' }).slice(0, 2);
  if (threatMate && !out.some((s) => s.includes('matt'))) out.unshift('Stoppar motståndarens hot om matt.');
  return out;
}
