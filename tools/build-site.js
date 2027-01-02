// Builds the static website into site/: landing page, privacy policy and, once
// something is for sale, the terms, in English and Italian. Plain HTML and CSS:
// no scripts, no requests to other sites, no tracking.    npm run site
// Name, price, seller, contact and addresses come from lib/config.js. Without a
// store address the button says "Coming soon"; without a checkout no price shows.
const fs = require('fs');
const path = require('path');
const CONFIG = require('../lib/config.js');
const PRO = require('../lib/pro.js');

const root = path.resolve(__dirname, '..');
const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Text for one configuration. Kept as a function so the tests can build the site
// both for early access and for sale.
function copy(config) {
  const { brand, priceLabel: price, trialDays, refundDays, contactEmail, sellerName } = config;
  const sale = PRO.forSale(config);
  const updated = { en: 'Last updated: 2 January 2027', it: 'Ultimo aggiornamento: 2 gennaio 2027' };
  return {
    en: {
      lang: 'en', other: { code: 'it', label: 'Italiano' },
      title: `${brand}: browser windows that go back to their desk, even after Chrome was closed`,
      description: `${brand} remembers where every Chrome window was on each set of screens and puts them back when those screens return, even if Chrome was closed in between. Split screen with one click and window layouts too. Your windows, tabs and layouts stay on your computer.`,
      nav: [['#how', 'How it works'], ['#price', 'Price'], ['#faq', 'Questions']],
      heroTitle: 'Turn the computer on. Your windows go back where they were.',
      heroSub: `${brand} remembers where every browser window was at your desk, at home and on the laptop alone. When those screens return, so do the windows, even if Chrome was closed in between.`,
      demoAlt: 'A monitor is unplugged and its windows pile up on the laptop. It is plugged in again and every window returns to its place.',
      cta: 'Add to Chrome', ctaSoon: 'Coming soon to the Chrome Web Store', ctaSecondary: sale ? 'See the price' : 'How it works',
      note: 'Chrome 123 or later, Edge, Brave, Opera and Vivaldi. No account.',
      problemTitle: 'You know the drill',
      problem: 'You shut the laptop down at home. In the morning you turn it on at your desk, and Chrome opens everything on the small screen. You drag the windows to the monitor one by one. Again.',
      howTitle: 'It learns from you',
      howLead: 'No method to follow, no workspaces to build, nothing to press at the end of the day. You go on working the way you do.',
      how: [
        ['Install it and forget it', 'It shows what it keeps and starts when you agree. Then arrange your windows as you like: the places are remembered as you work.'],
        ['Shut down, move, turn on', 'Each set of screens has its own arrangement: desk, home, laptop only.'],
        ['Everything goes back', 'In a few seconds: same screen, same position, same size, maximized windows included. Not what you wanted? Undo.'],
      ],
      featuresTitle: 'And while you work',
      features: [
        ['No window lost', 'You close them one at a time, and Chrome reopens only the last. Sash says how many are missing and opens them again with one click, with their tabs, or by itself every time.'],
        ['Split screen with one click', 'Halves, thirds, quarters: for the windows you have open. If there is only one, its tabs come out.'],
        ['Layouts you can name', 'Save the windows and tabs of a task and choose which ones. Open them again with a click, a shortcut, a link, at a set time, or by themselves when you connect those screens.'],
        ['Nothing is reloaded', 'What is already open moves to its place, with whatever you were typing. Only what is missing opens.'],
        ['Say it in words', '“Mail large on the left, calendar and WhatsApp on the right”: you see the drawing before anything moves. Or start from one of the 45 ready-made layouts.'],
        ['Discreet', 'A full-screen presentation is left alone. A window you minimized waits until you open it. And there is an Undo.'],
      ],
      galleryTitle: 'A look inside',
      gallery: { popup: 'The toolbar popup after a monitor was connected: five windows are back in place, with an Undo button.', screens: 'The Screens tab, with a drawing of the desk and its five windows.', layouts: 'The list of saved layouts, right after one was applied.' },
      priceTitle: sale ? 'Pay once' : 'Free during early access',
      plans: sale ? [
        { name: 'Free', price: '$0', text: 'For as long as you like.', points: ['Windows go back with one click', 'Unlimited layouts and sets of screens', 'Shortcuts, Split View, ready-made layouts', 'Undo, backup and restore'] },
        { name: 'Pro', price, text: 'Once. No subscription.', points: ['Windows go back by themselves', 'Layouts open by themselves on the screens you choose', `${trialDays} days free, counted from the first time it helps you`, `Your money back within ${refundDays} days`], main: true },
      ] : [
        { name: 'Early access', price: '$0', text: 'Everything is unlocked, and it stays free for whoever installs it now.', points: ['Windows go back by themselves', 'Unlimited layouts and sets of screens', 'Shortcuts, Split View, ready-made layouts', 'Undo, backup and restore'], main: true },
      ],
      buy: `Get Pro, ${price}`, priceNote: sale ? 'You buy from us through Gumroad, not from Google. Install the extension first: the trial needs no card.' : 'The automatic part may get a price later, for new users only.',
      faqTitle: 'Questions',
      faq: [
        ['Does Windows not do this already?', `Partly. While Chrome stays open, Windows 11 puts the windows back by itself when a monitor returns, and then ${brand} has nothing to do. Once Chrome has been closed, Windows no longer knows which window is which. On the Windows 11 computer where we measured it, Windows put back none of three windows and ${brand} all three. On other systems we have not measured it yet.`],
        ['Does it reopen my windows?', `Chrome does, if in its settings, under On startup, you choose "Continue where you left off". When it does not, because that is not chosen or because you closed the windows one at a time with the X, ${brand} says how many are missing and opens them, with their tabs and where they were: with one click, or by itself every time. For this Chrome asks you for one more permission. Installed web apps go to their place when you open them.`],
        ['Can it have everything open when I start the computer?', `Everything that lives in the browser: mail, WhatsApp, Slack, charts, documents. Save the windows as a layout and press "Open automatically here". In Chrome for Windows, the settings page called On startup also has a switch to start Chrome with the computer.`],
        ['Can another program open my layouts?', `Yes. In the menu of a layout, "Open it from elsewhere" gives its address and, on Windows, a command: for a shortcut on the desktop, a scheduled task, a script, or an AI assistant that can run commands. In the address bar, write sash and the name. No website can use them.`],
        ['Does it work on Mac and Linux?', `On a Mac it has not been measured yet. On Linux it needs an X11 session: with Wayland, Chrome does not tell extensions where its windows are, so ${brand} can open your pages again but not put windows in place.`],
        ['Does it work in Edge, Brave, Opera and Vivaldi?', `Yes. They are made from the same engine as Chrome and take extensions from the same store; Edge asks you to allow it the first time. We tried all four on Windows: windows go back, layouts open, closed windows return. Not in Safari or Firefox: there the browser does not tell extensions when a window moves or which screens are connected, and ${brand} is built on that.`],
        ['I use two browsers, or two profiles. Does it work?', `Yes. Install ${brand} in each one: it looks after the windows of its own browser or profile and leaves the others alone. We also tried them together, on the same screen.`],
        ['Does it move the windows of other programs?', 'No. A browser extension can only see browser windows. If you want every program to follow, you need a desktop app; if your work happens in the browser, this is enough.'],
        ['What does it send over the internet?', sale ? 'Nothing while you use it. If you buy Pro, the license key is sent to Gumroad once, when you activate it. There is no account, no analytics and no tracking.' : 'Nothing. There is no account, no analytics and no tracking.'],
        ['What does it store about my screens?', 'The position of each window and short fingerprints of the open pages, to recognise a window after a restart. No addresses and no titles. Layouts that you save do contain addresses and titles: that is their purpose.'],
        ['Why does Chrome say it can read my browsing history?', 'That is how Chrome describes the "tabs" permission. It means the address and title of the tabs you have open: they are needed to save and reopen them, and to show first the ready-made layouts that suit you. The history of the pages you visited and the content of pages are never read.'],
        ['And tab groups?', 'Moving windows leaves them as they are. In a saved layout only their tabs are kept, not the groups.'],
        ['And private windows?', 'They are never saved in a layout. If you allow the extension in Incognito, their position is remembered, nothing else.'],
        ['What happens on screens it has never seen?', 'It leaves your windows where they are and starts remembering. Only a window that ended up out of sight is brought back.'],
        ...(sale ? [['What happens when the trial ends?', 'Nothing disappears. Windows go back with one click on the icon instead of by themselves.'], ['On how many computers can I use one key?', 'On all of your own. It is one payment per person.'], ['I had it before it had a price. What changes?', 'Nothing. Everything stays unlocked for you, for free.']]
          : [['Will I have to pay later?', `No. If the automatic part gets a price one day, whoever already has ${brand} keeps everything for free. The extension makes a note of it in Chrome's synced storage: with Chrome Sync on, it follows you to your other computers. Removing the extension removes the note.`]]),
      ],
      footer: { privacy: 'Privacy', terms: 'Terms of sale', contact: 'Contact', by: 'Made by' },
      privacy: {
        title: 'Privacy policy', updated: updated.en,
        intro: `${brand} arranges browser windows. It works on your computer, without an account and without telling anyone what you do.`,
        sections: [
          ['What it keeps, and where', [
            'Places. For each set of screens: the size and position of the screens, the position, size and state of each window, and short fingerprints (32-bit hashes) of the pages it shows, used to recognise the window after a restart. No address and no title. Kept on this computer.',
            'Layouts. Only when you save one: the address (URL) and title of each web tab, the position, size and state of each window and, if you set one, the time at which it opens. Kept on this computer, with a short history so that you can undo. When it opens a layout, it also notes the fingerprints of the addresses its pages lead to, so that the next time the same page is not opened twice.',
            'Undo. The last layout you applied can be undone, so the addresses of the windows it closed are kept on this computer until you undo it or apply another one.',
            `${sale ? 'Settings, the start of the trial, the license key and, if you had the extension before it had a price, a note that says so' : 'Settings, and a note that you had the extension before it had a price'}. Kept in Chrome's sync storage, so they follow you if Chrome Sync is on.`]],
          ['What it reads without keeping it', [
            'When you open its popup or its side panel, it looks at the addresses and titles of the tabs that are open: to say how many windows a layout would take, to suggest a name, to put first the ready-made layouts that suit them, and to draw a layout that you describe in words. It does this on your computer, at that moment.',
            'If you ask it to open the windows that Chrome did not reopen, it looks at the list that Chrome keeps of the windows closed on this computer, finds the missing ones and opens those. Chrome calls this permission "Read your browsing history on all your signed-in devices"; the other devices are never looked at. Chrome asks you first, and the permission is given back when you turn this off.']],
          ['What it never does', [
            'It does not send your windows, tabs, layouts or habits to anyone. It has no analytics, no advertising and no remote code, and it does not read the content of pages.',
            'Private (Incognito) windows are never saved in a layout, and no fingerprint of their pages is taken.',
            ...(sale ? [] : ['It does not contact any server: we do not have one.'])]],
          ...(sale ? [['The one request it can make', [
            'If you buy a Pro license and press Activate, the license key and the product number are sent to Gumroad to check that the key is valid. Chrome asks for your permission first, and the permission is given back right after. This happens once per activation. As with any web request, Gumroad can see your IP address. Gumroad handles the payment under its own privacy policy; we receive from Gumroad what is needed for the sale, such as your email address.']]] : []),
          ['Your control', [
            `After the installation ${brand} shows what it keeps and waits for your answer. Until you agree it remembers nothing and moves nothing.`,
            'You can delete a layout, forget a set of screens or switch the memory off at any time. Removing the extension removes everything it kept on this computer.',
            'A backup file that you export contains the addresses and titles of your tabs. Treat it like your browsing history.']],
          ['Limited use', [`The use of information received from Chrome APIs follows the Chrome Web Store User Data Policy, including its Limited Use requirements.`]],
          ['Changes', [`If ${brand} starts to keep something new, it shows it and asks you again before it goes on. The change is also described in the store listing.`]],
        ],
      },
      terms: {
        title: 'Terms of sale and refunds', updated: updated.en,
        intro: `What you buy when you buy ${brand} Pro, and how to get your money back.`,
        sections: [
          ['Who sells', [sellerName ? `${brand} is made and sold by ${sellerName}. Payments are handled by Gumroad. Google does not sell this product and is not a party to the purchase.` : 'Payments are handled by Gumroad. Google does not sell this product and is not a party to the purchase.']],
          ['What you get', [
            `A license key for ${brand} Pro, for one person, on all the computers that person uses. It unlocks the automatic features: windows that go back by themselves, and layouts that open by themselves on the screens you choose.`,
            `It is one payment of ${price}. If tax applies where you live, Gumroad shows the total before you pay. It is not a subscription and nothing renews. The key does not expire. It includes updates for as long as the extension is maintained.`,
            'Everything else in the extension is free and does not need a key.']],
          ['Try it first', [`The automatic features are free for ${trialDays} days, counted from the first time windows go back by themselves. No card is needed.`]],
          ['Refunds', [
            `Changed your mind? Write within ${refundDays} days of the purchase and you get all of it back, whatever the reason. Reply to the Gumroad receipt${contactEmail ? ` or write to ${contactEmail}` : ''}.`,
            'If you are a consumer in the European Union this is at least what your right of withdrawal gives you, and nothing here takes away your rights under the law.']],
          ['What to expect', [
            `${brand} moves browser windows through the functions Chrome offers to extensions. It cannot move the windows of other programs, and a future version of Chrome may change what is possible.`,
            'It is provided as it is. To the extent the law allows, we are not liable for indirect damage, and our liability is limited to what you paid.']],
        ],
      },
    },
    it: {
      lang: 'it', other: { code: 'en', label: 'English' },
      title: `${brand}: le finestre del browser tornano alla loro scrivania, anche dopo aver chiuso Chrome`,
      description: `${brand} ricorda dov'era ogni finestra di Chrome su ogni postazione e la rimette a posto quando quegli schermi tornano, anche se nel frattempo Chrome è stato chiuso. Divide lo schermo con un clic e salva layout di finestre. Finestre, schede e layout restano sul tuo computer.`,
      nav: [['#how', 'Come funziona'], ['#price', 'Prezzo'], ['#faq', 'Domande']],
      heroTitle: "Accendi il computer. Le finestre tornano dov'erano.",
      heroSub: `${brand} ricorda dov'era ogni finestra del browser alla scrivania, a casa e sul solo portatile. Quando quegli schermi tornano, tornano anche le finestre, pure se nel frattempo hai chiuso Chrome.`,
      demoAlt: 'Un monitor viene staccato e le sue finestre si ammucchiano sul portatile. Viene ricollegato e ogni finestra torna al suo posto.',
      cta: 'Aggiungi a Chrome', ctaSoon: 'Presto sul Chrome Web Store', ctaSecondary: sale ? 'Guarda il prezzo' : 'Come funziona',
      note: 'Chrome 123 o successivo, Edge, Brave, Opera e Vivaldi. Nessun account.',
      problemTitle: 'La scena la conosci',
      problem: 'A casa spegni il portatile. La mattina lo accendi alla scrivania, e Chrome riapre tutto sullo schermo piccolo. Tu trascini le finestre sul monitor una per una. Di nuovo.',
      howTitle: 'Impara da te',
      howLead: 'Nessun metodo da seguire, nessuno spazio di lavoro da costruire, niente da premere a fine giornata. Tu continui a lavorare come fai già.',
      how: [
        ['La installi e te ne dimentichi', 'Mostra cosa conserva e parte quando accetti. Poi disponi le finestre come vuoi: le posizioni si ricordano mentre lavori.'],
        ['Spegni, ti sposti, accendi', 'Ogni postazione ha la sua disposizione: scrivania, casa, solo portatile.'],
        ['Tutto torna al suo posto', 'In pochi secondi: stesso schermo, stessa posizione, stesse dimensioni, finestre ingrandite comprese. Non era quello che volevi? Annulla.'],
      ],
      featuresTitle: 'E mentre lavori',
      features: [
        ['Nessuna finestra persa', 'Le chiudi una alla volta, e Chrome riapre solo l\'ultima. Sash dice quante ne mancano e le riapre con un clic, con le loro schede, o da sola ogni volta.'],
        ['Dividi lo schermo con un clic', 'Metà, terzi, quarti: con le finestre che hai aperte. Se ce n\'è una sola, si staccano le sue schede.'],
        ['Layout con un nome', "Salva le finestre e le schede di un'attività, scegliendo quali. Le riapri con un clic, una scorciatoia, un link, a un orario fisso, o da sole quando colleghi quegli schermi."],
        ['Niente viene ricaricato', 'Ciò che è già aperto va al suo posto, con quello che stavi scrivendo. Si apre solo ciò che manca.'],
        ['Dillo a parole', '«Posta grande a sinistra, calendario e WhatsApp a destra»: vedi il disegno prima che si muova qualcosa. Oppure parti da uno dei 45 layout pronti.'],
        ['Discreta', 'Una presentazione a schermo intero non si tocca. Una finestra che hai ridotto a icona aspetta che la riapra tu. E c\'è Annulla.'],
      ],
      galleryTitle: 'Uno sguardo dentro',
      gallery: { popup: 'Il popup della barra dopo aver collegato un monitor: cinque finestre sono di nuovo a posto, con il pulsante Annulla.', screens: 'La sezione Schermi, con il disegno della scrivania e delle sue cinque finestre.', layouts: "L'elenco dei layout salvati, subito dopo averne applicato uno." },
      priceTitle: sale ? 'Paghi una volta' : "Gratis durante l'accesso anticipato",
      plans: sale ? [
        { name: 'Gratis', price: '$0', text: 'Per tutto il tempo che vuoi.', points: ['Le finestre tornano a posto con un clic', 'Layout e postazioni senza limiti', 'Schermo diviso, scorciatoie, layout pronti', 'Annulla, backup e ripristino'] },
        { name: 'Pro', price, text: 'Una volta sola. Nessun abbonamento.', points: ['Le finestre tornano a posto da sole', 'I layout si aprono da soli sugli schermi che scegli', `${trialDays} giorni gratis, contati dalla prima volta che ti serve`, `Soldi indietro entro ${refundDays} giorni`], main: true },
      ] : [
        { name: 'Accesso anticipato', price: '$0', text: 'È tutto sbloccato, e resta gratis per chi la installa adesso.', points: ['Le finestre tornano a posto da sole', 'Layout e postazioni senza limiti', 'Schermo diviso, scorciatoie, layout pronti', 'Annulla, backup e ripristino'], main: true },
      ],
      buy: `Prendi Pro, ${price}`, priceNote: sale ? "Compri da noi tramite Gumroad, non da Google. Prima installa l'estensione: per la prova non serve una carta." : 'Più avanti la parte automatica potrebbe avere un prezzo, solo per i nuovi utenti.',
      faqTitle: 'Domande',
      faq: [
        ['Windows non lo fa già?', `In parte. Finché Chrome resta aperto, Windows 11 rimette a posto le finestre da solo quando il monitor torna, e allora ${brand} non ha niente da fare. Quando però Chrome è stato chiuso, Windows non sa più quale finestra è quale. Sul computer con Windows 11 dove l'abbiamo misurato, Windows ne ha rimesse a posto zero su tre e ${brand} tutte e tre. Su altri sistemi non l'abbiamo ancora misurato.`],
        ['Riapre lei le mie finestre?', `Le riapre Chrome, se nelle sue impostazioni, alla voce «All'avvio», scegli «Continua dal punto in cui avevi interrotto». Quando non lo fa, perché non è scelto o perché hai chiuso le finestre una alla volta con la X, ${brand} dice quante ne mancano e le riapre, con le loro schede e dov'erano: con un clic, o da sola ogni volta. Per questo Chrome ti chiede un permesso in più. Le app web installate vanno al loro posto quando le apri tu.`],
        ['Può farmi trovare tutto aperto quando accendo il computer?', `Tutto quello che vive nel browser: posta, WhatsApp, Slack, grafici, documenti. Salva le finestre come layout e premi «Apri automaticamente qui». In Chrome per Windows, la pagina delle impostazioni «All'avvio» permette anche di far partire Chrome insieme al computer.`],
        ['Un altro programma può aprire i miei layout?', `Sì. Nel menu di un layout, «Aprilo da altri programmi» dà il suo indirizzo e, su Windows, un comando: per un collegamento sul desktop, un'attività pianificata, uno script, o un assistente AI che può eseguire comandi. Dalla barra degli indirizzi scrivi sash e il nome. Nessun sito può usarli.`],
        ['Funziona su Mac e Linux?', `Su Mac non è ancora stato misurato. Su Linux serve una sessione X11: con Wayland, Chrome non dice alle estensioni dove sono le sue finestre, quindi ${brand} può riaprire le pagine ma non rimettere a posto le finestre.`],
        ['Funziona in Edge, Brave, Opera e Vivaldi?', `Sì. Hanno lo stesso motore di Chrome e prendono le estensioni dallo stesso store; Edge la prima volta ti chiede di permetterlo. Li abbiamo provati tutti e quattro su Windows: le finestre tornano a posto, i layout si aprono, le finestre chiuse ritornano. In Safari e Firefox no: lì il browser non dice alle estensioni quando una finestra si sposta né quali schermi sono collegati, e ${brand} si basa su questo.`],
        ['Uso due browser, o due profili. Funziona?', `Sì. Installa ${brand} in ognuno: si occupa delle finestre del suo browser o del suo profilo e lascia stare le altre. Li abbiamo provati anche insieme, sullo stesso schermo.`],
        ['Sposta anche le finestre degli altri programmi?', "No. Un'estensione vede solo le finestre del browser. Se vuoi che ogni programma ti segua serve un'app per il computer; se lavori nel browser, questa basta."],
        ['Cosa invia su internet?', sale ? "Niente mentre la usi. Se compri Pro, la chiave di licenza viene inviata a Gumroad una volta, quando la attivi. Nessun account, nessuna statistica, nessun tracciamento." : 'Niente. Nessun account, nessuna statistica, nessun tracciamento.'],
        ['Cosa conserva dei miei schermi?', 'La posizione di ogni finestra e brevi impronte delle pagine aperte, per riconoscere una finestra dopo un riavvio. Nessun indirizzo e nessun titolo. I layout che salvi tu contengono invece indirizzi e titoli: servono a quello.'],
        ['Perché Chrome dice che può leggere la cronologia?', 'È il modo in cui Chrome descrive il permesso «tabs». Vuol dire indirizzo e titolo delle schede che hai aperte: servono per salvarle e riaprirle, e per mostrarti prima i layout pronti che fanno per te. La cronologia delle pagine visitate e il contenuto delle pagine non vengono mai letti.'],
        ['E i gruppi di schede?', 'Spostare le finestre li lascia come sono. In un layout salvato restano solo le loro schede, non i gruppi.'],
        ['E le finestre in incognito?', "Non finiscono mai in un layout. Se permetti l'estensione in incognito, se ne ricorda la posizione e nient'altro."],
        ['Cosa succede su schermi mai visti prima?', 'Lascia le finestre dove sono e comincia a ricordare. Riporta indietro solo una finestra finita fuori vista.'],
        ...(sale ? [['Cosa succede quando finisce la prova?', "Non sparisce niente. Le finestre tornano a posto con un clic sull'icona invece che da sole."], ['Su quanti computer vale una chiave?', 'Su tutti i tuoi. È un pagamento a persona.'], ["Ce l'avevo prima che avesse un prezzo. Cosa cambia?", 'Niente. Per te resta tutto sbloccato, gratis.']]
          : [['Più avanti dovrò pagare?', `No. Se un giorno la parte automatica avrà un prezzo, chi ha già ${brand} tiene tutto gratis. L'estensione lo annota nella memoria sincronizzata di Chrome: con la sincronizzazione attiva ti segue sugli altri tuoi computer. Rimuovendo l'estensione si rimuove anche l'annotazione.`]]),
      ],
      footer: { privacy: 'Privacy', terms: 'Condizioni di vendita', contact: 'Contatto', by: 'Realizzata da' },
      privacy: {
        title: 'Informativa sulla privacy', updated: updated.it,
        intro: `${brand} dispone le finestre del browser. Lavora sul tuo computer, senza account e senza raccontare a nessuno cosa fai.`,
        sections: [
          ['Cosa conserva, e dove', [
            "Posizioni. Per ogni postazione: dimensione e posizione degli schermi, posizione, dimensione e stato di ogni finestra, e brevi impronte (hash a 32 bit) delle pagine che mostra, usate per riconoscere la finestra dopo un riavvio. Nessun indirizzo e nessun titolo. Restano su questo computer.",
            "Layout. Solo quando ne salvi uno: indirizzo (URL) e titolo di ogni scheda web, posizione, dimensioni e stato di ogni finestra e, se lo imposti, l'orario a cui si apre. Restano su questo computer, con una breve cronologia per poter annullare. Quando apre un layout annota anche le impronte degli indirizzi a cui portano le sue pagine, così la volta dopo la stessa pagina non si apre due volte.",
            "Annulla. L'ultimo layout applicato si può annullare, quindi gli indirizzi delle finestre che ha chiuso restano su questo computer finché non lo annulli o ne applichi un altro.",
            `${sale ? "Impostazioni, inizio della prova, chiave di licenza e, se avevi l'estensione prima che avesse un prezzo, un'annotazione che lo dice" : "Impostazioni, e un'annotazione che dice che avevi l'estensione prima che avesse un prezzo"}. Stanno nella memoria di sincronizzazione di Chrome, così ti seguono se la sincronizzazione è attiva.`]],
          ['Cosa legge senza conservarlo', [
            "Quando apri il suo popup o il suo riquadro laterale guarda indirizzi e titoli delle schede aperte: per dire quante finestre prenderebbe un layout, per suggerire un nome, per mettere prima i layout pronti che fanno per te e per disegnare un layout che descrivi a parole. Lo fa sul tuo computer, in quel momento.",
            "Se le chiedi di aprire le finestre che Chrome non ha riaperto, guarda l'elenco che Chrome tiene delle finestre chiuse su questo computer, trova quelle che mancano e apre quelle. Chrome chiama questo permesso «Leggere la cronologia di navigazione su tutti i dispositivi su cui viene eseguito l'accesso»; gli altri dispositivi non vengono mai guardati. Prima te lo chiede Chrome, e il permesso viene restituito quando spegni questa funzione."]],
          ['Cosa non fa mai', [
            "Non invia alcun dato su finestre, schede, layout o abitudini a nessuno. Non ha statistiche, pubblicità né codice remoto, e non legge il contenuto delle pagine.",
            "Le finestre in incognito non finiscono mai in un layout, e delle loro pagine non viene presa nemmeno l'impronta.",
            ...(sale ? [] : ['Non contatta nessun server: non ne abbiamo uno.'])]],
          ...(sale ? [["L'unica richiesta che può fare", [
            "Se compri una licenza Pro e premi Attiva, la chiave di licenza e il numero del prodotto vengono inviati a Gumroad per controllare che la chiave sia valida. Chrome ti chiede prima il permesso, che viene restituito subito dopo. Succede una volta per attivazione. Come per ogni richiesta web, Gumroad può vedere il tuo indirizzo IP. Gumroad gestisce il pagamento secondo la propria informativa; da Gumroad riceviamo ciò che serve alla vendita, come il tuo indirizzo email."]]] : []),
          ['Il tuo controllo', [
            `Dopo l'installazione ${brand} mostra cosa conserva e aspetta la tua risposta. Finché non accetti non ricorda e non sposta niente.`,
            "Puoi eliminare un layout, dimenticare una postazione o spegnere la memoria quando vuoi. Rimuovendo l'estensione si rimuove tutto ciò che ha conservato su questo computer.",
            'Un file di backup che esporti contiene indirizzi e titoli delle tue schede. Trattalo come la tua cronologia di navigazione.']],
          ['Uso limitato', ["L'uso delle informazioni ricevute dalle API di Chrome rispetta la User Data Policy del Chrome Web Store, compresi i requisiti di uso limitato (Limited Use)."]],
          ['Modifiche', [`Se ${brand} comincia a conservare qualcosa di nuovo, lo mostra e te lo chiede di nuovo prima di andare avanti. La modifica è descritta anche nella scheda dello store.`]],
        ],
      },
      terms: {
        title: 'Condizioni di vendita e rimborsi', updated: updated.it,
        intro: `Cosa compri quando compri ${brand} Pro, e come riavere i soldi.`,
        sections: [
          ['Chi vende', [sellerName ? `${brand} è realizzata e venduta da ${sellerName}. I pagamenti sono gestiti da Gumroad. Google non vende questo prodotto e non è parte dell'acquisto.` : "I pagamenti sono gestiti da Gumroad. Google non vende questo prodotto e non è parte dell'acquisto."]],
          ['Cosa ottieni', [
            `Una chiave di licenza per ${brand} Pro, per una persona, su tutti i computer che quella persona usa. Sblocca le funzioni automatiche: finestre che tornano a posto da sole e layout che si aprono da soli sugli schermi che scegli.`,
            `È un solo pagamento di ${price}. Se nel tuo paese si applicano imposte, Gumroad mostra il totale prima del pagamento. Non è un abbonamento e nulla si rinnova. La chiave non scade. Comprende gli aggiornamenti finché l'estensione viene mantenuta.`,
            "Tutto il resto dell'estensione è gratuito e non richiede una chiave."]],
          ['Prima provala', [`Le funzioni automatiche sono gratis per ${trialDays} giorni, contati dalla prima volta che le finestre tornano a posto da sole. Non serve una carta.`]],
          ['Rimborsi', [
            `Hai cambiato idea? Scrivi entro ${refundDays} giorni dall'acquisto e riavrai l'intera somma, qualunque sia il motivo. Rispondi alla ricevuta di Gumroad${contactEmail ? ` o scrivi a ${contactEmail}` : ''}.`,
            "Se sei un consumatore nell'Unione Europea, questo è almeno ciò che ti dà il diritto di recesso, e nulla qui limita i tuoi diritti di legge."]],
          ['Cosa aspettarti', [
            `${brand} sposta le finestre del browser con le funzioni che Chrome offre alle estensioni. Non può spostare le finestre di altri programmi, e una versione futura di Chrome può cambiare ciò che è possibile.`,
            'È fornita così com\'è. Nei limiti di legge non rispondiamo di danni indiretti, e la nostra responsabilità è limitata a quanto hai pagato.']],
        ],
      },
    },
  };
}

const CSS = `
:root{color-scheme:light dark;--accent:light-dark(#4f46e5,#a5b4fc);--accent-strong:light-dark(#4338ca,#c7d2fe);--on-accent:light-dark(#fff,#0e1020);--bg:light-dark(#f6f6fb,#0e1020);--surface:light-dark(#fff,#171a30);--border:light-dark(#dcdff0,#2c3158);--text:light-dark(#14142b,#e9ebf7);--muted:light-dark(#585d7a,#a3a9cc);--soft:light-dark(#e0e7ff,#2a2e63);--font:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:var(--font);color:var(--text);background:var(--bg);line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:var(--accent-strong)}a:focus-visible,.btn:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:8px}
.wrap{max-width:1040px;margin:0 auto;padding:0 24px}
header.top{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--border)}
header.top .wrap{display:flex;align-items:center;gap:20px;min-height:60px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--text);text-decoration:none}.brand img{width:30px;height:30px;border-radius:8px}
nav.links{display:flex;gap:18px;margin-left:auto;font-size:15px}nav.links a{color:var(--muted);text-decoration:none}nav.links a:hover{color:var(--text)}
.lang{font-size:14px;border:1px solid var(--border);padding:4px 10px;border-radius:999px;text-decoration:none;color:var(--text)}
.hero{margin:28px 0 0;border-radius:28px;color:#fff;background:radial-gradient(120% 140% at 12% 0%,#6366f1 0%,#4338ca 52%,#2e2a8a 100%);box-shadow:0 24px 60px rgba(55,48,163,.35);overflow:hidden}
.hero .wrap{padding:56px 40px 44px;text-align:center}.hero h1{font-size:clamp(32px,6vw,60px);line-height:1.05;letter-spacing:-.03em;margin:0 auto;max-width:780px;text-wrap:balance}.hero h1 span{display:inline-block}
.hero p.sub{font-size:clamp(17px,2.4vw,21px);line-height:1.5;color:#e0e7ff;max-width:640px;margin:18px auto 0;text-wrap:balance}
.hero img.demo{display:block;width:min(100%,680px);height:auto;margin:36px auto 0}
.cta{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:28px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:12px 24px;border-radius:14px;font-weight:650;font-size:16px;text-decoration:none;border:1px solid transparent}
.btn.primary{background:#fff;color:#2e2a8a}.btn.primary:hover{background:#eef0ff}.btn.ghost{color:#fff;border-color:rgba(255,255,255,.45)}.btn.ghost:hover{background:rgba(255,255,255,.12)}
.btn.disabled{background:rgba(255,255,255,.18);color:#fff;cursor:default;border-color:rgba(255,255,255,.25)}
.btn.accent{background:var(--accent);color:var(--on-accent);width:100%}.btn.accent:hover{background:var(--accent-strong)}
.note{margin:14px 0 0;font-size:14px;color:#c7d2fe}
section{padding:76px 0 0;scroll-margin-top:40px}h2{font-size:clamp(26px,4vw,38px);letter-spacing:-.02em;line-height:1.15;margin:0 0 28px;text-align:center;text-wrap:balance}
.lead{max-width:640px;margin:-10px auto 0;text-align:center;font-size:clamp(18px,2.4vw,22px);color:var(--muted);text-wrap:pretty}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:16px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:22px}.card h3{margin:0 0 6px;font-size:18px}.card p{margin:0;color:var(--muted)}
.lead+.steps{margin-top:36px}
.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:22px}.step{display:flex;gap:14px;align-items:flex-start}
.step .n{flex:none;width:34px;height:34px;border-radius:50%;background:var(--accent);color:var(--on-accent);display:grid;place-items:center;font-weight:700}.step h3{margin:2px 0 0;font-size:18px;line-height:1.3}.step p{margin:4px 0 0;color:var(--muted)}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border-radius:28px;background:radial-gradient(120% 140% at 12% 0%,#6366f1 0%,#4338ca 52%,#2e2a8a 100%);padding:16px}.gallery img{width:100%;height:auto;display:block}
.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px;max-width:760px;margin:0 auto}.plans.one{max-width:400px}
.plan{display:flex;flex-direction:column;gap:14px;padding:26px}.plan.main{border:2px solid var(--accent)}.plan .price{font-size:44px;font-weight:750;letter-spacing:-.03em;line-height:1;color:var(--text)}.plan ul{list-style:none;margin:0;padding:0;display:grid;align-content:start;gap:8px;flex:1}.plan li{padding-left:26px;position:relative}.plan li::before{content:"";position:absolute;left:3px;top:.42em;width:12px;height:6px;border-left:2.5px solid var(--accent);border-bottom:2.5px solid var(--accent);transform:rotate(-45deg)}
.small{font-size:14px;color:var(--muted);text-align:center;max-width:560px;margin:18px auto 0;text-wrap:balance}
.faq{max-width:760px;margin:0 auto}details{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px 20px;margin-bottom:10px}summary{cursor:pointer;font-weight:650;font-size:17px}details p{margin:10px 0 0;color:var(--muted)}
footer{margin-top:80px;border-top:1px solid var(--border);padding:28px 0 48px;color:var(--muted);font-size:14px}footer .wrap{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}footer a{color:var(--muted)}
.doc{max-width:720px;margin:48px auto 0;padding:0 24px}.doc h1{font-size:clamp(30px,5vw,42px);letter-spacing:-.02em;line-height:1.1;margin:0 0 10px}.doc h2{text-align:left;font-size:22px;margin:36px 0 10px}.doc p{margin:0 0 12px;color:var(--muted)}.doc .updated{font-size:14px}
@media (max-width:720px){.gallery{grid-template-columns:1fr}.gallery img{max-width:380px;margin:0 auto}nav.links a:not([href$="#price"]){display:none}.hero .wrap{padding:40px 20px 32px}.cta .btn{width:100%}section{padding-top:60px}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;

const GALLERY = ['popup', 'screens', 'layouts'];

function frame(c, config, { file, title, description, main, doc }) {
  const rel = c.lang === 'en' ? '' : '../'; // images and the style sheet are shared
  const home = file === 'index.html' ? '' : 'index.html';
  const other = c.other.code === 'it' ? `it/${file}` : `../${file}`;
  const base = config.siteUrl.replace(/\/$/, '');
  const address = lang => `${base}/${lang === 'it' ? 'it/' : ''}${file === 'index.html' ? '' : file}`;
  const f = c.footer;
  return `<!doctype html>
<html lang="${c.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
${base ? `<meta property="og:image" content="${esc(base)}/img/${c.lang}/share.jpg">
<link rel="canonical" href="${esc(address(c.lang))}">
<link rel="alternate" hreflang="en" href="${esc(address('en'))}">
<link rel="alternate" hreflang="it" href="${esc(address('it'))}">
` : ''}<link rel="icon" href="${rel}img/icon48.png">
<link rel="stylesheet" href="${rel}style.css">
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="index.html"><img src="${rel}img/icon.svg" alt="" width="30" height="30"><span>${esc(config.brand)}</span></a>
<nav class="links" aria-label="${esc(config.brand)}">${c.nav.map(([to, label]) => `<a href="${home}${to}">${esc(label)}</a>`).join('')}</nav>
<a class="lang" href="${other}" hreflang="${c.other.code}" lang="${c.other.code}">${esc(c.other.label)}</a>
</div></header>
<main${doc ? ' class="doc"' : ''}>
${main(rel)}
</main>
<footer><div class="wrap"><span>${config.sellerName ? `${esc(f.by)} ${esc(config.sellerName)}` : esc(config.brand)}</span><a href="privacy.html">${esc(f.privacy)}</a>${PRO.forSale(config) ? `<a href="terms.html">${esc(f.terms)}</a>` : ''}${config.contactEmail ? `<a href="mailto:${esc(config.contactEmail)}">${esc(f.contact)}: ${esc(config.contactEmail)}</a>` : ''}</div></footer>
</body></html>
`;
}

function landing(c, config) {
  const sale = PRO.forSale(config);
  const card = ([title, text]) => `<div class="card"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
  const plan = p => `<div class="card plan${p.main ? ' main' : ''}"><h3>${esc(p.name)}</h3><div class="price">${esc(p.price)}</div><p>${esc(p.text)}</p><ul>${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${p.main && sale ? `<a class="btn accent" href="${esc(config.checkoutUrl)}">${esc(c.buy)}</a>` : ''}</div>`;
  const install = config.storeUrl
    ? `<a class="btn primary" href="${esc(config.storeUrl)}">${esc(c.cta)}</a>`
    : `<span class="btn disabled" role="note">${esc(c.ctaSoon)}</span>`;
  return frame(c, config, {
    file: 'index.html', title: c.title, description: c.description,
    main: rel => `<div class="wrap"><div class="hero"><div class="wrap">
<h1>${c.heroTitle.split(/(?<=\.) /).map(part => `<span>${esc(part)}</span>`).join(' ')}</h1><p class="sub">${esc(c.heroSub)}</p>
<img class="demo" src="${rel}img/demo.svg" alt="${esc(c.demoAlt)}" width="640" height="250">
<div class="cta">${install}<a class="btn ghost" href="${sale ? '#price' : '#how'}">${esc(c.ctaSecondary)}</a></div>
<p class="note">${esc(c.note)}</p>
</div></div></div>
<div class="wrap">
<section><h2>${esc(c.problemTitle)}</h2><p class="lead">${esc(c.problem)}</p></section>
<section id="how"><h2>${esc(c.howTitle)}</h2><p class="lead">${esc(c.howLead)}</p><div class="steps">
${c.how.map(([title, text], i) => `<div class="step"><span class="n" aria-hidden="true">${i + 1}</span><div><h3>${esc(title)}</h3><p>${esc(text)}</p></div></div>`).join('\n')}
</div></section>
<section><h2>${esc(c.galleryTitle)}</h2><div class="gallery">
${GALLERY.map(name => `<img src="${rel}img/${c.lang}/${name}.png" alt="${esc(c.gallery[name])}" loading="lazy">`).join('\n')}
</div></section>
<section><h2>${esc(c.featuresTitle)}</h2><div class="grid">
${c.features.map(card).join('\n')}
</div></section>
<section id="price"><h2>${esc(c.priceTitle)}</h2><div class="plans${c.plans.length === 1 ? ' one' : ''}">
${c.plans.map(plan).join('\n')}
</div><p class="small">${esc(c.priceNote)}</p></section>
<section id="faq"><h2>${esc(c.faqTitle)}</h2><div class="faq">
${c.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</div></section>
</div>`,
  });
}

function documentPage(c, config, file, d) {
  return frame(c, config, {
    file, title: `${d.title} · ${config.brand}`, description: d.intro, doc: true,
    main: () => `<h1>${esc(d.title)}</h1><p class="updated">${esc(d.updated)}</p>
<p>${esc(d.intro)}</p>
${d.sections.map(([title, paragraphs]) => `<h2>${esc(title)}</h2>\n${paragraphs.map(p => `<p>${esc(p)}</p>`).join('\n')}`).join('\n')}`,
  });
}

// For an address that does not exist. It can be asked for from any folder, so its
// links start from the root.
function notFound(config) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found · ${esc(config.brand)}</title>
<link rel="icon" href="/img/icon48.png">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="top"><div class="wrap"><a class="brand" href="/index.html"><img src="/img/icon.svg" alt="" width="30" height="30"><span>${esc(config.brand)}</span></a></div></header>
<main class="doc"><h1>This page is not here</h1><p><a href="/index.html">Go to the first page</a></p>
<p lang="it">Questa pagina non esiste. <a href="/it/index.html">Vai alla prima pagina</a></p></main>
</body></html>
`;
}

// How the host serves the site. The policy lets a browser load the images and the
// style sheet of the site itself, and nothing else from anywhere.
const HOSTING = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  framework: null,
  buildCommand: '',
  installCommand: '',
  outputDirectory: '.',
  headers: [
    {
      source: '/(.*)',
      headers: Object.entries({
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
      }).map(([key, value]) => ({ key, value })),
    },
    { source: '/img/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
  ],
};

// For search engines, once the site has an address.
function forSearchEngines(config, pages) {
  const base = config.siteUrl.replace(/\/$/, '');
  if (!base) return {};
  const address = (lang, file) => `${base}/${lang === 'it' ? 'it/' : ''}${file === 'index.html' ? '' : file}`;
  const files = [...new Set(pages.map(name => name.replace(/^it\//, '')))];
  const entry = (lang, file) => `<url><loc>${esc(address(lang, file))}</loc>${['en', 'it'].map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${esc(address(l, file))}"/>`).join('')}</url>`;
  return {
    'robots.txt': `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`,
    'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${files.flatMap(file => [entry('en', file), entry('it', file)]).join('\n')}\n</urlset>\n`,
  };
}

// Returns { 'it/index.html': html, ... } for a configuration.
function render(config = CONFIG) {
  const files = {};
  for (const c of Object.values(copy(config))) {
    const folder = c.lang === 'en' ? '' : `${c.lang}/`;
    files[`${folder}index.html`] = landing(c, config);
    files[`${folder}privacy.html`] = documentPage(c, config, 'privacy.html', c.privacy);
    if (PRO.forSale(config)) files[`${folder}terms.html`] = documentPage(c, config, 'terms.html', c.terms);
  }
  return files;
}

function build() {
  const out = path.join(root, 'site');
  fs.rmSync(out, { recursive: true, force: true });
  const write = (name, content) => { const file = path.join(out, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
  write('style.css', CSS.trim() + '\n');
  for (const name of ['icon.svg', 'icon48.png']) write(`img/${name}`, fs.readFileSync(path.join(root, 'icons', name)));
  write('img/demo.svg', fs.readFileSync(path.join(root, 'icons', 'demo.svg')));
  for (const lang of ['en', 'it']) {
    for (const name of GALLERY) write(`img/${lang}/${name}.png`, fs.readFileSync(path.join(root, 'store', lang, `${name}.png`)));
    write(`img/${lang}/share.jpg`, fs.readFileSync(path.join(root, 'store', lang, 'share.jpg')));
  }
  const files = render();
  const others = { '404.html': notFound(CONFIG), 'vercel.json': JSON.stringify(HOSTING, null, 2) + '\n', ...forSearchEngines(CONFIG, Object.keys(files)) };
  for (const [name, content] of Object.entries({ ...files, ...others })) write(name, content);
  console.log(`site/: ${Object.keys(files).length} pages, ${PRO.forSale(CONFIG) ? `for sale at ${CONFIG.priceLabel}` : 'early access, no price shown'}`);
}

if (require.main === module) build();
module.exports = { render, notFound, forSearchEngines, HOSTING };
