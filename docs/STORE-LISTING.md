# Chrome Web Store listing

Nothing has been submitted. `npm run kit` turns this file into the guide with everything to paste (`tools/store-kit.js` reads the headings below, so keep them). Name and short description come from `_locales/`. Images: `store/` for all languages, `store/en` and `store/it` for each one.

**Category:** Functionality & UI, which Google describes as "extensions that enhance the Chrome user interface, such as tab managers". **Languages:** English, Italian.

## Single purpose

Put browser windows and tabs back into an arrangement the user had before: automatically when a set of screens is in use again, or on request from a saved layout.

## Description, English

Open your laptop at the desk and every browser window is already in its place, even if you had closed Chrome.

Browser windows on the wrong monitor after docking or a restart? You close the laptop in the evening and open it at your desk the next morning. Chrome opens everything on the small screen, half of it minimized, and you drag the windows to the monitor one by one. Again. Sash does that part. It remembers where each window was on each set of screens (desk, home, meeting room, laptop only) and puts them back when those screens return.

Does Windows 11 not do this? While Chrome stays open, yes, and then Sash stays out of the way. Once Chrome has been closed, Windows no longer knows which window is which. Sash does.

WHEN YOUR SCREENS CHANGE
• Same screen, same position, same size, maximized windows included.
• Works after Chrome was closed. Set Chrome to "Continue where you left off", so that it reopens your windows.
• Installed web apps (mail, calendar, chat) have their place too, and go there when you open them.
• Full-screen windows are never touched, windows you minimized wait until you open them.
• Prefer to decide? Choose "Ask me first": the icon shows how many windows can go back.
• One click undoes it.

WHEN ONE ARRANGEMENT IS NOT ENOUGH
• Save the open windows and tabs as a layout, reopen it with a click or a shortcut.
• What is already open moves to its place and is not reloaded. Only what is missing opens. Nothing opens twice.
• Pick a layout for a set of screens and it opens by itself, when you connect them and when Chrome starts.
• Compact windows, without tabs and address bar, as small as you like: eight charts on one screen, a chat in a corner.
• Split View pairs come back side by side, in the versions of Chrome that allow it.
• Ready-made layouts, search, versions, backup to a file.

WHAT IT REMEMBERS
• The position and size of your browser windows on each set of screens.
• Which pages they show, as short codes instead of addresses, only to recognise a window when it comes back.
• The addresses and titles of the tabs in the layouts you save, and in the windows you can still get back with Undo.
It asks before it starts. All of it stays on your computer: no account, no analytics, no tracking. Private windows are never saved.

FREE
Everything is unlocked and nothing is for sale. The automatic part may get a price later, for new users. If you install Sash now, everything stays free for you.

Sash moves browser windows only. It cannot move the windows of other programs.

*Once Pro is for sale, the part called FREE becomes:*

FREE AND PRO
Everything above is free, with one click to put windows back. Pro makes it automatic: windows go back, and layouts open, by themselves. $15 once, no subscription, after a free trial of 14 days that starts the first time it helps you. Full refund within 14 days. If you had Sash before Pro had a price, everything stays unlocked for you, for free. Pro is sold by [SELLER NAME] through Gumroad, not by Google. Terms: [SITE]/terms.html

## Description, Italian

Apri il portatile alla scrivania e ogni finestra del browser è già al suo posto, anche se avevi chiuso Chrome.

Finestre del browser sul monitor sbagliato dopo un riavvio, o quando colleghi il dock? La sera chiudi il portatile e la mattina lo apri alla scrivania. Chrome riapre tutto sullo schermo piccolo, metà ridotto a icona, e tu trascini le finestre sul monitor una per una. Di nuovo. Quella parte la fa Sash. Ricorda dov'era ogni finestra su ogni insieme di schermi (scrivania, casa, sala riunioni, solo portatile) e la rimette a posto quando quegli schermi tornano.

Windows 11 non lo fa già? Finché Chrome resta aperto sì, e allora Sash si fa da parte. Quando Chrome è stato chiuso, Windows non sa più quale finestra è quale. Sash sì.

QUANDO CAMBIANO GLI SCHERMI
• Stesso schermo, stessa posizione, stessa dimensione, finestre massimizzate comprese.
• Funziona anche dopo aver chiuso Chrome. Impostalo su "Continua dal punto in cui avevi interrotto", così riapre le tue finestre.
• Anche le app web installate (posta, calendario, chat) hanno il loro posto, e ci vanno quando le apri.
• Le finestre a schermo intero non si toccano, quelle che hai ridotto a icona aspettano che le riapra tu.
• Preferisci decidere? Scegli "Chiedimelo prima": l'icona mostra quante finestre possono tornare.
• Un clic e si annulla.

QUANDO UNA DISPOSIZIONE SOLA NON BASTA
• Salva finestre e tab aperti come layout, e riaprilo con un clic o una scorciatoia.
• Ciò che è già aperto va al suo posto e non viene ricaricato. Si apre solo ciò che manca. Niente si apre due volte.
• Scegli un layout per un insieme di schermi e si apre da solo, quando li colleghi e quando parte Chrome.
• Finestre compatte, senza tab né barra degli indirizzi, piccole quanto vuoi: otto grafici su uno schermo, una chat in un angolo.
• Le schermate divise tornano affiancate, nelle versioni di Chrome che lo permettono.
• Layout già pronti, ricerca, versioni, backup su file.

COSA RICORDA
• Posizione e dimensione delle finestre del browser, su ogni insieme di schermi.
• Quali pagine mostrano, come brevi codici al posto degli indirizzi, solo per riconoscere una finestra quando torna.
• Indirizzi e titoli dei tab nei layout che salvi, e nelle finestre che puoi ancora riavere con Annulla.
Lo chiede prima di cominciare. Resta tutto sul tuo computer: nessun account, nessuna statistica, nessun tracciamento. Le finestre in incognito non vengono mai salvate.

GRATIS
È tutto sbloccato e non c'è niente in vendita. Più avanti la parte automatica potrebbe avere un prezzo, per i nuovi utenti. Se installi Sash adesso, per te resta tutto gratis.

Sash sposta solo le finestre del browser, non quelle degli altri programmi.

*Quando Pro è in vendita, la parte GRATIS diventa:*

GRATIS E PRO
Tutto quello che hai letto è gratis, con un clic per rimettere a posto le finestre. Pro lo rende automatico: le finestre tornano e i layout si aprono da soli. $15 una volta, nessun abbonamento, dopo una prova gratuita di 14 giorni che parte dalla prima volta che ti serve. Rimborso completo entro 14 giorni. Se avevi Sash prima che Pro avesse un prezzo, per te resta tutto sbloccato, gratis. Pro è venduto da [NOME DEL VENDITORE] tramite Gumroad, non da Google. Condizioni: [SITO]/it/terms.html

## Permission justifications

| Permission | Why |
|---|---|
| `tabs` | Reads the address and title of the open tabs, to save them in a layout, to open them again, and to recognise a window after Chrome has restarted. The content of pages is never read. |
| `storage` | Keeps the places of the windows and the saved layouts on the user's computer, and the settings in Chrome's own synced storage. |
| `system.display` | Tells which screens are connected, where they are and when that changes, so that each window can go back to its screen. This is the core of the extension. |
| `sidePanel` | Shows the list of layouts and the settings next to the page, so the user can arrange windows while looking at them. |
| `alarms` | Opens a layout at the time the user has set for it, for example at 9:00 from Monday to Friday. Without such a time no alarm is set. |
| `https://api.gumroad.com/*` (optional) | **Only in the package built once Pro is for sale**; until then the package asks for no website at all. Requested when the user presses Activate, to check a license key they bought. Given back right after. |

Moving windows needs no permission.

## Privacy practices form

- **Web history** (Google: "the list of web pages a user has visited, as well as associated data such as page title"): yes. What stays on the device counts too. Nothing else applies.
- The three statements to certify: all true. Not sold, not used for anything unrelated, not used for credit.
- Remote code: none.
- License key, once Pro is for sale: sent to Gumroad once, on the user's request. Until then nothing is sent to anyone. Payments: "Free" until then, "Contains in-app purchases" after.
- Privacy policy: `[SITE]/privacy.html`.

## Test instructions

Click "Agree and start" on the page that opens. No second monitor needed: another display resolution counts as another set of screens. 1) Chrome settings, On startup: "Continue where you left off". 2) Arrange 2-3 windows, wait 5 seconds. 3) Change the display resolution, move the windows, wait 5 seconds, close Chrome. 4) Set the first resolution again and start Chrome: in about 10 seconds the windows are back as in step 2, and the toolbar popup offers Undo.

## Notes for the reviewer

The field takes 500 characters. If the reviewer asks for more: while Chrome stays open, Windows 11 may put the windows back by itself before the extension has to; that is why step 3 closes Chrome. The steps are run by `tests/e2e-devices.js`.
