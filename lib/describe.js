// A layout written in words, in Italian or English: "posta grande a sinistra, WhatsApp e
// Slack a destra uno sopra l'altro". Rules, not AI: it answers at once, offline, on every
// computer, and says which words it has not understood. It only makes a drawing, that
// the user looks at before anything moves. Pure logic, no chrome.* calls.
//
//   WLM_DESCRIBE.read(sentence) -> { windows: [...], unknown: [words], always }
//   window: { x, y, w, h, from 0 to 1; screen, a word like 'left' or 'laptop', if one was
//             named; and what goes there: site (from lib/sites.js), kind ("mail"), url,
//             label (a word that is no known site), or nothing: any window }
//   always: "every morning", "when I turn the computer on": it should open by itself
// No windows: the sentence does not describe a layout.
const WLM_DESCRIBE = (() => {
  const SITES = typeof require === 'function' ? require('./sites.js') : WLM_SITES;
  const SHAPES = typeof require === 'function' ? require('./shapes.js') : WLM_SHAPES;
  const MOST_WINDOWS = 16;
  const THIRD = 1 / 3;

  // ---- From the sentence to its pieces ------------------------------------

  const NUMBERS = {
    un: 1, uno: 1, una: 1, one: 1, due: 2, two: 2, tre: 3, three: 3, quattro: 4, four: 4, cinque: 5, five: 5, sei: 6, six: 6,
    sette: 7, seven: 7, otto: 8, eight: 8, nove: 9, nine: 9, dieci: 10, ten: 10, dodici: 12, twelve: 12, sedici: 16, sixteen: 16,
  };
  const N = `(\\d{1,2}|${Object.keys(NUMBERS).join('|')})`;
  const number = text => NUMBERS[text] || Number(text);
  const leftOr = (word, other) => (/sin|left/.test(word) ? 'L' : other);

  // [what is written, what it means]. The first that matches wins, so longer forms come
  // first. The text has no capitals and no accents.
  const COMPUTER = '(?:il |lo |la |the |my )?(?:mio )?(?:computer|pc|mac|portatile|laptop|chrome|browser|monitor|schermo|screen)';
  const RULES = [
    // When: before the screens, or the computer that is turned on would be one of them
    [`(?:ogni|tutte le|la|di|al) mattin[aeo]|ogni giorno|tutti i giorni|(?:quando|appena|ogni volta che) (?:accendo|avvio|apro|collego|accendi) ${COMPUTER}|all'(?:avvio|accensione)(?: (?:del|di) ${COMPUTER})?`, () => ({ is: 'when' })],
    [`(?:every|each|in the) morning|every day|(?:when|whenever|as soon as|every time) i (?:start|turn on|switch on|open|boot|connect|plug in) ${COMPUTER}(?: on)?|when ${COMPUTER} starts|(?:at|on) (?:startup|start up|login)`, () => ({ is: 'when' })],
    // Which screen
    ['(?:(?:sul |nel )?monitor|(?:sullo |nello )schermo|sul display|(?:sullo |nello )?schermo(?= di)|(?:su )?quello(?= di| in| sopra| sotto)) (?:di |a |in )?(sinistra|destra|sopra|alto|sotto|basso)', ([, side]) => ({ is: 'screen', screen: { sinistra: 'left', destra: 'right', sopra: 'above', alto: 'above', sotto: 'below', basso: 'below' }[side] })],
    ['(?:on (?:the |my )?)?(?:monitor|screen|display) (?:on (?:the |my )?)?(above|below|left|right)', ([, side]) => ({ is: 'screen', screen: side })],
    ['(?:on (?:the |my )?)?(left|right|top|upper|bottom|lower)(?:-hand)? (?:monitor|screen|display|one)', ([, side]) => ({ is: 'screen', screen: { left: 'left', right: 'right', top: 'above', upper: 'above', bottom: 'below', lower: 'below' }[side] })],
    ['(?:sul |sullo |on (?:the |my )?)?(?:(?:terzo|third) (?:monitor|schermo|screen|display))', () => ({ is: 'screen', screen: 'third' })],
    ['(?:sul |sullo |on (?:the |my )?)?(?:(?:secondo|altro|second|other|external) (?:monitor|schermo|screen|display)|(?:monitor|schermo) (?:esterno|secondario))', () => ({ is: 'screen', screen: 'second' })],
    ['(?:sul |sullo schermo del |on (?:the |my )?)?(?:portatile|laptop|notebook)(?: screen)?', () => ({ is: 'screen', screen: 'laptop' })],
    ['(?:sul |sullo |on (?:the |my )?)?(?:monitor|schermo) (?:grande|principale)|(?:on (?:the |my )?)?(?:big|large|main) (?:monitor|screen|display)|sul monitor|on (?:the |my )?monitor', () => ({ is: 'screen', screen: 'big' })],
    // The shape of everything
    [`${N} ?(?:x|per|by) ?${N}`, ([, columns, rows]) => ({ is: 'grid', columns: number(columns), rows: number(rows) })],
    ['(?:a )?tutto (?:lo )?schermo|schermo intero|(?:in )?full ?-?screen|maximi[sz]ed|massimizzat[aoie]|whole screen', () => ({ is: 'size', full: true })],
    ['meta e meta|half and half|50 ?/ ?50', () => ({ is: 'columns' })],
    [`(?:dividi|dividere|split|divide)(?: \\w+){0,3}? (?:in|into) ${N}(?: parti| parts)?`, ([, n]) => ({ is: 'split', n: number(n) })],
    ["(?:uno|una|l'uno|l'una) (?:sopra|sotto) (?:l[' ])?altr[oa]|impilat[ei]|stacked|on top of each other|one above the other", () => ({ is: 'rows' })],
    ["(?:da |from )?(?:sinistra a destra|left to right)|affiancat[eiao]|fianco a fianco|side by side|next to each other|(?:uno|una) accanto all[' ]altr[oa]", () => ({ is: 'columns' })],
    ['insieme|contemporaneamente|at the same time|together|all at once|(?:tutt[aeio] )?(?:in vista|visibil[ei])|(?:all )?(?:in view|visible)|(?:nei|in the) (?:4|quattro|four) (?:angoli|corners)', () => ({ is: 'tiles' })],
    ['(?:split ?-?screen|schermo diviso|split(?: the)? screen|(?:dividi|dividere|split|divide)(?: \\w+){0,2} (?=between|tra|fra))(?: ?(?:between|with|tra|fra|con))?', () => ({ is: 'columns' })],
    // "gmail a destra di slack": one on this side, the other on the other
    ["(?:a |alla |sulla )?(sinistra|destra) (?:di|del|dello|della|dell'|rispetto a)(?! ?(?:tutt|lo |schermo|monitor))|(?:to |on )?(?:the )?(left|right)(?:-hand side)? of(?! (?:the |my )?(?:screen|monitor|display|every))", ([, a, b]) => ({ is: 'relation', side: leftOr(a || b, 'R') })],
    ['accanto a(?:l|lla|gli|lle)?|di fianco a(?:l|lla)?|next to|beside', () => ({ is: 'beside' })],
    [`${N} (?:colonne|columns)`, ([, n]) => ({ is: 'columns', n: number(n) })], ['(?:in )?colonn[ae]|(?:in )?columns?', () => ({ is: 'columns' })],
    [`(?:in |su |on )?${N} (?:righe|file|rows)`, ([, n]) => ({ is: 'rows', n: number(n) })], ['(?:in )?rig(?:he|a)|(?:in )?rows?', () => ({ is: 'rows' })],
    ['(?:in |a )?(?:una |a )?griglia|(?:in )?(?:a )?grid', () => ({ is: 'grid' })],
    // Where: side L, C, R and height T, B
    ["(?:nell'|in (?:the )?)?(?:angolo )?(?:in )?(alto|basso) a (sinistra|destra)", ([all, height, side]) => ({ is: 'place', height: height === 'alto' ? 'T' : 'B', side: leftOr(side, 'R'), corner: /angolo/.test(all) })],
    ['(?:in |on |at )?(?:the )?(top|upper|bottom|lower)[ -](left|right)(?: corner)?', ([all, height, side]) => ({ is: 'place', height: /top|upper/.test(height) ? 'T' : 'B', side: leftOr(side, 'R'), corner: /corner/.test(all) })],
    ['ai (?:due )?lati|(?:on|at) (?:the|both|either) sides?', () => ({ is: 'sides' })],
    ['(?:sul |nel |dal |on the )?lato (sinistro|destro)|(?:nella |sulla )?(?:parte|meta|fascia) (sinistra|destra)|(?:on |in )?(?:the )?(left|right) (?:half|part|edge)', ([, a, b, c]) => ({ is: 'place', side: leftOr(a || b || c, 'R') })],
    ['di lato|a lato|di fianco|(?:off )?to (?:the|one) side|aside', () => ({ is: 'place', side: 'R' })],
    ['(?:a |sulla |nella |on |to )?(?:the |my )?(sinistra|left|destra|right)(?: side| hand side)?', ([, side]) => ({ is: 'place', side: leftOr(side, 'R') })],
    ['al centro|(?:nel|in) mezzo|centrale|(?:in )?(?:the )?(?:middle|centre|center)', () => ({ is: 'place', side: 'C' })],
    ['in alto|sopra|(?:on |at )?(?:the )?top|above|up', () => ({ is: 'place', height: 'T' })],
    ['in basso|sotto|(?:on |at )?(?:the )?bottom|below|under(?:neath)?|down', () => ({ is: 'place', height: 'B' })],
    // How large
    ['(?:al |a |il )?(\\d{1,2}) ?(?:%|per ?cento|percent)', ([, part]) => ({ is: 'size', width: Number(part) / 100 })],
    ['(?:in |nei |i )?due terzi|two[ -]thirds?|2/3', () => ({ is: 'size', width: 2 * THIRD })], ['tre quarti|three quarters|3/4', () => ({ is: 'size', width: 0.75 })],
    ['(?:un |il )?terzo|(?:one |a )?third|1/3', () => ({ is: 'size', width: THIRD })], ['(?:un )?quarto|(?:a |one )?quarter|1/4', () => ({ is: 'size', width: 0.25 })],
    ['meta|half|1/2', () => ({ is: 'size', width: 0.5 })],
    ['(?:su |in |nel |a |al |per )?(?:tutto )?(?:il )?resto(?: dello schermo)?|(?:lo )?spazio (?:rimanente|che resta)|everything else|everywhere else|(?:on |in )?the rest(?: of the screen)?|(?:the )?remaining (?:space|area)', () => ({ is: 'rest' })],
    ['grand[ei]|largh?[aeio]|big|large|wide|main|principale|bigger', () => ({ is: 'big' })],
    ['(?:in )?piccol[aeio]|strett[aeio]|small|narrow|tiny|compact|compatt[aeio]', () => ({ is: 'small' })],
    ['[,;.:+\\n]|(?:e|ed|and|con|with|poi|then|mentre|while|plus)(?= )', () => ({ is: 'comma' })],
    // How many, and what. Names of sites before the words for what they do.
    [`${N}(?= (?:altr[ei] )?(?:finestr[ae]|windows?))`, ([, n]) => ({ is: 'number', n: number(n) })],
    ['finestr[ae]|windows?|ones?', () => ({ is: 'window' })],
    ['[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|it|org|net|io|app|dev|ai|eu|co|uk|de|fr|es)(?:/[^\\s,;]*)?', ([address]) => ({ is: 'thing', thing: { url: `https://${address}`, label: address } })],
    ...[...SITES.sites].sort((a, b) => b.names.length - a.names.length).map(site => [site.names, () => ({ is: 'thing', thing: { site } })]),
    ...SITES.kinds.map(kind => [SITES.wordsFor(kind), () => ({ is: 'thing', thing: { kind } })]),
    [`${N}(?= )`, ([, n]) => ({ is: 'number', n: number(n) })],
  ].map(([pattern, meaning]) => [new RegExp(`(?:${pattern})(?![a-z0-9])`, 'y'), meaning]);

  // Words that add nothing. Any other word that is not in the rules is not understood.
  const SILENT = new Set((
    "il lo la i gli le l un uno una di del dello della dei degli delle d a al allo alla ai in nel nella su sul sulla sullo per da che mi mio mia miei mie voglio vorrei metti mettere mettimi apri aprire "
    + 'vedere vedo trovare trovo aperto aperti aperte pronto pronti pronte tieni dammi fammi solo tutto tutta tutti tutte occupa occupano prende prendono riempie riempiono riempire schermo monitor finestra tab nella prima seconda terza anche fra tra app sito pagina web trading uguale uguali piu meno sulla parte '
    + 'the a an of to on at for my me i want need put open ready show see give have keep please like would is are its it them some screen just only takes take taking fills fill filling uses use using half as strip space '
    + 'first second between also page site equal equally same more less').split(' '));

  const plain = text => String(text).slice(0, 500).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

  function piecesOf(text) {
    const pieces = [];
    let at = 0;
    while (at < text.length) {
      if (/[\s'"()!?-]/.test(text[at])) { at++; continue; }
      let match = null;
      for (const [pattern, meaning] of RULES) {
        pattern.lastIndex = at;
        match = pattern.exec(text);
        if (match) { pieces.push(meaning(match)); break; }
      }
      if (!match) {
        match = /^[^\s,;.:+'"()!?]+/.exec(text.slice(at)) || [text[at]];
        if (!SILENT.has(match[0])) pieces.push({ is: 'word', word: match[0] });
      }
      at += match[0].length;
    }
    return pieces;
  }

  // Written in a hurry: "a destr", "whatsap", "sinitra". Only a word that would not be
  // understood is looked at, and only one slip away from a word that would.
  const KNOWN = [...new Set([
    ...'destra sinistra sopra sotto centro mezzo alto basso grande grandi piccolo piccola piccoli stretto stretta schermo intero monitor portatile colonne righe griglia finestre meta terzo resto angolo affiancati affiancate'.split(' '),
    ...'left right above below center middle bottom large small narrow screen laptop columns rows grid windows corner quarter third half rest'.split(' '),
    ...[...SITES.sites.map(({ names }) => names), ...SITES.kinds.map(SITES.wordsFor)].flatMap(names => names.replace(/\(\?:([^)|]*)\)\??/g, '$1').replace(/ \?/g, '').replace(/[a-z]\?/g, '').split('|'))
      .filter(name => /^[a-z]{4,}$/.test(name)),
  ])];
  function oneSlipAway(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let start = 0;
    while (start < a.length && a[start] === b[start]) start++;
    const [restA, restB] = [a.slice(start), b.slice(start)];
    return restA.slice(1) === restB || restA === restB.slice(1) || restA.slice(1) === restB.slice(1)
      || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
  }
  function understand(sentence) {
    const text = plain(sentence);
    const pieces = piecesOf(text);
    const meant = new Map(pieces.filter(({ is, word }) => is === 'word' && word.length > 3).map(({ word }) => [word, KNOWN.filter(known => oneSlipAway(word, known))]).filter(([, known]) => known.length === 1));
    return meant.size ? piecesOf(text.split(' ').map(word => word.replace(/[a-z]+/, part => (meant.has(part) ? meant.get(part)[0] : part))).join(' ')) : pieces;
  }

  // ---- From the pieces to the things to place -----------------------------

  // What stands between two commas (or "and", "with"...): the things named, and what was
  // said about them. first: the place was said before the thing, "a sinistra la posta".
  function clausesOf(pieces) {
    const clauses = [];
    let clause = null;
    let facing = null; // the side left for what follows "a destra di"
    const close = () => { if (clause) clauses.push(clause); clause = null; };
    for (const piece of pieces) {
      if (piece.is === 'comma' || piece.is === 'beside') { close(); continue; }
      if (piece.is === 'relation' && clause && clause.things.length) {
        clause.side = piece.side;
        facing = piece.side === 'L' ? 'R' : 'L';
        close();
        continue;
      }
      clause = clause || { things: [], words: [], ...(facing ? { side: facing } : {}) };
      facing = null;
      const empty = !clause.things.length && !clause.words.length;
      switch (piece.is) {
        case 'thing': {
          // "la chat di Slack", "Slack chat": one thing, called by its kind and by its name.
          const last = clause.things.at(-1);
          const kindOf = ({ kind, site }) => kind || (site && site.kind);
          const again = last && kindOf(last.thing) && kindOf(last.thing) === kindOf(piece.thing) && Boolean(last.thing.kind) !== Boolean(piece.thing.kind);
          if (again) { if (piece.thing.site) last.thing = piece.thing; break; }
          clause.things.push({ thing: piece.thing, n: clause.number || 1 });
          clause.number = undefined;
          break;
        }
        case 'word':
          clause.words.push(piece.word);
          if (clause.things.length) clause.goesOn = true;
          break;
        case 'place':
          if (empty) clause.first = true;
          Object.assign(clause, piece.side && { side: piece.side }, piece.height && { height: piece.height }, piece.corner && { small: true });
          if (piece.height && clause.things.length && !clause.between) clause.between = clause.things.length; // "github sopra jira"
          break;
        case 'size': Object.assign(clause, piece.full ? { full: true } : { width: piece.width }); break;
        case 'relation': clause.side = piece.side; break;
        case 'screen': if (empty) clause.first = true; clause.screen = piece.screen; break;
        case 'number': clause.number = piece.n; break;
        default: clause[piece.is] = piece.n || true; // big, small, rest, sides, window, columns, rows, tiles, grid
      }
    }
    close();
    // "a destra una colonna con WhatsApp e Slack": the place is for what follows.
    for (let i = clauses.length - 2; i >= 0; i--) {
      const { things, words, window, number: n, columns, rows, ...said } = clauses[i];
      if (things.length || words.length || window || n > 1 || !(columns || rows) || !said.side || clauses[i + 1].side) continue;
      Object.assign(clauses[i + 1], { ...said, first: true });
      clauses.splice(i, 1);
    }
    // "WhatsApp, piccolo in basso": the second one is about the first.
    for (let i = clauses.length - 1; i > 0; i--) {
      const { things, words, window, number: n, columns, rows, tiles, ...said } = clauses[i];
      if (things.length || words.length || window || n || columns || rows || tiles) continue;
      clauses[i - 1] = { ...said, ...clauses[i - 1] };
      clauses.splice(i, 1);
    }
    return clauses;
  }

  // "tre finestre: gmail, slack e notion": the number is not three more windows. Those that
  // have no name are any window.
  function withoutIntroduction(clauses) {
    const [first, ...rest] = clauses;
    const named = rest.reduce((sum, { things }) => sum + things.reduce((n, thing) => n + thing.n, 0), 0);
    if (!first || !first.window || !first.number || first.things.length || first.words.length || saysWhere(first) || !named || first.number < named) return clauses;
    const [only] = rest;
    // "quattro finestre con i grafici di TradingView"
    if (named === 1 && rest.length === 1 && !saysWhere(only) && only.things.length) return [{ ...only, things: [{ ...only.things[0], n: first.number }] }];
    const free = first.number - named;
    const { number: n, window, things, words, ...said } = first; // "tre finestre affiancate: ..."
    if (Object.keys(said).length) Object.assign(rest[0], said);
    return free && !rest.some(saysWhere) ? [...rest, { things: [], words: [], window: true, number: free }] : rest;
  }

  const saysWhere = ({ side, height, sides, rest, width, full, screen, small, big }) => side || height || sides || rest || width || full || screen || small || big;

  // One entry for each window, with all that is known about where it goes. shaped: the
  // sentence speaks of columns or rows.
  function windowsOf(clauses, shaped) {
    for (const clause of clauses) {
      clause.names = clause.things.flatMap(({ thing, n }) => Array.from({ length: n }, () => ({ ...thing })));
      if (clause.names.length) continue;
      // "un grafico grande e sei piccoli": six more of the same.
      const [same] = (clauses[clauses.indexOf(clause) - 1] || { names: [] }).names;
      if (same && clause.number && !clause.window && !clause.words.length) { clause.names = Array.from({ length: clause.number }, () => ({ ...same })); continue; }
      if (clause.words.length && (clause.side || clause.height || clause.width || clause.rest || shaped)) clause.names.push({ label: clause.words.join(' ') });
      else if ((clause.window || (clause.number && !clause.columns && !clause.rows)) && (clause.number || clause.side || clause.height)) for (let i = 0; i < (clause.number || 1); i++) clause.names.push({});
    }
    const named = clauses.filter(clause => clause.names.length);

    const wanted = [];
    named.forEach((clause, i) => {
      // A list shares its place: said before it, "a destra WhatsApp e Slack", or after it.
      if (!saysWhere(clause)) {
        const before = named[i - 1];
        const after = named.slice(i + 1).find(other => saysWhere(other) || other.columns || other.rows || other.first);
        const source = before && (before.first || before.shared) ? before : after && !after.first && !after.rest ? after : null;
        if (source) {
          Object.assign(clause, { side: source.side, sides: source.sides, screen: source.screen, shared: source.first || source.shared, listed: true });
          // "whatsapp e slack a destra uno sopra l'altro": the height was for the list.
          if (!source.side) clause.height = source.height;
        }
      }
      // "calendario a destra e sotto WhatsApp": below the calendar, not below everything.
      const previous = named[i - 1];
      if (clause.height && !clause.side && previous && previous.side && !previous.rows) {
        clause.side = previous.side;
        if (!previous.height) { previous.height = 'T'; for (const win of wanted.filter(({ from }) => from === previous)) win.height = 'T'; }
      }
      if (!clause.screen && previous && previous.screen && clause.listed) clause.screen = previous.screen;
      // "github sopra jira", in one breath.
      const pair = clause.things.length === 2 && clause.between === 1 && clause.height && clause.names.length === 2 && !clause.listed;
      const heights = pair ? [clause.height, clause.height === 'T' ? 'B' : 'T'] : [];
      for (const [j, what] of clause.names.entries()) wanted.push({ what, from: clause, side: clause.side, height: heights[j] || clause.height, width: clause.width, full: clause.full, big: clause.big, small: clause.small, rest: clause.rest, screen: clause.screen, sides: clause.sides });
    });
    return wanted;
  }

  // ---- From the things to their places ------------------------------------

  const columnsFor = n => (n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : n <= 8 ? 4 : Math.ceil(Math.sqrt(n)));
  const inside = (places, x, y, w, h) => places.map(place => ({ ...place, x: x + place.x * w, y: y + place.y * h, w: place.w * w, h: place.h * h }));
  function gridOf(things, columns = columnsFor(things.length)) {
    const rows = Math.ceil(things.length / columns);
    return things.map((what, i) => ({ ...what, x: (i % columns) / columns, y: Math.floor(i / columns) / rows, w: 1 / columns, h: 1 / rows }));
  }

  // The windows of one screen.
  function placesOf(wanted, asRows) {
    const at = ({ what }, x, y, w, h) => ({ ...what, x, y, w, h });
    if (wanted.length === 1) {
      const [one] = wanted;
      if (one.full || (!one.side && !one.height && !one.width)) return [at(one, 0, 0, 1, 1)];
      const w = one.width || (one.big ? 2 * THIRD : one.small ? THIRD : one.side ? 0.5 : 1);
      const h = one.height ? 0.5 : 1;
      return [at(one, { L: 0, C: (1 - w) / 2, R: 1 - w }[one.side || 'L'], one.height === 'B' ? 0.5 : 0, w, h)];
    }
    // "una al centro e due ai lati"
    const flanks = wanted.filter(one => one.sides);
    if (flanks.length === 2 && wanted.length === 3) {
      [flanks[0].side, flanks[1].side] = ['L', 'R'];
      wanted.find(one => !one.sides).side = 'C';
    }
    // "Claude grande, WhatsApp e Slack": the large one first, the others beside it.
    if (wanted.length > 2 && wanted.every(one => !one.side && !one.height && !one.width) && wanted.filter(one => one.big).length === 1) {
      for (const one of wanted) one.side = one.big ? 'L' : 'R';
    }
    if (wanted.length === 2) {
      // Something small in a corner, and the rest of the screen for the other.
      const corner = wanted.find(one => one.side && one.height && (one.small || wanted.some(other => other.rest)));
      const other = wanted.find(one => one !== corner);
      if (corner && !other.side && !other.height) {
        const right = corner.side === 'R';
        return [at(other, right ? 0 : 0.25, 0, 0.75, 1), at(corner, right ? 0.75 : 0, corner.height === 'B' ? 0.5 : 0, 0.25, 0.5)];
      }
      // One has a side: the other takes the other side.
      const loose = wanted.find(one => !one.side && !one.height);
      const fixed = wanted.find(one => one !== loose);
      if (loose && fixed.side) loose.side = fixed.side === 'L' ? 'R' : 'L';
    }
    // "la posta in alto, sotto a sinistra Slack": what has no side takes the whole width.
    const bands = wanted.filter(one => one.height && !one.side);
    if (!asRows && bands.length && bands.length < wanted.length) {
      const [top, bottom] = ['T', 'B'].map(height => bands.filter(one => one.height === height));
      const h = 1 / (Boolean(top.length) + Boolean(bottom.length) + 1);
      const middle = wanted.filter(one => !bands.includes(one)).map(one => ({ ...one, height: top.length && bottom.length ? one.height : undefined }));
      return [
        ...top.map((one, i) => at(one, i / top.length, 0, 1 / top.length, h)),
        ...inside(placesOf(middle), 0, top.length ? h : 0, 1, 1 - h * (Boolean(top.length) + Boolean(bottom.length))),
        ...bottom.map((one, i) => at(one, i / bottom.length, 1 - h, 1 / bottom.length, h)),
      ];
    }
    // Only above and below: rows, each divided among its windows.
    if (asRows || (wanted.some(one => one.height) && wanted.every(one => !one.side))) {
      const rows = asRows && wanted.every(one => !one.height) ? wanted.map(one => [one]) : ['T', undefined, 'B'].map(height => wanted.filter(one => one.height === height)).filter(row => row.length);
      return rows.flatMap((row, r) => row.map((one, i) => at(one, i / row.length, r / rows.length, 1 / row.length, 1 / rows.length)));
    }
    const columns = wanted.some(one => one.side)
      ? ['L', undefined, 'C', 'R'].map(side => wanted.filter(one => one.side === side)).filter(column => column.length)
      : wanted.map(one => [one]);
    let x = 0;
    return columns.flatMap((column, c) => {
      const w = widthsOf(columns)[c];
      const stack = [...column].sort((a, b) => 'T-B'.indexOf(a.height || '-') - 'T-B'.indexOf(b.height || '-'));
      const places = stack.length > 3 && !column.some(one => one.height)
        ? inside(gridOf(column.map(({ what }) => what), w < 0.4 ? 2 : undefined), x, 0, w, 1)
        : stack.map((one, i) => at(one, x, i / stack.length, w, 1 / stack.length));
      x += w;
      return places;
    });
  }

  // What was said, then big and small, then equal parts of what is left.
  function widthsOf(columns) {
    const said = columns.map((column) => {
      const { width } = column.find(one => one.width) || {};
      if (width) return width;
      const [big, small] = [column.some(one => one.big), column.some(one => one.small)];
      if (big && !small) return { 2: 2 * THIRD, 3: 0.5 }[columns.length] || null;
      if (small && !big) return { 2: THIRD, 3: 0.25 }[columns.length] || null;
      return null;
    });
    const left = 1 - said.reduce((sum, width) => sum + (width || 0), 0);
    const share = left / Math.max(1, said.filter(width => width === null).length);
    const widths = share < 0.1 && said.includes(null) ? said.map(() => 1) : said.map(width => width || share);
    const sum = widths.reduce((a, b) => a + b, 0);
    return widths.map(width => width / sum);
  }

  // ---- The whole of it ----------------------------------------------------

  // One shape for everything: "otto grafici in griglia", "dividi lo schermo in quattro".
  function shapeOf(pieces, clauses) {
    const find = (is, more = () => true) => pieces.find(piece => piece.is === is && more(piece));
    const things = pieces.filter(piece => piece.is === 'thing').map(({ thing }) => thing);
    const numbers = pieces.filter(piece => piece.is === 'number').map(({ n }) => n);
    const same = new Set(things.map(thing => JSON.stringify(thing))).size;
    // "otto grafici di TradingView": the site says more than the kind.
    const what = things.find(thing => thing.site || thing.url) || things[0] || {};
    const many = (n, columns) => gridOf(Array.from({ length: n }, () => ({ ...what })), columns);

    const split = find('split'); // "dividi in tre: gmail, slack e notion"
    if (split && !(things.length && clauses.some(saysWhere))) return gridOf(Array.from({ length: Math.max(Math.min(split.n, MOST_WINDOWS), things.length) }, (_, i) => ({ ...things[i] })));
    const grid = find('grid');
    if (grid && same <= 2 && (grid.columns || numbers.length)) return many(grid.columns ? grid.columns * grid.rows : Math.max(...numbers), grid.columns);
    const rows = find('rows', ({ n }) => n > 1);
    if (rows && same <= 1 && numbers.length === 1 && numbers[0] > rows.n) return many(numbers[0], Math.ceil(numbers[0] / rows.n));
    const [all, above, below] = numbers; // "quattro finestre, due sopra e due sotto"
    if (same === 1 && numbers.length === 3 && all === above + below && clauses.some(clause => clause.height)) return many(all, Math.max(above, below));
    return null;
  }

  function read(sentence) {
    const all = understand(sentence);
    const always = all.some(piece => piece.is === 'when');
    return { ...arranged(all.map(piece => (piece.is === 'when' ? { is: 'comma' } : piece)), always), always };
  }

  function arranged(pieces, always) {
    const unknown = pieces.filter(piece => piece.is === 'word').map(({ word }) => word);
    const nothing = { windows: [], unknown };
    const has = (...what) => pieces.some(piece => what.includes(piece.is));
    const clauses = withoutIntroduction(clausesOf(pieces));

    const shape = shapeOf(pieces, clauses);
    if (shape) return shape.length > 1 && shape.length <= MOST_WINDOWS ? { windows: shape, unknown: [...unknown, ...notDrawn(pieces, shape)] } : nothing;

    const wanted = windowsOf(clauses, has('columns', 'rows'));
    // One site and nothing about where it goes is not a layout: "apri netflix". Unless it is
    // for every morning. Two are, and so are some windows. Among them there can be one that is
    // not known, "gmail, slack e il gestionale", or half known, "gmail and my budget sheet";
    // but "close gmail and slack" and "gmail and slack are slow" ask for something else.
    const known = new Set(wanted.filter(({ what }) => what.site || what.kind || what.url).map(({ what }) => what.url || what.kind || what.site.name)).size;
    const isList = known > 1 && clauses.every(({ words, things, goesOn }, i) => !words.length || !things.length || (i > 0 && !goesOn));
    const makesSense = has('columns', 'rows', 'tiles', 'beside') || clauses.some(clause => clause.window && !clause.words.length) || wanted.some(saysWhere) || !unknown.length || isList;
    const alone = wanted.length === 1 && !always && !(wanted[0].side || wanted[0].height || wanted[0].full || wanted[0].width || wanted[0].screen);
    if (!wanted.length || wanted.length > MOST_WINDOWS || !makesSense || alone) return nothing;
    if (wanted.every(({ what }) => what.label && !what.url)) return nothing; // not one word of it is known
    const free = wanted.every(one => !one.side && !one.height && !one.width && !one.screen && !one.big);
    if (free && wanted.length > 3 && !has('columns', 'rows')) return { windows: gridOf(wanted.map(({ what }) => what)), unknown };

    const windows = [...new Set(wanted.map(({ screen }) => screen))].flatMap((screen) => {
      const here = wanted.filter(one => one.screen === screen);
      return placesOf(here, has('rows') && !here.some(({ side }) => side)).map(win => ({ ...win, ...(screen ? { screen } : {}) }));
    });
    return { windows, unknown: [...unknown, ...notDrawn(pieces, windows)] };
  }

  // What was named and is not in the drawing is said, whatever the reason.
  function notDrawn(pieces, windows) {
    const nameOf = ({ site, url, kind }) => (site ? site.name : url || kind);
    const drawn = new Set(windows.map(nameOf));
    const kinds = new Set(windows.map(({ site, kind }) => kind || (site && site.kind))); // "la chat di Slack" is one thing
    return pieces.filter(({ is, thing }) => is === 'thing' && !drawn.has(nameOf(thing)) && !(thing.kind && kinds.has(thing.kind))).map(({ thing }) => nameOf(thing));
  }

  // ---- On these screens, with these pages ---------------------------------

  // What read() has found, as a layout. A page that is open is used before the address
  // of its site: "la posta" is whatever mail the user has open.
  // tabs: [{ id, url, title }], the ones used last first.
  // Returns { windows, displays, empty: [labels of the places without a page],
  // noScreen: true when a screen was named that is not connected }.
  function toLayout(described, displays, tabs = []) {
    const named = new Map([...new Set(described.map(win => win.screen).filter(Boolean))].map(word => [word, SHAPES.displayFor(word, displays)]));
    const taken = [...named.values()];
    // Whatever has no screen of its own goes on one that nobody else has, if there is one.
    const main = SHAPES.displayFor(null, displays);
    const spare = taken.includes(main) ? displays.filter(display => !taken.includes(display)).sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height)[0] || main : main;

    const used = new Set();
    const open = (test) => {
      const tab = tabs.find(candidate => !used.has(candidate.id) && /^https?:/.test(candidate.url || '') && test(candidate));
      if (!tab) return null;
      used.add(tab.id);
      return { url: tab.url, title: tab.title || '' };
    };
    const pageFor = ({ url, site, kind, label }) => {
      if (url) return { url, title: label };
      if (site) return open(tab => SITES.nameOf(tab.url) === site.name) || { url: site.url, title: site.name };
      if (kind) return open(tab => SITES.kindOf(tab.url) === kind) || { url: SITES.siteFor(kind).url, title: SITES.siteFor(kind).name };
      const words = label ? label.split(' ') : [];
      return words.length ? open(tab => words.every(word => plain(`${tab.title} ${tab.url}`).includes(word))) : null;
    };

    const empty = [];
    const windows = described.map((win, i) => {
      const display = (win.screen ? named.get(win.screen) : spare) || spare;
      const [placed] = SHAPES.place({ windows: [{ ...win, screen: 0, pages: [] }] }, [display]).windows;
      const page = pageFor(win);
      if (!page && win.label) empty.push(win.label);
      const { compact, tabs: none, ...place } = placed;
      return { ...place, focused: i === 0, ...(compact && page ? { compact } : {}), tabs: page ? [{ ...page, active: true, pinned: false }] : [] };
    });
    return { windows, displays: displays.map(({ id, isPrimary, bounds, workArea }) => ({ id, isPrimary, bounds, workArea })), empty, noScreen: [...named.values()].includes(null) };
  }

  return { read, toLayout };
})();

if (typeof module !== 'undefined') module.exports = WLM_DESCRIBE;
