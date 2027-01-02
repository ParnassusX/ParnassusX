// Everything Sash can do today, to try it on this computer: the extension with the button
// for other programs, which the store package does not have, and on Windows the program
// that opens them.    npm run trial
// Writes dist/prova/: estensione, to load unpacked, SashPrograms.exe and LEGGIMI.txt. The
// extension has a fixed identity (tools/trial.js), because the program answers only that.
const fs = require('fs');
const path = require('path');
const { shippedFiles, shippedManifest, contents } = require('./package.js');
const CONFIG = require('../lib/config.js');
const TRIAL = require('./trial.js');

const root = path.resolve(__dirname, '..');
const OUT = path.join(root, 'dist', 'prova');
const config = { ...CONFIG, programsUrl: 'https://github.com/ParnassusX/ParnassusX/tree/ccr-6e14a79e-vomjk0/helper/windows' };

const GUIDE = `${CONFIG.brand}, la prova sul tuo computer

1. L'ESTENSIONE
   - In Chrome apri chrome://extensions e accendi "Modalità sviluppatore", in alto a destra.
   - Premi "Carica estensione non pacchettizzata" e scegli la cartella "estensione", qui accanto.
   - Premi "Accetto, inizia" nella pagina che si apre.
   Subito non si sposta niente. Le finestre si muovono quando applichi un layout o dividi lo
   schermo, e quando ricolleghi un monitor tornano dov'erano. "Annulla" rimette tutto com'era.
   - Va anche in Edge, Brave, Opera e Vivaldi. Se usi più browser o più profili, ripeti questi
     passi in ognuno: ciascuno pensa alle sue finestre.

2. I PROGRAMMI DEL PC (solo Windows, se vuoi)
   - Apri SashPrograms.exe, qui accanto. Si installa solo per il tuo utente e te lo dice.
   - In ${CONFIG.brand} apri un layout salvato, i tre puntini, "Altri programmi...".
   - Premi "Permetti a Chrome di parlarci" e poi "Consenti".
   - Scegli i programmi: si apriranno dove sono in quel momento. Anche un altro browser o un
     altro profilo, se è aperto: ha il suo nome, per esempio "Lavoro - Edge".

3. PER TOGLIERE TUTTO
   - L'estensione: chrome://extensions, "Rimuovi". Se ne vanno anche i layout salvati.
   - Sash Programs: Impostazioni di Windows, App installate, "Sash Programs", Disinstalla.

Quando ci sarà la versione dello store, togli questa: due copie insieme si danno fastidio.
`;

function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const name of shippedFiles(config)) {
    const target = path.join(OUT, 'estensione', name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    let data = contents(name, config);
    if (name === 'manifest.json') data = JSON.stringify({ ...shippedManifest(config), key: TRIAL.KEY }, null, 2) + '\n';
    if (name === 'lib/config.js') data = data.toString().replace("programsUrl: ''", `programsUrl: '${config.programsUrl}'`);
    fs.writeFileSync(target, data);
  }
  fs.writeFileSync(path.join(OUT, 'LEGGIMI.txt'), '\ufeff' + GUIDE.replace(/\n/g, '\r\n')); // as Notepad likes it
  console.log(`dist/prova/estensione: ${TRIAL.ID}`);
  if (process.platform !== 'win32') return console.log('SashPrograms.exe is made on Windows.');
  const exe = require('./build-programs.js').build({ out: OUT, id: TRIAL.ID });
  console.log(`dist/prova/${path.basename(exe)}: ${Math.round(fs.statSync(exe).size / 1024)} KB`);
}

if (require.main === module) build();
module.exports = { build, OUT };
