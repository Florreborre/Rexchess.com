// Gemenskap och tävling: forum, bloggar, veckoligan, utmaningar, klubbligan, simultaner, veckofinalen och spelare man följer.
import { Chess } from '/vendor/chess.js';
import { h, state, api, go, userLink, flagEl, icon } from './util.js';
import { Board } from './board.js';
import { on } from './net.js';
import { chessFor } from './variants.js';
import { make960 } from './chess960.js';
const Chess960 = make960(Chess);
// Fyller ett element; tomma värden (null, false) hoppas över i stället för att visas som text.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

const when = (ms) => {
  const d = Date.now() - ms, min = Math.floor(d / 60000);
  if (min < 1) return 'nyss';
  if (min < 60) return `${min} min sedan`;
  if (min < 1440) return `${Math.floor(min / 60)} tim sedan`;
  return new Date(ms).toLocaleDateString('sv-SE');
};
const left = (ts) => {
  const ms = Math.max(0, ts - Date.now()), d = Math.floor(ms / 86400000), hr = Math.floor((ms % 86400000) / 3600000);
  return d ? `${d} d ${hr} tim` : `${hr} tim ${Math.floor((ms % 3600000) / 60000)} min`;
};
// Text från användare: radbrytningar behålls och länkar till sajten blir klickbara. Allt annat visas som vanlig text.
function richText(text) {
  const out = [];
  for (const [i, para] of text.split(/\n{2,}/).entries()) {
    const p = h('p');
    for (const part of para.split(/(https?:\/\/\S+|\/(?:review|study|blog|profile|forum\/t)\/[\w%-]+)/g)) {
      if (!part) continue;
      if (/^(https?:\/\/|\/)/.test(part)) {
        let href = part;
        try { const u = new URL(part, location.origin); href = u.origin === location.origin ? u.pathname : u.href; } catch { /* */ }
        p.append(h('a', { href, target: href.startsWith('http') ? '_blank' : undefined, rel: 'noopener nofollow' }, part));
      } else {
        part.split('\n').forEach((line, j) => { if (j) p.append(h('br')); p.append(line); });
      }
    }
    out.push(p);
    if (i > 50) break;
  }
  return out;
}

// ---------- Gemenskapens startsida ----------
export function communityView() {
  const card = (title, text, href, label, ic) => h('div.card', h('h2', icon(ic, 20), ' ', title), h('p.muted', text), h('a.btn.primary', { href }, label));
  const recent = h('div.card.wide', h('h2', 'Senaste i forumet'), h('p.muted', 'Laddar…'));
  api('/api/forum').then(({ recent: r }) => fill(recent, h('h2', 'Senaste i forumet'),
    r.length ? h('div.threadlist', r.map(threadRow)) : h('p.muted', 'Inga trådar ännu. Starta den första!'))).catch(() => {});
  return {
    el: h('div', h('div.lobby',
      card('Forum', 'Diskutera öppningar, visa dina partier och ställ frågor.', '/forum', 'Till forumet', 'mail'),
      card('Bloggar', 'Läs vad andra skriver om sina partier, eller skriv själv.', '/blog', 'Läs bloggarna', 'film'),
      card('Veckoligan', 'Spela rankade partier, samla poäng och flytta upp en division varje vecka.', '/league', 'Se din grupp', 'trophy'),
      card('Utmaningar', 'Dagliga och månatliga uppdrag som ger stjärnor.', '/challenges', 'Se utmaningarna', 'spark'),
      card('Klubbligan', 'Klubbarnas tabell: lagmatcher under månaden ger poäng.', '/clubleague', 'Se tabellen', 'shield'),
      card('Simultaner', 'En spelare möter många samtidigt. Håll en egen eller utmana en starkare spelare.', '/simuls', 'Till simultanerna', 'users'),
      card('Studier', 'Delade anteckningar med varianter, kommentarer och pilar.', '/studies', 'Se studierna', 'compass'),
      card('Spelare du följer', 'Se vilka som spelar just nu och titta direkt.', '/following', 'Visa listan', 'tv')), recent),
  };
}

// ---------- Forum ----------
const threadRow = (t) => h('a.threadrow', { href: `/forum/t/${t.id}` },
  h('span.threadtitle', t.pinned ? h('span.pin', 'Fäst') : null, t.locked ? h('span.pin', 'Låst') : null, t.title),
  h('span.muted', `${t.username} · ${t.posts} ${t.posts === 1 ? 'inlägg' : 'inlägg'} · ${when(t.last_at)}`));
export function forumView(ctx, cat) {
  const el = h('div.card.wide.forum', h('p.muted', 'Laddar…'));
  if (!cat) {
    api('/api/forum').then(({ cats }) => fill(el, h('h2', 'Forum'),
      h('div.catlist', cats.map((c) => h('a.catrow', { href: `/forum/${c.id}` }, h('div', h('strong', c.name), h('small.muted', c.desc)),
        h('span.muted', `${c.threads} trådar · ${c.posts || 0} inlägg`), h('span.muted', c.last ? when(c.last) : '')))),
      h('p.muted.small-note', 'Var schysst mot varandra. Inlägg som bryter mot reglerna tas bort.'))).catch((e) => fill(el, h('p.error', e.message)));
    return { el };
  }
  api(`/api/forum/c/${cat}`).then(({ cat: c, threads }) => {
    const title = h('input', { placeholder: 'Rubrik', maxlength: 100 }), text = h('textarea', { rows: 6, placeholder: 'Skriv ditt inlägg… Klistra in en länk till ett parti för att visa det.', maxlength: 5000 }), err = h('p.error');
    const form = h('div.newthread', { hidden: true }, title, text, err, h('button.primary', {
      onclick: () => api(`/api/forum/c/${cat}`, { title: title.value, text: text.value }).then(({ id }) => go(`/forum/t/${id}`)).catch((e) => { err.textContent = e.message; }),
    }, 'Publicera'));
    fill(el, h('a.muted.back', { href: '/forum' }, '‹ Forum'), h('h2', c.name), h('p.muted', c.desc),
      state.user ? h('button', { onclick: () => { form.hidden = !form.hidden; } }, 'Ny tråd') : h('p.muted', 'Logga in för att skriva.'), form,
      threads.length ? h('div.threadlist', threads.map(threadRow)) : h('p.muted', 'Inga trådar här ännu.'));
  }).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}
export function threadView(ctx, id) {
  const el = h('div.card.wide.forum', h('p.muted', 'Laddar…'));
  const load = () => api(`/api/forum/t/${id}`).then(({ thread: t, posts, admin }) => {
    const text = h('textarea', { rows: 4, placeholder: 'Skriv ett svar…', maxlength: 5000 }), err = h('p.error');
    const mod = (action, body) => api(`/api/forum/mod/${action}`, body).then(() => (action === 'deletethread' ? go(`/forum/${t.cat}`) : load())).catch((e) => alert(e.message));
    fill(el, h('a.muted.back', { href: `/forum/${t.cat}` }, `‹ ${t.catName || 'Forum'}`), h('h2', t.title),
      (admin || t.user_id === state.user?.id) && h('div.btnrow.left',
        admin && h('button.small', { onclick: () => mod('pin', { id: t.id }) }, t.pinned ? 'Lossa' : 'Fäst'),
        admin && h('button.small', { onclick: () => mod('lock', { id: t.id }) }, t.locked ? 'Lås upp' : 'Lås'),
        h('button.small.danger', { onclick: () => confirm('Ta bort hela tråden?') && mod('deletethread', { id: t.id }) }, 'Ta bort tråden')),
      h('div.posts', posts.map((p) => h('div.post', h('div.posthead', userLink(p.username), h('span.muted', when(p.created_at)),
        (admin || p.user_id === state.user?.id) && h('button.small.linkbtn', { onclick: () => confirm('Ta bort inlägget?') && mod('deletepost', { id: p.id }) }, 'Ta bort')),
      h('div.postbody', richText(p.text))))),
      t.locked ? h('p.muted', 'Tråden är låst.') : state.user ? h('div.reply', text, err, h('button.primary', {
        onclick: () => api(`/api/forum/t/${t.id}`, { text: text.value }).then(load).catch((e) => { err.textContent = e.message; }),
      }, 'Svara')) : h('p.muted', 'Logga in för att svara.'));
  }).catch((e) => fill(el, h('h2', 'Tråden finns inte'), h('p.muted', e.message), h('a.btn', { href: '/forum' }, 'Till forumet')));
  load();
  return { el };
}

// ---------- Bloggar ----------
export function blogView(ctx, id) {
  if (id === 'new') return blogEditor();
  if (id) return blogPost(id);
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  api('/api/blog').then(({ posts }) => fill(el, h('h2', 'Bloggar'),
    h('p.muted', 'Spelare skriver om sina partier, öppningar och sin utveckling.'),
    state.user && h('a.btn.primary', { href: '/blog/new' }, 'Skriv ett inlägg'),
    posts.length ? h('div.bloglist', posts.map(blogCard)) : h('p.muted', 'Inga inlägg ännu. Bli först!'))).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}
export const blogCard = (p) => h('a.blogcard', { href: `/blog/${p.id}` }, h('strong', p.title), h('p.muted', p.excerpt + (p.excerpt.length >= 280 ? '…' : '')),
  h('small.muted', `${p.username} · ${when(p.created_at)} · ${p.likes} gillar · ${p.comments} kommentarer${p.game_id ? ' · med parti' : ''}`));
function blogEditor() {
  if (!state.user) return { el: h('div.card', h('p', 'Logga in för att skriva.'), h('a.btn.primary', { href: '/login' }, 'Logga in')) };
  const title = h('input', { placeholder: 'Rubrik', maxlength: 120 });
  const game = h('input', { placeholder: 'Länk till ett parti (valfritt), t.ex. från Mina partier' });
  const body = h('textarea', { rows: 14, placeholder: 'Skriv om partiet: vad hände, vad tänkte du, vad lärde du dig?', maxlength: 20000 });
  const err = h('p.error');
  const params = new URLSearchParams(location.search);
  if (params.get('game')) game.value = `${location.origin}/review/${params.get('game')}`;
  return {
    el: h('div.card.wide.blogedit', h('a.muted.back', { href: '/blog' }, '‹ Bloggar'), h('h2', 'Nytt blogginlägg'), title, game, body, err,
      h('button.primary', { onclick: () => api('/api/blog', { title: title.value, body: body.value, gameId: game.value }).then(({ id }) => go(`/blog/${id}`)).catch((e) => { err.textContent = e.message; }) }, 'Publicera')),
  };
}
// Ett litet bräde som spelar upp ett parti drag för drag.
export function miniReplay(g) {
  const chess = chessFor(Chess, Chess960, g.variant, g.startFen || undefined);
  const fens = [chess.fen()], hist = [];
  for (const san of (g.moves || '').split(' ').filter(Boolean)) { try { hist.push(chess.move(san)); fens.push(chess.fen()); } catch { break; } }
  let ply = fens.length - 1;
  const board = new Board({});
  const label = h('span.muted');
  const draw = (anim) => { const m = hist[ply - 1]; board.set({ fen: fens[ply], lastMove: m && m.from ? { from: m.from, to: m.to } : null, animate: anim }); label.textContent = ply ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${m.san}` : 'Start'; };
  draw();
  return h('div.minireplay', h('div.miniboard', board.el), h('div.navrow',
    h('button.icon', { onclick: () => { ply = 0; draw(); } }, icon('first')),
    h('button.icon', { onclick: () => { ply = Math.max(0, ply - 1); draw(); } }, icon('prev')), label,
    h('button.icon', { onclick: () => { ply = Math.min(fens.length - 1, ply + 1); draw(true); } }, icon('next')),
    h('button.icon', { onclick: () => { ply = fens.length - 1; draw(); } }, icon('last'))),
  h('p', h('strong', `${g.white} – ${g.black}`), ` ${g.result} · `, h('a', { href: `/review/${g.id}` }, 'Analysera partiet')));
}
function blogPost(id) {
  const el = h('div.card.wide.blogpost', h('p.muted', 'Laddar…'));
  const load = () => api(`/api/blog/${id}`).then(({ post: p, comments, liked, mine, admin, game }) => {
    const text = h('textarea', { rows: 3, placeholder: 'Skriv en kommentar…', maxlength: 2000 }), err = h('p.error');
    fill(el, h('a.muted.back', { href: '/blog' }, '‹ Bloggar'), h('h1.blogtitle', p.title),
      h('p.muted', 'Av ', userLink(p.username), ` · ${new Date(p.created_at).toLocaleDateString('sv-SE')}`),
      game && miniReplay(game),
      h('div.blogbody', richText(p.body)),
      h('div.btnrow.left',
        state.user && h('button' + (liked ? '.active' : ''), { onclick: () => api(`/api/blog/${p.id}/like`, {}).then(load) }, `${liked ? 'Gillad' : 'Gilla'} (${p.likes})`),
        (mine || admin) && h('button.danger', { onclick: () => confirm('Ta bort inlägget?') && api(`/api/blog/${p.id}/delete`, {}).then(() => go('/blog')) }, 'Ta bort')),
      h('h3', `Kommentarer (${comments.length})`),
      h('div.posts', comments.map((c) => h('div.post', h('div.posthead', userLink(c.username), h('span.muted', when(c.created_at))), h('div.postbody', richText(c.text))))),
      state.user ? h('div.reply', text, err, h('button.primary', { onclick: () => api(`/api/blog/${p.id}/comment`, { text: text.value }).then(load).catch((e) => { err.textContent = e.message; }) }, 'Kommentera'))
        : h('p.muted', 'Logga in för att kommentera.'));
  }).catch((e) => fill(el, h('h2', 'Inlägget finns inte'), h('p.muted', e.message)));
  load();
  return { el };
}

// ---------- Veckoligan ----------
export function leagueView() {
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  api('/api/league').then((d) => {
    const tiers = h('div.tierrow', d.tiers.map((t, i) => h('span.tier.t' + i + (d.me && d.me.tier === i ? '.current' : ''), t)));
    if (!d.me) { fill(el, h('h2', 'Veckoligan'), tiers, h('p', h('a', { href: '/login' }, 'Logga in'), ' för att vara med.')); return; }
    const n = d.group.length;
    fill(el, h('h2', 'Veckoligan'), tiers,
      h('p.muted', `Rankade partier ger 2 poäng för vinst och 1 för remi. När veckan är slut flyttas de ${d.move} bästa i varje grupp upp och de ${d.move} sämsta ned. Veckan slutar om ${left(d.endsAt)}.`),
      h('h3', `${d.me.name}ligan`),
      d.group.length ? h('div.tablewrap', h('table.league', h('thead', h('tr', ['#', 'Spelare', 'Poäng', 'Partier'].map((t) => h('th', t)))),
        h('tbody', d.group.map((r) => h('tr' + (r.me ? '.me' : '') + (r.rank <= d.move && r.points > 0 && d.me.tier < d.tiers.length - 1 ? '.up' : n >= 2 * d.move + 1 && r.rank > n - d.move && d.me.tier > 0 ? '.down' : ''),
          h('td', r.rank), h('td', flagEl(r.country), ' ', userLink(r.username)), h('td', h('strong', r.points)), h('td', r.games))))))
        : h('p', 'Du är inte med i någon grupp den här veckan än. Spela ett rankat parti så placeras du i en grupp i ', h('strong', d.me.name), 'ligan.'),
      h('a.btn.primary', { href: '/play' }, 'Spela ett rankat parti'));
  }).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}

// ---------- Utmaningar ----------
export function challengesView() {
  if (!state.user) return { el: h('div.card', h('h2', 'Utmaningar'), h('p', 'Logga in för att se dina utmaningar.'), h('a.btn.primary', { href: '/login' }, 'Logga in')) };
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  api('/api/challenges').then(({ challenges, stars }) => {
    const group = (kind, title, note) => {
      const list = challenges.filter((c) => c.kind === kind);
      return [h('h3', title), h('p.muted', `${note} Nya om ${left(list[0]?.endsAt || Date.now())}.`),
        h('div.challenges', list.map((c) => h('div.challenge' + (c.done ? '.done' : ''),
          h('div.chtext', h('strong', c.text), h('small.muted', `${c.progress} av ${c.n} · belöning ${c.reward} ${c.reward === 1 ? 'stjärna' : 'stjärnor'}`)),
          h('div.lessonbar', h('b', { style: { width: `${(100 * c.progress) / c.n}%` } })),
          c.done ? h('span.chdone', icon('check', 16), ' Klar') : null)))];
    };
    fill(el, h('h2', 'Utmaningar'), h('p.stars', icon('spark', 18), ` ${stars} stjärnor`),
      ...group('daily', 'Dagens utmaningar', 'Tre nya uppdrag varje dag.'),
      ...group('monthly', 'Månadens utmaningar', 'Större uppdrag som gäller hela månaden. Den som klarar ett får prestationen Månadens utmanare.'));
  }).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}

// ---------- Klubbligan ----------
export function clubLeagueView() {
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  api('/api/clubleague').then(({ month, endsAt, table, matches, champions }) => fill(el, 
    h('h2', `Klubbligan ${month}`),
    h('p.muted', `Varje lagmatch mellan två klubbar ger 2 poäng till vinnaren och 1 var vid oavgjort. Klubben som leder när månaden är slut blir ligamästare, och alla dess medlemmar får prestationen Ligamästare. Månaden slutar om ${left(endsAt)}.`),
    table.length ? h('div.tablewrap', h('table', h('thead', h('tr', ['#', 'Klubb', 'Matcher', 'V', 'O', 'F', 'Brädpoäng', 'Poäng'].map((t) => h('th', t)))),
      h('tbody', table.map((r, i) => h('tr', h('td', i + 1), h('td', h('a', { href: `/clubs/${r.id}` }, r.name)), h('td', r.played), h('td', r.won), h('td', r.drawn), h('td', r.lost), h('td', r.boards), h('td', h('strong', r.points)))))))
      : h('p.muted', 'Inga lagmatcher har spelats den här månaden. Klubbarnas ledare utmanar andra klubbar från klubbsidan.'),
    matches.length > 0 && h('h3', 'Senaste lagmatcherna'),
    matches.slice(0, 10).map((m) => h('p', h('a', { href: `/tournament/${m.tournament_id}` }, `${m.name_a} ${m.score_a} – ${m.score_b} ${m.name_b}`), h('span.muted', ` · ${when(m.finished_at)}`))),
    champions.length > 0 && h('h3', 'Tidigare ligamästare'),
    champions.map((c) => h('p', h('strong', c.month), ': ', h('a', { href: `/clubs/${c.club_id}` }, c.name), ` (${c.points} poäng)`)),
    h('a.btn', { href: '/clubs' }, 'Till klubbarna'))).catch((e) => fill(el, h('p.error', e.message)));
  return { el };
}

// ---------- Simultaner ----------
export function simulsView() {
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  const load = () => api('/api/simuls').then(({ simuls }) => {
    const name = h('input', { placeholder: 'Namn på simultanen', maxlength: 40 });
    const tc = h('select', ['5+3', '10+5', '15+10'].map((t) => h('option', { value: t, selected: t === '15+10' }, t)));
    const err = h('p.error');
    fill(el, h('h2', 'Simultaner'),
      h('p.muted', 'I en simultan spelar en person mot många samtidigt och har alltid vit. Partierna är orankade. Den som håller i simultanen startar den när alla har anmält sig.'),
      simuls.length ? h('div.studylist', simuls.map((s) => h('a.studyrow', { href: `/simul/${s.id}` }, h('strong', s.name),
        h('span.muted', `${s.host} · ${s.tc} · ${s.players.length} spelare · ${s.status === 'open' ? 'Anmälan öppen' : s.status === 'running' ? 'Pågår' : 'Avslutad'}`))))
        : h('p.muted', 'Inga simultaner just nu.'),
      state.user && h('div', h('h3', 'Håll en egen simultan'), h('div.formrow', name, h('label', 'Betänketid ', tc)), err,
        h('button.primary', { onclick: () => api('/api/simuls', { name: name.value, tc: tc.value }).then(({ id }) => go(`/simul/${id}`)).catch((e) => { err.textContent = e.message; }) }, 'Skapa simultan')));
  }).catch((e) => fill(el, h('p.error', e.message)));
  load();
  const off = on((m) => { if (m.t === 'simul') load(); });
  return { el, destroy: off };
}
export function simulView(ctx, id) {
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  const act = (a) => api(`/api/simuls/${id}/${a}`, {}).then(() => (a === 'cancel' ? go('/simuls') : load())).catch((e) => alert(e.message));
  const load = () => api(`/api/simuls/${id}`).then(({ simul: s, host, joined }) => {
    const score = s.players.reduce((a, p) => a + (p.result === '1-0' ? 1 : p.result === '1/2-1/2' ? 0.5 : 0), 0);
    fill(el, h('a.muted.back', { href: '/simuls' }, '‹ Simultaner'), h('h2', s.name),
      h('p.muted', `Värd: `, userLink(s.host), ` · ${s.tc} · ${s.status === 'open' ? 'Anmälan öppen' : s.status === 'running' ? 'Pågår' : 'Avslutad'}`),
      s.status !== 'open' && h('p', h('strong', `${s.host}: ${score} av ${s.players.length}`)),
      h('div.btnrow.left',
        s.status === 'open' && !host && state.user && h('button.primary', { onclick: () => act(joined ? 'leave' : 'join') }, joined ? 'Lämna' : 'Anmäl dig'),
        s.status === 'open' && host && h('button.primary', { disabled: !s.players.length, onclick: () => act('start') }, `Starta (${s.players.length} spelare)`),
        s.status === 'open' && host && h('button', { onclick: () => act('cancel') }, 'Ställ in')),
      h('div.simulgrid', s.players.length ? s.players.map((p) => h(p.gameId ? 'a.simulcell' : 'div.simulcell', { href: p.gameId ? (host || p.name === state.user?.username ? `/game/${p.gameId}` : `/watch/${p.gameId}`) : undefined },
        h('strong', p.name), h('span.muted', p.result ? `Resultat ${p.result}` : p.turn ? `${p.turn === s.host ? 'Värdens' : 'Spelarens'} tur` : 'Väntar'))) : h('p.muted', 'Inga anmälda ännu.')),
      host && s.status === 'running' && h('p.muted', 'Klicka på ett bräde för att spela där. Du hittar också alla dina partier under "Pågående partier".'));
  }).catch((e) => fill(el, h('h2', 'Simultanen finns inte'), h('p.muted', e.message)));
  load();
  const off = on((m) => { if (m.t === 'simul' && m.id === id) load(); if (m.t === 'game') setTimeout(load, 300); });
  const timer = setInterval(load, 10000);
  return { el, destroy() { off(); clearInterval(timer); } };
}

// ---------- Spelare man följer ----------
export function followingView() {
  if (!state.user) return { el: h('div.card', h('p', 'Logga in för att följa spelare.')) };
  const el = h('div.card.wide', h('p.muted', 'Laddar…'));
  const load = () => api('/api/following').then(({ players }) => fill(el, h('h2', 'Spelare du följer'),
    h('p.muted', 'Du får en avisering när någon du följer börjar ett parti. Följ en spelare från deras profil.'),
    players.length ? h('div.friends', players.sort((a, b) => (b.gameId ? 2 : b.online ? 1 : 0) - (a.gameId ? 2 : a.online ? 1 : 0)).map((p) => h('div.friend',
      h('span.dot' + (p.online ? '.on' : '')), flagEl(p.country), ' ', userLink(p.username),
      h('span.muted', p.gameId ? ' · spelar nu' : p.online ? ' · inloggad' : ''), h('span.spacer'),
      p.gameId && h('a.btn.small.primary', { href: `/watch/${p.gameId}` }, 'Titta'))))
      : h('p.muted', 'Du följer ingen ännu.'))).catch((e) => fill(el, h('p.error', e.message)));
  load();
  const t = setInterval(load, 15000);
  return { el, destroy() { clearInterval(t); } };
}

// ---------- Veckofinalen (kort på startsidan och turneringssidan) ----------
export function finalCard() {
  const el = h('div');
  api('/api/final').then(({ tournament: t, players }) => {
    if (!t || t.status === 'finished') return;
    fill(el, h('div.card.finalcard', h('h2', icon('trophy', 20), ' ', t.name),
      h('p.muted', `De åtta bästa från veckoturneringen möts i en schweizerturnering på tre ronder. Start ${new Date(t.starts_at).toLocaleString('sv-SE', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`),
      h('p', players.map((p, i) => [i ? ', ' : '', userLink(p)]).flat()),
      h('a.btn.primary', { href: `/tournament/${t.id}` }, 'Till finalen')));
  }).catch(() => {});
  return el;
}
