# Dal codice alla prima vendita

Tutto quello che si poteva fare senza di te è fatto. Restano i passi che richiedono il tuo nome, i tuoi soldi o il tuo monitor. In ordine.

## 1. Provala sul tuo computer (15 minuti)

È stata provata in Chrome vero con monitor **simulati**. Windows e macOS spostano le finestre a modo loro, e questo lo può dire solo una prova dal vivo.

1. `npm run package`, poi in `chrome://extensions` attiva "Modalità sviluppatore" e carica `dist/extension`.
2. Con il monitor collegato, disponi 3 o 4 finestre su due schermi, una massimizzata. Aspetta 5 secondi.
3. Stacca il monitor, aspetta 10 secondi, ricollegalo. In circa 5 secondi le finestre devono essere tornate dov'erano.
4. Ripeti chiudendo e riaprendo il coperchio, e con una finestra ridotta a icona.
5. Chiudi Chrome senza monitor, riaprilo, ricollega il monitor.
6. Se usi app web installate (Slack, Notion…), controlla che tornino anche quelle: ho provato solo una finestra dello stesso tipo.

**Senza un secondo monitor** funziona lo stesso: cambia la risoluzione dello schermo, sposta le finestre, torna alla risoluzione di prima. Per Sash sono due insiemi di schermi diversi.

Se qualcosa non torna, dimmi quale passo e quale sistema: è il controllo più importante di tutta la lista.

## 2. Decidi il nome

"Sash" (in inglese, il telaio che tiene i vetri di una finestra) è una mia proposta. Non ho trovato estensioni o app con questo nome, ma **non è una verifica dei marchi**. Per cambiarlo: `brand` in `lib/config.js` e `appName` nei due file di `_locales`. Il pacchetto si rifiuta di costruirsi se non coincidono.

## 3. Gumroad (20 minuti)

1. Crea un account e un prodotto "Sash Pro" a $15.
2. Nella pagina "Content" del prodotto aggiungi il modulo delle chiavi di licenza (*Generate a unique license key per sale*). Aprendolo trovi il **product ID**.
3. Imposta i rimborsi a 14 giorni.
4. In `lib/config.js` compila `checkoutUrl`, `productId`, `sellerName`, `contactEmail`.

Finché quei campi sono vuoti l'estensione è in "accesso anticipato": tutto sbloccato, nessun prezzo. Puoi anche pubblicare così e accendere la vendita con un aggiornamento.

**Da chiedere al commercialista**: come dichiarare gli incassi di Gumroad e se serve la partita IVA. Gumroad versa l'IVA sulle vendite, non le tasse sul tuo reddito.

## 4. Il sito

`npm run site` lo ricostruisce con prezzo, termini e contatto. È una cartella di file statici: va bene qualunque hosting. Poi scrivi l'indirizzo in `siteUrl` e ricostruisci. Allo store serve l'indirizzo di `privacy.html`.

## 5. Chrome Web Store ($5, una volta)

1. Registrati come sviluppatore e dichiara se vendi per professione: l'UE lo richiede, e in quel caso i tuoi contatti sono pubblici.
2. `npm test && npm run package`, poi carica lo zip in `dist/`.
3. Testi, permessi e note per chi revisiona: `docs/STORE-LISTING.md`. Immagini: `store/en` e `store/it`.
4. Quando è approvata, metti l'indirizzo in `storeUrl` e ricostruisci il sito.

## 6. Prova l'acquisto prima degli altri

Dal tuo account Gumroad apri la pagina del prodotto e fai un acquisto di prova. Copia la chiave, incollala in Sash (scheda Schermi, "Ho una chiave") e controlla che Pro si attivi. L'ho provato contro una copia locale di Gumroad, mai contro quello vero.
