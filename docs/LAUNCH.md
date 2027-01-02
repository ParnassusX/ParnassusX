# Dal codice alla prima vendita

Tutto quello che si poteva fare senza di te è fatto. Restano i passi che richiedono il tuo nome, i tuoi soldi o il tuo monitor. In ordine.

## Il mio consiglio sull'ordine

Pubblicala **gratis** (passi 2 e 5, il resto è fatto): costa $5 e dice se interessa a qualcuno. Gumroad e commercialista (passi 3 e 6) solo se un giorno i numeri lo giustificano: oggi non lo fanno. Il perché è in [MONETIZATION.md](MONETIZATION.md).

## 1. La prova dal vivo: fatta su Windows 11

Il 23 dicembre, sul tuo PC con il monitor esterno: 11 finestre su 11 al loro posto ([la misura](READINESS.md)). Resta da vedere, quando ti capita:

1. Usala qualche giorno: `npm run trial`, poi segui `dist/prova/LEGGIMI.txt`. È la versione con tutto, anche i programmi del PC. Se in seguito la ricostruisci, premi la freccia circolare sulla sua scheda: riavviare Chrome non basta, continuerebbe a usare il codice vecchio. Con gli aggiornamenti dello store questo non succede (provato con un pacchetto firmato).
2. Nelle impostazioni di Chrome, alla voce "All'avvio", scegli **"Continua dal punto in cui avevi interrotto"**: le finestre le riapre Chrome, Sash le mette a posto.
3. Il caso che conta: chiudi Chrome senza monitor (dal menu ⋮ con Esci, non con la X), riaprilo con il monitor collegato.
4. Se conosci qualcuno con un Mac, fagliela provare: lì non sappiamo ancora niente.

Per rifare la misura automatica: `node tools/live-check.js unplug` (spegne il monitor esterno alcune volte per circa due minuti, poi rimette tutto com'era).

## 2. Decidi il nome

"Sash" (in inglese, il telaio che tiene i vetri di una finestra) è una mia proposta. Il 24 dicembre l'ho cercato negli store di Chrome, Edge e Firefox: nessuna estensione si chiama così, e su Chrome cercando "sash" esce un solo risultato, che non c'entra. Sul web si confonde con "Stash", il nome di almeno cinque gestori di tab. **Non è una verifica dei marchi**: la ricerca gratuita è su [TMview](https://www.tmdn.org/tmview/), classi 9 e 42.

Il sottotitolo è "Restore Window Positions on Multiple Monitors" ("finestre a posto su ogni monitor"). È preciso, ma chi è primo con quelle parole raccoglie circa 22 utenti al mese. Le parole più cercate sono "split screen": per ora stanno nella descrizione, si possono mettere nel nome. Per cambiarli: `brand` in `lib/config.js` e `appName` nei due file di `_locales`. Il pacchetto si rifiuta di costruirsi se non coincidono.

## 3. Gumroad (20 minuti)

1. Crea un account e un prodotto "Sash Pro" a $15.
2. Nella pagina "Content" del prodotto aggiungi il modulo delle chiavi di licenza (*Generate a unique license key per sale*). Aprendolo trovi il **product ID**.
3. Imposta i rimborsi a 14 giorni.
4. In `lib/config.js` compila `checkoutUrl`, `productId`, `sellerName`, `contactEmail`.

Finché quei campi sono vuoti l'estensione è in "accesso anticipato": tutto sbloccato, nessun prezzo, nessuna pagina di vendita sul sito e nessun permesso per Gumroad nel pacchetto. Pubblica così e accendi la vendita con un aggiornamento: chi l'aveva già tiene tutto gratis, i nuovi hanno la prova.

**Da chiedere al commercialista**: come dichiarare gli incassi di Gumroad e se serve la partita IVA. Gumroad versa l'IVA sulle vendite, non le tasse sul tuo reddito.

## 4. Il sito

**Fatto il 28 dicembre: [sash-extension.vercel.app](https://sash-extension.vercel.app).** Allo store serve `https://sash-extension.vercel.app/privacy.html`.

`npm run site` lo ricostruisce con prezzo, termini e contatto. Per ora ogni nuova versione va pubblicata a mano: per farlo succedere da solo a ogni modifica, su Vercel apri il progetto `sash-extension`, Settings, Environments, Production, e scegli il ramo `ccr-6e14a79e-vomjk0`.

Il tuo Vercel è sul piano gratuito, che secondo [i termini](https://vercel.com/legal/terms) è per uso personale o non commerciale. Finché Sash è gratis e sul sito non c'è niente in vendita ci sta dentro. Quando accendi la vendita serve il piano a pagamento oppure un altro hosting: si sposta la cartella e si cambia `siteUrl`.

## 5. Chrome Web Store ($5, una volta)

`npm test && npm run kit`, poi apri `dist/negozio/guida.html`: una prova con i tuoi siti, poi dieci passi nell'ordine del pannello di Google, con ogni testo pronto da copiare e i file da caricare nella stessa cartella.

Solo tu puoi: aprire l'account (meglio uno nuovo, perché l'indirizzo non si cambia più), pagare i 5 dollari, scegliere il nome pubblico e l'email pubblica, dichiarare se sei un professionista, inviare.

Quando è approvata, metti l'indirizzo in `storeUrl` e ricostruisci il sito.

**Gli altri browser non chiedono altro lavoro.** Edge, Brave, Opera e Vivaldi prendono le estensioni dal Chrome Web Store, e il pacchetto è lo stesso. Microsoft ha anche un suo store, dove [registrarsi è gratis](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account): è un secondo posto dove farsi trovare, o il primo se non vuoi spendere i 5 dollari.

**Le regole di Google che hanno cambiato il prodotto** (lette il 28 dicembre 2026 su developer.chrome.com, sezione Chrome Web Store):

- [Consenso](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq): prima di usare i dati, l'estensione stessa deve dire quali e chiedere un sì, anche se restano sul computer. Ora lo fa la pagina di benvenuto. Se un giorno conserverà qualcosa di nuovo, alza `NOTICE` in `background/consent.js`: lo chiederà di nuovo a tutti.
- [Permessi](https://developer.chrome.com/docs/webstore/program-policies/permissions): solo quelli usati. `windows` non faceva niente ed è stato tolto.
- [Immagini](https://developer.chrome.com/docs/webstore/images): icona con 16 pixel trasparenti intorno; le due copertine non si possono tradurre, quindi hanno solo il nome.

## 6. Prova l'acquisto prima degli altri

Dal tuo account Gumroad apri la pagina del prodotto e fai un acquisto di prova. Copia la chiave, incollala in Sash (sezione Schermi, "Ho una chiave") e controlla che Pro si attivi. L'ho provato contro una copia locale di Gumroad, mai contro quello vero.
