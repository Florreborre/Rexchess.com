// Integritet och villkor: vad sajten sparar, varför och hur man tar bort det. Samt sidan för glömt lösenord.
import { h, state, api, go } from './util.js';
import { connect } from './net.js';

export function privacyView() {
  const sec = (title, ...paras) => [h('h3', title), ...paras.map((p) => (typeof p === 'string' ? h('p', p) : p))];
  return {
    el: h('div.card.wide.legal',
      h('h2', 'Integritet och villkor'),
      h('p.muted', 'Senast ändrad 9 december 2026. Schack Online är en gratis sajt utan reklam. Här står vad vi sparar och varför.'),
      ...sec('Vad som sparas',
        h('ul',
          h('li', 'Ditt användarnamn och ditt lösenord. Lösenordet sparas aldrig i klartext, bara som ett hashvärde som inte går att räkna tillbaka.'),
          h('li', 'Ett hashvärde av din återställningskod, så att du kan byta lösenord om du glömmer det.'),
          h('li', 'Det du själv väljer att fylla i: land, profilbild, klubb och nivå.'),
          h('li', 'Dina partier, din rating, dina prestationer och din statistik.'),
          h('li', 'Det du skriver till andra: privata meddelanden, chatt, foruminlägg, bloggar och kommentarer.'),
          h('li', 'Vilka du är vän med, följer eller har blockerat, och rapporter du skickar.'),
          h('li', 'Spegelboten: när du skapade den. Den räknar fram din stil ur dina partier – inget extra sparas.')),
        'Vi sparar ingen e-postadress, inget riktigt namn, inga betaluppgifter och ingen position. IP-adresser används bara tillfälligt i minnet för att stoppa lösenordsgissning, och sparas inte.'),
      ...sec('Kakor och lagring i webbläsaren',
        'När du loggar in sätts en enda kaka (sid) som håller dig inloggad. Den används inte för spårning. Inställningar som tema, språk och bräde sparas bara i din webbläsare. Inga kakor från annonsörer eller analystjänster används.'),
      ...sec('Var uppgifterna finns',
        'Sajten körs hos ett webbhotell (Render) och databasen och dagliga säkerhetskopior ligger hos en databastjänst (Turso). Typsnitten hämtas från Google Fonts, vilket betyder att din webbläsare kontaktar Google när sidan laddas.'),
      ...sec('Vem som ser vad',
        'Ditt användarnamn, din rating, dina partier, din profil och det du skriver i forum, bloggar och chattar är synligt för andra. Privata meddelanden ser bara du och mottagaren – och administratören om ett meddelande rapporteras. Administratören kan se rapporter och flaggor för misstänkt fusk.'),
      ...sec('Ta bort ditt konto',
        'Under Inställningar kan du ta bort ditt konto. Då raderas kontot, dina vänner, privata meddelanden, aviseringar, studier, prestationer, din spegelbot och dina personliga uppgifter. Dina spelade partier ligger kvar men utan koppling till dig, eftersom de också tillhör motståndaren. Det du har skrivit i forum, bloggar och chattar ligger kvar men visas som skrivet av ”Borttaget konto”. Säkerhetskopior skrivs över efter sju dagar.'),
      ...sec('Regler',
        h('ul',
          h('li', 'Var schysst. Hot, trakasserier, hat och spam är inte tillåtet.'),
          h('li', 'Ingen hjälp från motorer eller andra personer i rankade partier. Konton som fuskar stängs av.'),
          h('li', 'Ett konto per person. Medvetet förlorade partier för att sänka sin rating är inte tillåtet.'),
          h('li', 'Inlägg och konton som bryter mot reglerna kan tas bort utan förvarning.')),
        'Sajten tillhandahålls som den är, utan garantier. Funktioner kan ändras eller tas bort.'),
      ...sec('Frågor', 'Skriv i forumet under "Om sajten", eller skicka ett privat meddelande till administratören.')),
  };
}

// Välj nivå: visas för alla efter en nollställning av ratingen, tills man har valt.
export function levelView(ctx) {
  const LEVELS = [
    ['new', 'Ny i schack', 'Jag kan hur pjäserna går, men har spelat väldigt lite.', 600],
    ['beginner', 'Nybörjare', 'Jag spelar ibland och kan grunderna, men tappar ofta pjäser.', 800],
    ['intermediate', 'Medel', 'Jag spelar regelbundet och känner till öppningar och enkel taktik.', 1200],
    ['advanced', 'Avancerad', 'Jag spelar mycket, ser taktik och har en egen öppningsrepertoar.', 1600],
    ['expert', 'Expert', 'Jag är klubbspelare eller starkare och tävlar.', 2000],
  ];
  let chosen = 'intermediate';
  const el = h('div.card.narrow.levelpick');
  const draw = (error) => el.replaceChildren(
    h('h2', 'Välj din nivå'),
    h('p', 'Alla ratingar har nollställts så att alla börjar på samma villkor. Välj ungefär hur van du är, så får du en startrating och lagom motstånd. Efter fem rankade partier visas din riktiga rating.'),
    h('div.levels', LEVELS.map(([key, name, desc, r]) => h('button.level' + (chosen === key ? '.active' : ''), { type: 'button', onclick: () => { chosen = key; draw(); } },
      h('strong', name), h('span.muted', desc), h('small', `Startrating ${r}`)))),
    error ? h('p.error', error) : '',
    h('button.primary.big', {
      onclick: async () => {
        try { const r = await api('/api/account/level', { level: chosen }); state.user = r.user; ctx.refresh(); } catch (e) { draw(e.message); }
      },
    }, 'Spara och börja spela'));
  draw();
  return { el };
}

// Glömt lösenord: användarnamn + återställningskod + nytt lösenord.
export function recoverView() {
  const el = h('div.card.narrow');
  const draw = (error) => {
    const user = h('input', { placeholder: 'Användarnamn', autocomplete: 'username', maxlength: 20, required: true });
    const code = h('input', { placeholder: 'Återställningskod (XXXX-XXXX-XXXX-XXXX)', autocomplete: 'off', maxlength: 24, required: true });
    const pass = h('input', { type: 'password', placeholder: 'Nytt lösenord (minst 6 tecken)', autocomplete: 'new-password', minlength: 6, required: true });
    el.replaceChildren(h('h2', 'Glömt lösenordet?'),
      h('p.muted', 'Skriv in återställningskoden du fick när du skapade kontot. Har du tappat bort den kan administratören ge dig en ny – skriv till hen i forumet.'),
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            const r = await api('/api/recover', { username: user.value, code: code.value, password: pass.value });
            state.user = r.user;
            connect();
            el.replaceChildren(h('h2', 'Lösenordet är bytt'), h('p', 'Du är inloggad. Den gamla koden fungerar inte längre – här är din nya:'), recoveryCodeBox(r.recoveryCode),
              h('a.btn.primary', { href: '/play' }, 'Fortsätt'));
          } catch (err) { draw(err.message); }
        },
      }, user, code, pass, error && h('p.error', error), h('button.primary.big', { type: 'submit' }, 'Byt lösenord')),
      h('p', h('a', { href: '/login' }, 'Tillbaka till inloggningen')));
  };
  draw();
  return { el };
}

// Visar en återställningskod med en kopieringsknapp.
export function recoveryCodeBox(code) {
  const msg = h('span.muted');
  return h('div.recoverybox',
    h('code', code),
    h('button.small', { onclick: () => navigator.clipboard?.writeText(code).then(() => { msg.textContent = 'Kopierad.'; }) }, 'Kopiera'), msg,
    h('p.muted', 'Spara koden på ett säkert ställe, till exempel i en lösenordshanterare eller på ett papper. Med den kan du byta lösenord om du glömmer det. Den visas bara nu.'));
}
