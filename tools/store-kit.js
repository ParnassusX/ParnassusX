// Builds dist/negozio/: the package, the same files to try it first, the pictures
// and an Italian guide to the Chrome Web Store forms, with every text ready to copy,
// in the order in which the forms ask for them.    npm run kit
// The texts come from docs/STORE-LISTING.md, the names from _locales/ and the
// addresses from lib/config.js. The names of the fields are those of Google's
// documentation (developer.chrome.com/docs/webstore), read on 29 December 2026.
const fs = require('fs');
const path = require('path');
const { build, shippedFiles, shippedManifest, zip } = require('./package.js');
const CONFIG = require('../lib/config.js');
const PRO = require('../lib/pro.js');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const site = CONFIG.siteUrl.replace(/\/$/, '');

// What there is to paste, from docs/STORE-LISTING.md.
function listing(text = read('docs/STORE-LISTING.md')) {
  const section = (title) => {
    const part = text.split(`\n## ${title}\n`)[1];
    if (!part) throw new Error(`docs/STORE-LISTING.md has no section "${title}"`);
    return part.split('\n## ')[0].trim();
  };
  // The part in italics is for the day Pro is for sale, and has names to fill in.
  const description = language => section(`Description, ${language}`).split(/\n\*(?:Once|Quando) /)[0].trim();
  const reasons = new Map([...section('Permission justifications').matchAll(/^\| `([^`]+)`[^|]*\| (.+) \|$/gm)].map(([, name, why]) => [name, why.replace(/\*\*/g, '')]));
  const { permissions, optional_permissions = [], optional_host_permissions = [] } = shippedManifest();
  return {
    category: text.match(/\*\*Category:\*\* ([^,.]+)/)[1],
    purpose: section('Single purpose'),
    english: description('English'),
    italian: description('Italian'),
    permissions: [...permissions, ...optional_permissions, ...optional_host_permissions].map(name => ({ name, why: reasons.get(name) })),
    test: section('Test instructions'),
    privacy: `${site}/privacy.html`,
  };
}

const TRIAL = 'estensione-da-provare';
const PICTURES = [
  ['icons/icon128.png', 'icona-128.png'],
  ['store/promo-small.jpg', 'copertina-piccola.jpg'],
  ['store/promo-marquee.jpg', 'copertina-grande.jpg'],
  ...[1, 2, 3, 4, 5].flatMap(n => [
    [`store/en/screenshot-${n}.jpg`, `immagini-inglese/${n}.jpg`],
    [`store/it/screenshot-${n}.jpg`, `immagini-italiano/${n}.jpg`]]),
];

const CSS = `
:root{color-scheme:light dark;--accent:light-dark(#4338ca,#a5b4fc);--on:light-dark(#fff,#0e1020);--bg:light-dark(#f6f6fb,#0e1020);--card:light-dark(#fff,#171a30);--line:light-dark(#dcdff0,#2c3158);--text:light-dark(#14142b,#e9ebf7);--soft:light-dark(#585d7a,#a3a9cc);--warn:light-dark(#fef3c7,#3a2a07);--warn-text:light-dark(#7c3f06,#fcd34d)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:820px;margin:0 auto;padding:32px 18px 80px}
h1{font-size:30px;line-height:1.15;letter-spacing:-.02em;margin:0 0 8px;text-wrap:balance}
h2{font-size:20px;margin:0;letter-spacing:-.01em}
h3{font-size:16px;margin:22px 0 6px}
p{margin:8px 0}ul,ol{margin:8px 0;padding-left:22px}li{margin:6px 0}
a{color:var(--accent)}code{font:14px ui-monospace,Consolas,monospace;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:1px 6px;overflow-wrap:anywhere}
.soft{color:var(--soft)}
section{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;margin:18px 0}
.head{display:flex;align-items:center;gap:12px}
.head .n{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:var(--accent);color:var(--on);font-weight:700}
.head h2{flex:1}
.head label{display:flex;gap:8px;align-items:center;cursor:pointer;font-size:14px;color:var(--soft);white-space:nowrap}
.head input{width:20px;height:20px;accent-color:var(--accent)}
section.done{opacity:.6}
.warn{background:var(--warn);color:var(--warn-text);border-radius:12px;padding:12px 14px;margin:12px 0}
.paste{border:1px solid var(--line);border-radius:12px;margin:10px 0;overflow:hidden}
.paste header{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-bottom:1px solid var(--line)}
.paste header strong{flex:1;min-width:0}
.paste pre{margin:0;padding:12px 14px;max-height:190px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:14px;line-height:1.5}
button{font-family:inherit;font-weight:600;font-size:14px;line-height:1;min-height:36px;padding:0 14px;border-radius:9px;border:0;background:var(--accent);color:var(--on);cursor:pointer}
button.ok{background:#15803d;color:#fff}
.strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin:10px 0}
figure{margin:0;font-size:13px;color:var(--soft)}figure img{display:block;width:100%;height:auto;border-radius:8px;border:1px solid var(--line)}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
`;

const SCRIPT = `
for (const box of document.querySelectorAll('.paste')) box.querySelector('button').addEventListener('click', async (event) => {
  const text = box.querySelector('pre');
  const button = event.currentTarget;
  let copied = await navigator.clipboard.writeText(text.textContent).then(() => true, () => false).catch(() => false);
  if (!copied) { // some viewers do not let a page use the clipboard
    getSelection().selectAllChildren(text);
    copied = document.execCommand('copy');
  }
  button.textContent = copied ? 'Copiato' : 'Selezionato: ora copia';
  button.classList.add('ok');
  setTimeout(() => { button.textContent = 'Copia'; button.classList.remove('ok'); }, 2500);
});
const KEY = 'sash-store-guide';
let done = [];
try { done = JSON.parse(localStorage.getItem(KEY)) || []; } catch (error) { /* it just does not remember */ }
document.querySelectorAll('.head input').forEach((box, i) => {
  const show = () => box.closest('section').classList.toggle('done', box.checked);
  box.checked = done.includes(i); show();
  box.addEventListener('change', () => {
    show();
    done = [...document.querySelectorAll('.head input')].flatMap((b, n) => b.checked ? [n] : []);
    try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (error) { /* the same */ }
  });
});
`;

function guide(texts, packageName) {
  const names = Object.fromEntries(['en', 'it'].map(lang => [lang, JSON.parse(read(`_locales/${lang}/messages.json`)).appName.message]));
  const paste = (label, text) => `<div class="paste"><header><strong>${label}</strong><button type="button" aria-label="Copia: ${label.replace(/<[^>]+>/g, '')}">Copia</button></header><pre tabindex="0">${esc(text)}</pre></div>`;
  let n = 0;
  const step = (title, body) => `<section><div class="head"><span class="n" aria-hidden="true">${++n}</span><h2>${title}</h2><label><input type="checkbox"> Fatto</label></div>${body}</section>`;
  // Read from the folder; where the guide is shown alone, they just do not appear.
  const picture = file => `<figure><img src="${file}" alt="" onerror="this.remove()"><figcaption>${path.basename(file)}</figcaption></figure>`;
  const strip = folder => `<div class="strip">${[1, 2, 3, 4, 5].map(i => picture(`${folder}/${i}.jpg`)).join('')}</div>`;
  const field = name => `<strong lang="en">${name}</strong>`;

  return `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(CONFIG.brand)} sul Chrome Web Store: guida</title><style>${CSS}</style></head>
<body><main>
<h1>${esc(CONFIG.brand)} sul Chrome Web Store, passo per passo</h1>
<p>I file da caricare sono nella stessa cartella di questa guida. Dove c'è «Copia», premi e incolla nel campo con lo stesso nome.</p>
<p class="soft">I nomi dei campi sono quelli inglesi della documentazione di Google. Se il pannello è in italiano possono essere tradotti: l'ordine è lo stesso.</p>

${step('Provala un giorno con i tuoi siti', `
<p>Consigliato: è stata provata su siti finti e su quelli veri, ma senza un account. Con il tuo Gmail, il tuo Slack e il tuo Claude puoi provarla solo tu.</p>
<p class="warn"><strong>Hai molte cose aperte?</strong> Aspetta un momento tranquillo: applicando un layout, le finestre con quei siti si spostano. «Annulla» le rimette dov'erano.</p>
${paste('Apri questa pagina in Chrome', 'chrome://extensions')}
<ol>
<li>In alto a destra accendi <strong>Modalità sviluppatore</strong>, premi <strong>Carica estensione non pacchettizzata</strong> e scegli la cartella <code>${TRIAL}</code>.</li>
<li>Premi <strong>Accetto, inizia</strong>, poi <strong>Apri l'impostazione</strong>: deve essere scelto «Continua dal punto in cui avevi interrotto».</li>
<li>Clicca l'icona di ${esc(CONFIG.brand)}, poi <strong>Gestisci</strong>. Dalla <strong>Libreria</strong> aggiungi «Inizio giornata» e applicalo. Nel suo menu, i tre puntini, scegli <strong>Apri automaticamente su questi schermi</strong>.</li>
<li>Chiudi Chrome dal suo menu ⋮ con <strong>Esci</strong> e riaprilo. Ogni sito deve esserci <strong>una volta sola</strong>, al suo posto.</li>
<li>Ora chiudi le finestre una alla volta con la X e riapri Chrome: torna solo l'ultima. Clicca l'icona di ${esc(CONFIG.brand)} e premi <strong>Riaprile</strong>.</li>
</ol>
<p>Se qualcosa non torna, mandami una foto. Quando installerai quella dello store, togli questa: due copie insieme si danno fastidio.</p>`)}

${step('Prepara un account Google dedicato', `
<ul>
<li>Google consiglia un account nuovo, solo per le estensioni: <strong>dopo non si può più cambiare indirizzo</strong>, e lì arrivano tutti gli avvisi.</li>
<li>Attiva la <a href="https://myaccount.google.com/security/signinoptions/two-step-verification/enroll-welcome" target="_blank" rel="noreferrer">verifica in due passaggi</a>: senza, non si può pubblicare.</li>
<li>Ti serve una carta per i 5 dollari della registrazione. Si pagano una volta sola.</li>
</ul>`)}

${step('Registrati come sviluppatore', `
<ol>
<li>Con quell'account apri il <a href="https://chrome.google.com/webstore/devconsole" target="_blank" rel="noreferrer">pannello per sviluppatori</a>.</li>
<li>Leggi e accetta il contratto: ${field('I have read and agree to the Developer Agreement and Policies')}.</li>
<li>Paga i 5 dollari: ${field('Pay registration fee')}.</li>
</ol>`)}

${step('Compila la pagina Account', `
<p>È nel menu a sinistra: ${field('Account')}.</p>
<h3>${field('Publisher display name')}</h3>
<p>Il nome che tutti vedono sotto l'estensione. Va bene il tuo, o quello del prodotto:</p>
${paste('Publisher display name', CONFIG.brand)}
<h3>${field('Contact email address')}</h3>
<p class="warn"><strong>Questo indirizzo è pubblico.</strong> Usa quello nuovo, non il tuo personale. Google ti manda un'email con un link: cliccalo per confermarlo.</p>
<h3>${field('Item support')}</h3>
<p>Accendi ${field('Visibility')}: nella pagina di ${esc(CONFIG.brand)} compare uno spazio dove chi ha un problema ti scrive, e tu rispondi da questo pannello senza dare un altro indirizzo.</p>
<h3>${field('Trader declaration')}</h3>
<p>È una dichiarazione tua: Google scrive che non può dirti quale scegliere, e nemmeno io.</p>
<ul>
<li>${field('This is a trader account')}: lo fai per il tuo lavoro o la tua attività. Nome, indirizzo e telefono diventano <strong>pubblici</strong> in fondo alla scheda, e il telefono si conferma con un SMS.</li>
<li>${field('This is a non-trader account')}: lo fai fuori dal lavoro. Chi installa nell'Unione Europea viene avvisato che con te non valgono i diritti dei consumatori.</li>
</ul>
<p>Oggi ${esc(CONFIG.brand)} è gratis e non vende niente. La scelta si può cambiare, e va riguardata con il commercialista il giorno in cui accendi la vendita.</p>
<h3>${field('Address')}</h3>
<p>Lascialo vuoto: serve a chi vende qualcosa.</p>`)}

${step('Carica il pacchetto', `
<ol>
<li>Menu a sinistra, ${field('Items')}, poi il pulsante ${field('Add new item')}.</li>
<li>Scegli <code>${esc(packageName)}</code>. Caricalo così com'è, <strong>senza aprirlo</strong>.</li>
</ol>
<p>Il nome lo legge da solo: «${esc(names.en)}» in inglese, «${esc(names.it)}» in italiano. Si può cambiare più avanti con un aggiornamento.</p>
<p class="soft">«${esc(CONFIG.brand)}» è libero negli store di Chrome, Edge e Firefox, ma nessuno ha controllato i marchi registrati. La ricerca gratuita è su <a href="https://www.tmdn.org/tmview/" target="_blank" rel="noreferrer">TMview</a>.</p>`)}

${step('Pagina Store listing', `
<p>In alto scegli la lingua: comincia da <strong>English</strong>.</p>
${paste('Description, in inglese', texts.english)}
<ul>
<li>${field('Category')}: <strong lang="en">${esc(texts.category)}</strong>.</li>
<li>${field('Language')}: English.</li>
<li>${field('Store icon')}: <code>icona-128.png</code></li>
<li>${field('Screenshots')}: i cinque file di <code>immagini-inglese</code>, in ordine.</li>
<li>${field('Small promo tile')}: <code>copertina-piccola.jpg</code></li>
<li>${field('Marquee promo tile')}: <code>copertina-grande.jpg</code></li>
</ul>
<div class="strip">${['icona-128.png', 'copertina-piccola.jpg', 'copertina-grande.jpg'].map(picture).join('')}</div>
${strip('immagini-inglese')}
${paste('Homepage URL', site)}
<p>${field('Official URL')} e ${field('Support URL')}: lasciali vuoti. ${field('Mature content')}: spento.</p>
<h3>Ora l'italiano</h3>
<p>Cambia la lingua in alto in <strong>Italian</strong>. Vanno rifatte solo la descrizione e le immagini (${field('Localized screenshots')}): icona e copertine valgono per tutte le lingue.</p>
${paste('Description, in italiano', texts.italian)}
${strip('immagini-italiano')}
<p>Premi ${field('Save draft')}.</p>`)}

${step('Pagina Privacy', `
<p>È quella che chi revisiona legge con più attenzione. Le risposte corrispondono a quello che l'estensione fa davvero.</p>
${paste('Single purpose', texts.purpose)}
<h3>${field('Permission justification')}</h3>
${texts.permissions.map(({ name, why }) => paste(esc(name), why)).join('\n')}
<h3>${field('Remote code')}</h3>
<p>Scegli <strong>No</strong>: tutto il codice è nel pacchetto.</p>
<h3>${field('Data usage')}</h3>
<ul>
<li>Spunta <strong>solo</strong> ${field('Web history')}. Vale anche per i dati che restano sul computer dell'utente: dirlo è obbligatorio, e non dirlo è un motivo di rifiuto.</li>
<li>Sotto, spunta tutte e tre le dichiarazioni: non vendi i dati, non li usi per altri scopi, non li usi per valutare il credito. Sono vere.</li>
</ul>
${paste('Privacy policy URL', texts.privacy)}`)}

${step('Pagina Distribution', `
<ul>
<li>${field('Payments')}, se compare: <strong lang="en">${PRO.forSale(CONFIG) ? 'Contains in-app purchases' : 'Free'}</strong>.</li>
<li>${field('Visibility')}: <strong lang="en">Public</strong>. Con <span lang="en">Unlisted</span> la vede solo chi ha il link: la revisione è la stessa.</li>
<li>Paesi: tutti (${field('All regions')}).</li>
</ul>`)}

${step('Pagina Test instructions', `
<p>Lascia vuoti ${field('Username')} e ${field('Password')}. Spiega a chi revisiona come provarla senza un secondo monitor.</p>
${paste('Additional instructions', texts.test)}`)}

${step('Invia', `
<ol>
<li>Premi ${field('Submit for review')}. Se è spento manca un campo obbligatorio: se non lo trovi, mandami una foto dello schermo.</li>
<li>Nella finestra che si apre lascia la spunta: appena approvata, va online da sola. Se la togli, dopo l'approvazione hai 30 giorni per pubblicarla tu.</li>
</ol>
<p>Google scrive che di solito bastano pochi giorni, ma può volerci qualche settimana. Per i nuovi sviluppatori guardano con più attenzione.</p>`)}

${step('Dopo', `
<ul>
<li><strong>Approvata:</strong> mandami l'indirizzo della pagina. Lo metto sul sito, dove ora c'è scritto «Presto sul Chrome Web Store».</li>
<li><strong>Rifiutata:</strong> niente di grave. L'email contiene un codice, per esempio «Purple Potassium»: incollamela e correggo.</li>
</ul>`)}
</main><script>${SCRIPT}</script></body></html>
`;
}

function buildKit() {
  const archive = build();
  const packageName = path.basename(archive);
  const files = [
    { name: 'guida.html', data: Buffer.from(guide(listing(), packageName)) },
    { name: packageName, data: fs.readFileSync(archive) },
    ...PICTURES.map(([from, name]) => ({ name, data: fs.readFileSync(path.join(root, from)) })),
    ...shippedFiles().map(name => ({ name: `${TRIAL}/${name}`, data: fs.readFileSync(path.join(root, 'dist', 'extension', name)) })),
  ];
  const out = path.join(root, 'dist', 'negozio');
  for (const { name, data } of files) {
    fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
    fs.writeFileSync(path.join(out, name), data);
  }
  fs.writeFileSync(`${out}.zip`, zip(files.map(file => ({ ...file, name: `negozio/${file.name}` }))));
  console.log(`dist/negozio/: ${files.length} files. Start from guida.html.`);
}

if (require.main === module) buildKit();
module.exports = { listing, guide, PICTURES };
