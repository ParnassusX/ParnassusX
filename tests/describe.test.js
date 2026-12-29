const test = require('node:test');
const assert = require('node:assert/strict');
const DESCRIBE = require('../lib/describe.js');
const SHAPES = require('../lib/shapes.js');
const WLM = require('../lib/layout.js');

// What each sentence means, as "what left,top widthxheight screen" in hundredths of the
// screen. Most were written before the rules, by somebody who did not write them.
const SENTENCES = [
  ["whatsapp piccolo a destra e claude code grande a sinistra", "Claude Code 0,0 67x100 | WhatsApp 67,0 33x100"],
  ["claude code grande, whatsapp e slack", "Claude Code 0,0 67x100 | WhatsApp 67,0 33x50 | Slack 67,50 33x50"],
  ["sul monitor sopra tradingview a tutto schermo, sul portatile gmail e whatsapp affiancati", "TradingView 0,0 100x100 above | Gmail 0,0 50x100 laptop | WhatsApp 50,0 50x100 laptop"],
  ["8 grafici piccoli", "charts 0,0 25x50 | charts 25,0 25x50 | charts 50,0 25x50 | charts 75,0 25x50 | charts 0,50 25x50 | charts 25,50 25x50 | charts 50,50 25x50 | charts 75,50 25x50"],
  ["gmail e calendario", "Gmail 0,0 50x100 | calendar 50,0 50x100"],
  ["4 finestre", "? 0,0 50x50 | ? 50,0 50x50 | ? 0,50 50x50 | ? 50,50 50x50"],
  ["in alto due grafici, sotto a sinistra notizie e a destra posta", "charts 0,0 50x50 | charts 50,0 50x50 | news 0,50 50x50 | mail 50,50 50x50"],
  ["trading: 4 grafici a sinistra e notizie a destra", "charts 0,0 25x50 | charts 25,0 25x50 | charts 0,50 25x50 | charts 25,50 25x50 | news 50,0 50x100"],
  ["un grafico grande e sei piccoli", "charts 0,0 67x100 | charts 67,0 17x33 | charts 83,0 17x33 | charts 67,33 17x33 | charts 83,33 17x33 | charts 67,67 17x33 | charts 83,67 17x33"],
  ["la chat di slack a destra e la posta di outlook a sinistra", "Outlook 0,0 50x100 | Slack 50,0 50x100"],
  ["whatsapp a destr e gmail a sinitra", "Gmail 0,0 50x100 | WhatsApp 50,0 50x100"],
  ["whatsap piccolo a destra, claude code grade a sinistra", "Claude Code 0,0 67x100 | WhatsApp 67,0 33x100"],
  ["youtueb a sinistra e notion a detra", "YouTube 0,0 50x100 | Notion 50,0 50x100"],
  ["gmail a sinistra", "Gmail 0,0 50x100"],
  ["spotify piccolo in basso a destra", "Spotify 67,50 33x50"],
  ["posta a sinistra e calendario a destra", "mail 0,0 50x100 | calendar 50,0 50x100"],
  ["a sinistra la posta, a destra il calendario", "mail 0,0 50x100 | calendar 50,0 50x100"],
  ["gmail grande a sinistra, whatsapp e slack a destra uno sopra l'altro", "Gmail 0,0 67x100 | WhatsApp 67,0 33x50 | Slack 67,50 33x50"],
  ["tre colonne: gmail, slack, notion", "Gmail 0,0 33x100 | Slack 33,0 33x100 | Notion 67,0 33x100"],
  ["claude code al centro, a sinistra la posta, a destra whatsapp", "mail 0,0 33x100 | Claude Code 33,0 33x100 | WhatsApp 67,0 33x100"],
  ["otto grafici di tradingview in griglia", "TradingView 0,0 25x50 | TradingView 25,0 25x50 | TradingView 50,0 25x50 | TradingView 75,0 25x50 | TradingView 0,50 25x50 | TradingView 25,50 25x50 | TradingView 50,50 25x50 | TradingView 75,50 25x50"],
  ["quattro finestre tradingview, due sopra e due sotto", "TradingView 0,0 50x50 | TradingView 50,0 50x50 | TradingView 0,50 50x50 | TradingView 50,50 50x50"],
  ["documento in due terzi dello schermo a sinistra e le fonti a destra", "docs 0,0 67x100 | reference 67,0 33x100"],
  ["posta a tutto schermo sul portatile e il calendario sul monitor grande", "mail 0,0 100x100 laptop | calendar 0,0 100x100 big"],
  ["calendario in alto a destra, posta in basso a destra, documento a sinistra", "docs 0,0 50x100 | calendar 50,0 50x50 | mail 50,50 50x50"],
  ["whatsapp piccolo nell'angolo in basso a destra e il documento grande", "docs 0,0 75x100 | WhatsApp 75,50 25x50"],
  ["metà e metà: github e la documentazione", "GitHub 0,0 50x100 | reference 50,0 50x100"],
  ["meet a sinistra due terzi, appunti a destra", "Google Meet 0,0 67x100 | notes 67,0 33x100"],
  ["3 finestre affiancate", "? 0,0 33x100 | ? 33,0 33x100 | ? 67,0 33x100"],
  ["dividi lo schermo in quattro", "? 0,0 50x50 | ? 50,0 50x50 | ? 0,50 50x50 | ? 50,50 50x50"],
  ["youtube in piccolo in basso a destra e notion nel resto", "Notion 0,0 75x100 | YouTube 75,50 25x50"],
  ["slack sul portatile, github e jira affiancati sul monitor", "Slack 0,0 100x100 laptop | GitHub 0,0 50x100 big | Jira 50,0 50x100 big"],
  ["figma a sinistra al 70%, slack a destra al 30%", "Figma 0,0 70x100 | Slack 70,0 30x100"],
  ["una finestra grande al centro e due strette ai lati", "? 0,0 25x100 | ? 25,0 50x100 | ? 75,0 25x100"],
  ["a destra calendario e sotto whatsapp, a sinistra la posta", "mail 0,0 50x100 | calendar 50,0 50x50 | WhatsApp 50,50 50x50"],
  ["vorrei la mail nella metà sinistra e slack nella metà destra", "mail 0,0 50x100 | Slack 50,0 50x100"],
  ["mettimi whatsapp sul lato destro, stretto, e claude su tutto il resto", "Claude 0,0 67x100 | WhatsApp 67,0 33x100"],
  ["gmail e calendario uno accanto all'altro", "Gmail 0,0 50x100 | calendar 50,0 50x100"],
  ["schermo diviso a metà tra documento e chatgpt", "docs 0,0 50x100 | ChatGPT 50,0 50x100"],
  ["tradingview sul monitor di sinistra e le notizie su quello di destra", "TradingView 0,0 100x100 left | news 0,0 100x100 right"],
  ["sei grafici, tre sopra e tre sotto", "charts 0,0 33x50 | charts 33,0 33x50 | charts 67,0 33x50 | charts 0,50 33x50 | charts 33,50 33x50 | charts 67,50 33x50"],
  ["a sinistra teams con sotto outlook, a destra excel", "Teams 0,0 50x50 | Outlook 0,50 50x50 | Excel 50,0 50x100"],
  ["il documento occupa due terzi e wikipedia un terzo", "docs 0,0 67x100 | Wikipedia 67,0 33x100"],
  ["figma in grande e la chat di slack piccola di lato", "Figma 0,0 67x100 | Slack 67,0 33x100"],
  ["metti github sopra e jira sotto", "GitHub 0,0 100x50 | Jira 0,50 100x50"],
  ["posta, calendario, whatsapp e slack tutti in vista", "mail 0,0 50x50 | calendar 50,0 50x50 | WhatsApp 0,50 50x50 | Slack 50,50 50x50"],
  ["zoom in alto a sinistra, sotto gli appunti, a destra la presentazione", "Zoom 0,0 50x50 | notes 0,50 50x50 | slides 50,0 50x100"],
  ["due colonne, nella prima gmail e nella seconda trello", "Gmail 0,0 50x100 | Trello 50,0 50x100"],
  ["youtube nell'angolo in alto a destra e docs che riempie il resto", "docs 0,0 75x100 | YouTube 75,0 25x50"],
  ["voglio repubblica.it a sinistra e corriere.it a destra", "https://repubblica.it 0,0 50x100 | https://corriere.it 50,0 50x100"],
  ["tieni la posta a sinistra e tradingview a destra", "mail 0,0 50x100 | TradingView 50,0 50x100"],
  ["chatgpt nella colonna di sinistra, documento in quella di destra", "ChatGPT 0,0 50x100 | docs 50,0 50x100"],
  ["metà schermo per github, l'altra metà per slack", "GitHub 0,0 50x100 | Slack 50,0 50x100"],
  ["quattro grafici in due file", "charts 0,0 50x50 | charts 50,0 50x50 | charts 0,50 50x50 | charts 50,50 50x50"],
  ["notion a tutto schermo", "Notion 0,0 100x100"],
  ["whatsapp telegram e slack in colonna a destra, gmail a sinistra", "Gmail 0,0 50x100 | WhatsApp 50,0 50x33 | Telegram 50,33 50x33 | Slack 50,67 50x33"],
  ["meet in alto e gli appunti in basso", "Google Meet 0,0 100x50 | notes 0,50 100x50"],
  ["excel a sinistra largo due terzi e a destra la calcolatrice", "Excel 0,0 67x100 | \"calcolatrice\" 67,0 33x100"],
  ["il calendario sul portatile e tutto il resto sul monitor", "calendar 0,0 100x100 laptop"],
  ["prima gmail poi calendario poi slack da sinistra a destra", "Gmail 0,0 33x100 | calendar 33,0 33x100 | Slack 67,0 33x100"],
  ["mail on top, slack at the bottom left, teams bottom right", "mail 0,0 100x50 | Slack 0,50 50x50 | Teams 50,50 50x50"],
  ["a big spreadsheet with a small calculator on the right", "sheets 0,0 67x100 | \"calculator\" 67,0 33x100"],
  ["claude in the middle, mail and calendar on the sides", "mail 0,0 33x100 | Claude 33,0 33x100 | calendar 67,0 33x100"],
  ["gmail on the right", "Gmail 50,0 50x100"],
  ["gmail on the left, calendar on the right", "Gmail 0,0 50x100 | calendar 50,0 50x100"],
  ["mail left, calendar right", "mail 0,0 50x100 | calendar 50,0 50x100"],
  ["big doc on the left and slack and whatsapp stacked on the right", "docs 0,0 67x100 | Slack 67,0 33x50 | WhatsApp 67,50 33x50"],
  ["three columns with gmail, slack and notion", "Gmail 0,0 33x100 | Slack 33,0 33x100 | Notion 67,0 33x100"],
  ["4x2 grid of tradingview", "TradingView 0,0 25x50 | TradingView 25,0 25x50 | TradingView 50,0 25x50 | TradingView 75,0 25x50 | TradingView 0,50 25x50 | TradingView 25,50 25x50 | TradingView 50,50 25x50 | TradingView 75,50 25x50"],
  ["eight charts in a grid", "charts 0,0 25x50 | charts 25,0 25x50 | charts 50,0 25x50 | charts 75,0 25x50 | charts 0,50 25x50 | charts 25,50 25x50 | charts 50,50 25x50 | charts 75,50 25x50"],
  ["claude in the middle, mail on the left, whatsapp on the right", "mail 0,0 33x100 | Claude 33,0 33x100 | WhatsApp 67,0 33x100"],
  ["calendar top right, mail bottom right, google docs on the left", "Google Docs 0,0 50x100 | calendar 50,0 50x50 | mail 50,50 50x50"],
  ["zoom two thirds on the left, notes on the right", "Zoom 0,0 67x100 | notes 67,0 33x100"],
  ["figma 70% left, slack 30% right", "Figma 0,0 70x100 | Slack 70,0 30x100"],
  ["split the screen in four", "? 0,0 50x50 | ? 50,0 50x50 | ? 0,50 50x50 | ? 50,50 50x50"],
  ["github and jira side by side on the monitor, slack on the laptop", "GitHub 0,0 50x100 big | Jira 50,0 50x100 big | Slack 0,0 100x100 laptop"],
  ["youtube small in the bottom right corner, notion everywhere else", "Notion 0,0 75x100 | YouTube 75,50 25x50"],
  ["two rows: news on top, charts below", "news 0,0 100x50 | charts 0,50 100x50"],
  ["mail full screen on the second monitor", "mail 0,0 100x100 second"],
  ["put my calendar next to my mail", "calendar 0,0 50x100 | mail 50,0 50x100"],
  ["one wide window in the center and two narrow ones on the sides", "? 0,0 25x100 | ? 25,0 50x100 | ? 75,0 25x100"],
  ["spreadsheet on top, two charts below", "sheets 0,0 100x50 | charts 0,50 50x50 | charts 50,50 50x50"],
  ["chatgpt on the left third, my doc on the rest", "ChatGPT 0,0 33x100 | docs 33,0 67x100"],
  ["i want to see slack, gmail and calendar at the same time", "Slack 0,0 33x100 | Gmail 33,0 33x100 | calendar 67,0 33x100"],
  ["I need my inbox on the left half and Slack on the right half", "mail 0,0 50x100 | Slack 50,0 50x100"],
  ["whatsapp as a narrow strip on the right, claude taking the remaining space", "Claude 0,0 67x100 | WhatsApp 67,0 33x100"],
  ["github beside jira", "GitHub 0,0 50x100 | Jira 50,0 50x100"],
  ["split screen between google docs and chatgpt", "Google Docs 0,0 50x100 | ChatGPT 50,0 50x100"],
  ["tradingview on the left monitor and news on the right monitor", "TradingView 0,0 100x100 left | news 0,0 100x100 right"],
  ["six charts, three above and three below", "charts 0,0 33x50 | charts 33,0 33x50 | charts 67,0 33x50 | charts 0,50 33x50 | charts 33,50 33x50 | charts 67,50 33x50"],
  ["teams on the left with outlook under it, excel on the right", "Teams 0,0 50x50 | Outlook 0,50 50x50 | Excel 50,0 50x100"],
  ["google doc takes two thirds, wikipedia one third", "Google Docs 0,0 67x100 | Wikipedia 67,0 33x100"],
  ["figma large with a small slack beside it", "Figma 0,0 67x100 | Slack 67,0 33x100"],
  ["put github above jira", "GitHub 0,0 100x50 | Jira 0,50 100x50"],
  ["gmail, calendar, whatsapp and slack in the four corners", "Gmail 0,0 50x50 | calendar 50,0 50x50 | WhatsApp 0,50 50x50 | Slack 50,50 50x50"],
  ["zoom top left, notes under it, slides on the right", "Zoom 0,0 50x50 | notes 0,50 50x50 | slides 50,0 50x100"],
  ["two columns, gmail in the first and trello in the second", "Gmail 0,0 50x100 | Trello 50,0 50x100"],
  ["youtube in the upper right corner and docs filling the rest", "docs 0,0 75x100 | YouTube 75,0 25x50"],
  ["nytimes.com left, bbc.co.uk right", "https://nytimes.com 0,0 50x100 | https://bbc.co.uk 50,0 50x100"],
  ["keep mail on the left and tradingview on the right", "mail 0,0 50x100 | TradingView 50,0 50x100"],
  ["chatgpt in the left column, my document in the right one", "ChatGPT 0,0 50x100 | docs 50,0 50x100"],
  ["half the screen for github, the other half for slack", "GitHub 0,0 50x100 | Slack 50,0 50x100"],
  ["four charts in two rows", "charts 0,0 50x50 | charts 50,0 50x50 | charts 0,50 50x50 | charts 50,50 50x50"],
  ["notion full screen", "Notion 0,0 100x100"],
  ["whatsapp, telegram and slack in a column on the right, gmail on the left", "Gmail 0,0 50x100 | WhatsApp 50,0 50x33 | Telegram 50,33 50x33 | Slack 50,67 50x33"],
  ["meet at the top and notes at the bottom", "Google Meet 0,0 100x50 | notes 0,50 100x50"],
  ["excel on the left two thirds wide and a calculator on the right", "Excel 0,0 67x100 | \"calculator\" 67,0 33x100"],
  ["youtube on top of notion", "YouTube 0,0 100x50 | Notion 0,50 100x50"],
  ["gmail then calendar then slack from left to right", "Gmail 0,0 33x100 | calendar 33,0 33x100 | Slack 67,0 33x100"],
];

SENTENCES.push(
  ['tradingview full screen on the monitor above, gmail and whatsapp side by side on the laptop', 'TradingView 0,0 100x100 above | Gmail 0,0 50x100 laptop | WhatsApp 50,0 50x100 laptop'],
  ['slack on the monitor on the left, notion on the right screen', 'Slack 0,0 100x100 left | Notion 0,0 100x100 right'],
);

// For every morning, in the words people use.
const MORNINGS = [
  ['la mattina voglio WhatsApp, Slack e Claude', 'WhatsApp 0,0 33x100 | Slack 33,0 33x100 | Claude 67,0 33x100'],
  ['quando accendo il computer apri gmail a sinistra e il calendario a destra', 'Gmail 0,0 50x100 | calendar 50,0 50x100'],
  ['ogni mattina WhatsApp, Slack, Claude e un foglio di calcolo', 'WhatsApp 0,0 50x50 | Slack 50,0 50x50 | Claude 0,50 50x50 | sheets 50,50 50x50'],
  ["all'avvio del computer quattro grafici in griglia", 'charts 0,0 50x50 | charts 50,0 50x50 | charts 0,50 50x50 | charts 50,50 50x50'],
  ['quando collego il monitor slack a sinistra e notion a destra', 'Slack 0,0 50x100 | Notion 50,0 50x100'],
  ['every morning open Gmail and my calendar', 'Gmail 0,0 50x100 | calendar 50,0 50x100'],
  ['when I turn on the pc slack on the left, notion on the right', 'Slack 0,0 50x100 | Notion 50,0 50x100'],
  ['ogni giorno gmail', 'Gmail 0,0 100x100'],
];

// Common ones that went wrong when somebody else tried.
SENTENCES.push(
  ['dividi in tre: gmail, slack e notion', 'Gmail 0,0 33x100 | Slack 33,0 33x100 | Notion 67,0 33x100'],
  ['split in two: docs and claude', 'docs 0,0 50x100 | Claude 50,0 50x100'],
  ['dividi lo schermo tra gmail e slack', 'Gmail 0,0 50x100 | Slack 50,0 50x100'],
  ['tre finestre: gmail, slack e notion', 'Gmail 0,0 33x100 | Slack 33,0 33x100 | Notion 67,0 33x100'],
  ['three windows: gmail on the left, slack and notion on the right', 'Gmail 0,0 50x100 | Slack 50,0 50x50 | Notion 50,50 50x50'],
  ['quattro finestre: gmail, slack', 'Gmail 0,0 50x50 | Slack 50,0 50x50 | ? 0,50 50x50 | ? 50,50 50x50'],
  ['gmail a destra di slack', 'Slack 0,0 50x100 | Gmail 50,0 50x100'],
  ['slack a sinistra di gmail', 'Slack 0,0 50x100 | Gmail 50,0 50x100'],
  ['gmail to the right of slack', 'Slack 0,0 50x100 | Gmail 50,0 50x100'],
  ['calendar on the left of the screen, mail on the right', 'calendar 0,0 50x100 | mail 50,0 50x100'],
  ['4 finestre uguali con i grafici di tradingview', 'TradingView 0,0 50x50 | TradingView 50,0 50x50 | TradingView 0,50 50x50 | TradingView 50,50 50x50'],
  ['dividi in due: sopra meet, sotto gli appunti', 'Google Meet 0,0 100x50 | notes 0,50 100x50'],
  ['a destra una colonna con whatsapp, telegram e spotify, il documento a sinistra', 'docs 0,0 50x100 | WhatsApp 50,0 50x33 | Telegram 50,33 50x33 | Spotify 50,67 50x33'],
  ['whatsapp below slack on the right, figma on the left', 'Figma 0,0 50x100 | Slack 50,0 50x50 | WhatsApp 50,50 50x50'],
  ['otto finestre su due righe', '? 0,0 25x50 | ? 25,0 25x50 | ? 50,0 25x50 | ? 75,0 25x50 | ? 0,50 25x50 | ? 25,50 25x50 | ? 50,50 25x50 | ? 75,50 25x50'],
  ['eight windows in two rows', '? 0,0 25x50 | ? 25,0 25x50 | ? 50,0 25x50 | ? 75,0 25x50 | ? 0,50 25x50 | ? 25,50 25x50 | ? 50,50 25x50 | ? 75,50 25x50'],
);

const NOT_LAYOUTS = ['netflix', 'netflix e chill', 'metti tutto a posto', 'posta', '', 'che tempo fa domani', 'make me rich', 'chiudi tutto', 'ordina le mie schede per argomento', 'book a flight to rome', 'ciao',
  'aggiungi un promemoria', 'what is this', 'rendi il browser più veloce', 'summarize this page', 'trova un volo per parigi', 'quanto fa due più due', 'chiudi le schede doppie', 'raggruppa le schede per progetto',
  'ricordami la riunione alle tre', 'write an email to my boss', 'which tab is playing music', 'close duplicate tabs', 'open the calendar', 'set the theme to dark', 'cerca ristoranti a sinistra del fiume', 'apri netflix',
  'copia i contatti da Gmail a Slack', 'manda su WhatsApp il link di YouTube', 'perché Slack e Teams sono lenti', 'chiudi Gmail e Slack', 'togli le notifiche di WhatsApp e Slack', 'sync Gmail with Notion',
  'close Slack and Gmail', 'why are Teams and Outlook so slow', 'export my Trello board to Notion', 'compare ChatGPT and Claude', 'traduci la mail e mandala su Slack', 'which one is better, Notion or Trello',
  'traduci questa pagina', 'turn left at the next street', 'remind me to call mum', 'why is chrome so slow'];

const hundredths = n => Math.round(n * 100);
const say = ({ windows }) => windows.map(w => `${w.url || (w.site && w.site.name) || w.kind || (w.label && `"${w.label}"`) || '?'} ${hundredths(w.x)},${hundredths(w.y)} ${hundredths(w.w)}x${hundredths(w.h)}${w.screen ? ` ${w.screen}` : ''}`).join(' | ');

test('sentences in Italian and English become the layout they describe', () => {
  for (const [sentence, meaning] of SENTENCES) assert.equal(say(DESCRIBE.read(sentence)), meaning, sentence);
});

test('"every morning" is not part of the picture, it says when', () => {
  for (const [sentence, meaning] of MORNINGS) {
    assert.equal(say(DESCRIBE.read(sentence)), meaning, sentence);
    assert.equal(DESCRIBE.read(sentence).always, true, sentence);
  }
  assert.equal(DESCRIBE.read('calendario sul portatile e posta sul monitor').always, false);
  assert.equal(DESCRIBE.read('ogni mattina').windows.length, 0);
});

test('an unknown word does not throw away the ones that are known', () => {
  const { windows, unknown } = DESCRIBE.read('voglio gmail, slack e il gestionale');
  assert.equal(windows.length, 2);
  assert.deepEqual(unknown, ['gestionale']);
  assert.equal(DESCRIBE.read('when I start the computer open WhatsApp, Slack, Claude and my budget sheet').windows.length, 4);
});

test('what does not describe a layout is refused, not guessed', () => {
  for (const sentence of NOT_LAYOUTS) assert.equal(say(DESCRIBE.read(sentence)), '', sentence);
});

test('words that are not understood are named', () => {
  assert.deepEqual(DESCRIBE.read('gmail a sinistra e il gestionale a destra').unknown, ['gestionale']);
  assert.deepEqual(DESCRIBE.read('gmail a sinistra e slack a destra').unknown, []);
});

test('whatever is written, no error, nothing off the screen, nothing on top of something else', () => {
  const words = 'gmail slack posta a destra sinistra sopra sotto e , in alto grande piccolo 4 finestre colonne 2x3 due terzi 30% resto angolo monitor portatile griglia ? zzz %% (( ai lati centro calendario tutto schermo x.com sei dieci'.split(' ');
  let seed = 7;
  const random = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 6000; i++) {
    const sentence = Array.from({ length: 1 + random(14) }, () => words[random(words.length)]).join(' ');
    const { windows } = DESCRIBE.read(sentence);
    assert.ok(windows.length <= 16, sentence);
    windows.forEach((a, n) => {
      assert.ok(a.x > -0.001 && a.y > -0.001 && a.w > 0 && a.h > 0 && a.x + a.w < 1.001 && a.y + a.h < 1.001, sentence);
      for (const b of windows.slice(n + 1)) {
        const over = a.screen === b.screen && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.001 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.001;
        assert.ok(!over, sentence);
      }
    });
  }
  assert.doesNotThrow(() => DESCRIBE.read('a'.repeat(100000)));
});

// ---- On real screens, with real pages ----
const display = (id, left, top, width, height, more = {}) => ({ id, isPrimary: false, bounds: { left, top, width, height }, workArea: { left, top, width, height: height - 40 }, ...more });
const LAPTOP = display('laptop', 0, 0, 1536, 864, { isPrimary: true, isInternal: true });
const ABOVE = display('above', -190, -1080, 1920, 1080);
const BESIDE = display('beside', 1536, 0, 2560, 1440);

test('a screen is found by what people call it, or not at all', () => {
  const at = (word, ...displays) => (SHAPES.displayFor(word, displays) || {}).id;
  assert.equal(at('laptop', ABOVE, LAPTOP), 'laptop');
  assert.equal(at('above', LAPTOP, ABOVE), 'above');
  assert.equal(at('below', LAPTOP, ABOVE), 'laptop');
  assert.equal(at('left', LAPTOP, ABOVE), undefined, 'one above the other: neither is on the left');
  assert.equal(at('right', LAPTOP, BESIDE), 'beside');
  assert.equal(at('left', LAPTOP, BESIDE), 'laptop');
  assert.equal(at('above', LAPTOP, BESIDE), undefined);
  assert.equal(at('big', LAPTOP, BESIDE), 'beside');
  assert.equal(at('second', LAPTOP, BESIDE), 'beside');
  assert.equal(at('third', LAPTOP, BESIDE), undefined);
  assert.equal(at('second', LAPTOP), undefined);
  assert.equal(at(null, BESIDE, LAPTOP), 'laptop', 'the main one');
});

const tab = (id, url, title) => ({ id, url, title });
const drawn = (sentence, displays, tabs) => DESCRIBE.toLayout(DESCRIBE.read(sentence).windows, displays, tabs);

test('the pages that are open are used before the addresses of the sites', () => {
  const tabs = [tab(1, 'https://outlook.live.com/mail/0/', 'Posta'), tab(2, 'https://github.com/me/work/pull/7', 'Fix')];
  const { windows, empty } = drawn('posta a sinistra e github a destra', [LAPTOP], tabs);
  assert.deepEqual(windows.map(win => win.tabs[0].url), ['https://outlook.live.com/mail/0/', 'https://github.com/me/work/pull/7']);
  assert.deepEqual(empty, []);
  assert.deepEqual(drawn('posta a sinistra e github a destra', [LAPTOP], []).windows.map(win => win.tabs[0].url), ['https://mail.google.com/', 'https://github.com/']);
});

test('the same page is not used twice, and something unknown is looked for by its title', () => {
  const tabs = [tab(1, 'https://www.tradingview.com/chart/a', 'SPX'), tab(2, 'http://10.0.0.5/gest', 'Gestionale ordini')];
  const { windows, empty } = drawn('due grafici sopra, sotto il gestionale', [LAPTOP], tabs);
  assert.deepEqual(windows.map(win => win.tabs.map(({ url }) => url).join()), ['https://www.tradingview.com/chart/a', 'https://www.tradingview.com/chart/', 'http://10.0.0.5/gest']);
  assert.deepEqual(empty, []);
  assert.deepEqual(drawn('gmail a sinistra e il gestionale a destra', [LAPTOP], []).empty, ['gestionale']);
});

test('each part goes to its screen, and one that is not there is said', () => {
  const { windows, noScreen } = drawn('tradingview sul monitor sopra, gmail e whatsapp affiancati sul portatile', [LAPTOP, ABOVE], []);
  assert.deepEqual(windows.map(win => win.displayId), ['above', 'laptop', 'laptop']);
  assert.deepEqual([windows[0].top, windows[0].height], [-1080, 1040]);
  assert.equal(noScreen, false);
  const alone = drawn('tradingview sul monitor sopra e gmail sul portatile', [LAPTOP], []);
  assert.equal(alone.noScreen, true);
  assert.ok(alone.windows.every(win => win.displayId === 'laptop'));
});

test('what has no screen of its own goes where nobody else is', () => {
  const { windows } = drawn('whatsapp sul portatile, gmail a sinistra e slack a destra', [LAPTOP, BESIDE], []);
  assert.deepEqual(windows.map(win => `${win.tabs[0].title} ${win.displayId}`).sort(), ['Gmail beside', 'Slack beside', 'WhatsApp laptop']);
});

test('narrow places become compact windows, and the result is a layout like the others', () => {
  const { empty, noScreen, ...layout } = drawn('otto grafici in griglia', [LAPTOP], []);
  assert.ok(layout.windows.every(win => win.compact));
  const clean = WLM.sanitizeLayout(layout);
  assert.equal(clean.windows.length, 8);
  assert.equal(clean.windows[7].left + clean.windows[7].width, 1536);
});
