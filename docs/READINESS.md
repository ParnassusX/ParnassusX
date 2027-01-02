# È pronta? Verdetto del 2 gennaio 2027

**In una riga.** Funziona su un PC Windows 11 vero, e serve in due casi: **Chrome chiuso su una postazione e riaperto su un'altra**, e **finestre che Chrome non riapre**. Finché Chrome resta aperto, Windows 11 fa già da solo la parte principale.

## La misura

Portatile con Windows 11 (schermo al 125%) e un monitor esterno sopra (100%), Chrome 159, 23 dicembre. Il monitor è stato spento e riacceso via software, otto volte in due giri. "A posto" vuol dire stessa posizione, dimensione e stato.

| | Windows da solo | Con Sash |
|---|---|---|
| Il monitor torna, Chrome sempre aperto | 3 su 3 | 3 su 3, senza che Sash debba muovere nulla |
| Lo si stacca di nuovo: il portatile è come lasciato | 2 su 2 | 2 su 2 |
| Chrome riavviato nel frattempo, poi il monitor torna | **0 su 3** | **3 su 3** |
| Chrome chiuso sul portatile, riaperto alla scrivania | **0 su 3** | **3 su 3** |

Chi spegne e riaccende **alla stessa scrivania** con Chrome impostato per riaprire non vede differenze: Chrome rimette ogni finestra dove l'aveva lasciata.

## Le finestre che Chrome non riapre

Aggiunto il 2 gennaio. Chrome riapre tutto solo se è impostato per farlo, e di finestre chiuse una alla volta con la X riapre solo l'ultima. In più, su un computer lento, ogni tanto ne dimentica una da solo: sulle macchine di GitHub è successo 22 volte in 144 riavvii, e il suo file di sessione mostra che non l'aveva scritta.

Ma Chrome tiene anche un elenco delle finestre chiuse, che resta dopo il riavvio. Sash si accorge di quante ne mancano e le riapre da lì: con le loro schede, una volta sola ciascuna, al posto che hanno su quegli schermi. Con un clic, o da sola a ogni avvio. Chiede un permesso in più, facoltativo, e lo restituisce se spegni la funzione.

| Provato in Chrome vero | Esito |
|---|---|
| Cinque finestre, quattro chiuse una alla volta: un clic | tornano tutte, a posto, con le loro schede |
| La volta dopo, da sola, con un solo schermo; poi si collega il monitor | tutte, e ognuna va al suo posto sul monitor |
| Chrome non impostato per riaprire | tornano lo stesso |
| 48 riavvii su macchine lente, in cui Chrome ne ha dimenticata una 9 volte | recuperata 9 volte su 9, sulla pagina giusta |
| Finestre chiuse apposta prima di finire, o in un'altra sessione | restano chiuse |
| Con un layout automatico | nessun doppione |
| La domanda vera di Chrome, con un sì dato da tastiera | funziona subito |
| Chrome 123, il più vecchio accettato | 14 su 14 |

La misura è della versione 0.9; la 0.10 è stata provata sulle macchine di GitHub, non ancora su questo PC. Per rifarla: `node tools/live-check.js unplug`.

## Gli altri browser, e più di uno insieme

Aggiunto il 2 gennaio. I browser veri, ognuno scaricato da chi lo fa, sulle macchine di GitHub, con uno schermo solo. In ciascuno: finestre aperte dove si chiede e rimesse a posto, un layout aperto, annullato e richiamato da fuori con il suo indirizzo, il pannello, le finestre chiuse una alla volta che tornano dopo un riavvio e, su Windows, Sash Programs che risponde.

| Browser | Windows | Linux |
|---|---|---|
| Chrome | sì | sì, tutti i percorsi |
| Edge | sì | sì, più i percorsi a uno schermo |
| Brave | sì | sì, più i percorsi a uno schermo |
| Opera | sì | non provato: su quelle macchine si chiude da solo appena aperto |
| Vivaldi | sì, ma 2 volte su circa 15 al riavvio ha dimenticato una pagina da solo | sì |
| Ognuno insieme a Chrome, sullo stesso schermo | sì | sì |
| Safari, Firefox | no | no |

- **Due browser, o due profili.** Un'estensione vede solo le finestre del suo browser e del suo profilo: si installa Sash in ognuno, e ciascuna pensa alle sue.
- **Un clic per tutti, su Windows.** Con Sash Programs un layout può anche avviare gli altri. Provati quattro profili insieme, due di Chrome e due di Edge: chiusi tutti, un comando li riapre in dieci secondi, ognuno con il suo profilo e nel suo angolo. Nell'elenco si chiamano "Work - Chrome", "Private - Edge". Sash Programs non è ancora pubblicato.
- **Opera** non stringe una finestra sotto i 676 pixel, Chrome sotto i 500: su uno schermo piccolo Sash propone metà e quarti, non terzi.
- **Safari e Firefox no.** Secondo [Mozilla](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Browser_support_for_JavaScript_APIs) lì un'estensione non viene avvisata quando una finestra si sposta (`windows.onBoundsChanged`) e non sa quali schermi ci sono (`system.display`). Sash è fatta di queste due cose.

**Provando Vivaldi è uscito un difetto che avevano tutti, Chrome compreso.** Su un computer lento, se all'avvio il browser impiega più di mezzo secondo a elencare le sue finestre, Sash scambiava l'avvio per normale lavoro e non si accorgeva di quelle mancanti. Riprodotto, corretto, e ora è una prova fissa (`tests/e2e-reopen.js`).

## Cosa ha trovato la squadra del 29 dicembre

Quindici agenti: nove a cercare, sei a smentire i primi. Due hanno letto il codice per romperlo, uno facendo il cliente. **Ventisei casi ripetuti in Chrome vero prima di correggerli**, tutti in `tests/e2e-baddays.js`. I più seri:

| Cosa succedeva | Ora |
|---|---|
| Una scorciatoia con "chiudi le altre" chiudeva anche la finestra in cui stavi scrivendo | Resta. E non chiude nemmeno quelle con file o pagine che Annulla non potrebbe riaprire |
| Se Chrome non era impostato per riaprire le finestre, Sash taceva | Lo dice sull'icona, nel popup e, la prima volta, in una pagina |
| Con un layout automatico il proiettore toglieva la presentazione dallo schermo intero | Il layout aspetta un clic |
| La posta e il calendario di Outlook contavano come una pagina sola e si scambiavano di posto | Sono due |
| Se nella notte scadeva l'accesso, il sito mandava alla pagina di login e la finestra non veniva riconosciuta | La riconosce dal posto in cui era |
| Dopo un arresto anomalo, "Ripristina" rimetteva le finestre ma Sash le ignorava | Le rimette a posto |
| Un modello della Libreria si prendeva la finestra con 40 schede e la schiacciava | Quella resta, le pagine del layout vanno in una finestra loro |
| Salvando, le finestre ridotte a icona restavano fuori in silenzio | Si vede cosa viene salvato e si sceglie |
| "Ogni mattina WhatsApp, Slack e Claude" non veniva capito | Capito, e propone di aprirlo automaticamente |

**La lezione, di nuovo:** dodici di questi casi erano nelle mie correzioni del giorno prima o le correzioni non li coprivano. Li ha trovati chi aveva il compito di non credermi.

## Cosa è stato provato, e dove

| Prova | Dove | Esito |
|---|---|---|
| Logica | ovunque, a ogni modifica | 206 su 206 |
| Tutti i percorsi in Chrome vero, con monitor simulati | GitHub, Linux | vedi l'ultima esecuzione in Actions |
| Consenso, siti lenti, layout, interfaccia, Chrome chiuso e riaperto, otto finestre all'avvio in 5,5 secondi | GitHub, Windows vero | tutte riuscite |
| Tasti veri: barra degli indirizzi, riga di comando, Ctrl+Maiusc+T, permesso di Chrome | GitHub, Linux con uno schermo | 18 su 18 |
| Altri programmi: Blocco note con il suo file, una cartella, quattro profili di due browser, un'app del Microsoft Store | GitHub, Windows vero | 32 su 32. Sul PC Windows 11 parte e vede i due schermi, non è installato |
| Il comando per aprire un layout da un collegamento, da un file .bat, da un assistente | GitHub, Windows vero | 2 su 2 |
| I 110 indirizzi dei layout pronti, sui siti veri senza accesso: applicati due volte, monitor staccato e riattaccato, Annulla | GitHub, Linux | 57 su 57, niente aperto due volte |
| Rimettere a posto le finestre con un monitor vero | PC Windows 11 | 11 su 11, versione 0.9 |

Prima ancora: pacchetto identico due volte, centomila backup ostili respinti, consenso e aggiornamenti con pacchetti firmati, Chrome 123, 153 e 159, zero problemi di accessibilità sul sito, nessun segreto nella storia del repository.

## Tre modi di lavorare

| Chi | Cosa succede | Esito |
|---|---|---|
| Chi segue i mercati con 8 finestrelle | Le salva una volta. La mattina parte Chrome e si aprono tutte al loro posto, senza un clic | Sì, anche sul PC Windows 11 |
| Chi tiene aperti posta, WhatsApp, Slack e Claude Code | Lo stesso, come pagine web, o scrivendolo a parole | Sì |
| Chi usa due browser, o due profili | Va installata in ognuno | Sì, [provati insieme](#gli-altri-browser-e-più-di-uno-insieme) |
| Chi vuole aprire anche i programmi del PC | Serve un piccolo programma per Windows, già scritto | **Funziona, non è pubblicato**: senza una firma Windows avvisa di non fidarsi |

## Il verdetto

| Domanda | Risposta | Perché |
|---|---|---|
| Interessante? | **Per chi cambia postazione spegnendo il computer**, e per chi vuole dividere lo schermo con un clic | Per chi non chiude mai Chrome su Windows 11 aggiunge poco, oltre ai layout |
| Funziona? | **Sì** | Le prove qui sopra |
| Sicura per il lavoro? | **Sì, con due limiti detti chiaramente** | Applicare un layout non chiude e non ricarica niente. Se scegli di chiudere le altre, Annulla riapre le pagine ma non quello che ci avevi scritto |
| Unica? | **Non del tutto** | Una concorrente di due settimane promette la stessa cosa, gratis ([confronto](MONETIZATION.md)) |
| Si venderà? | **Per ora no** | [I conti](MONETIZATION.md) |
| Pronta da pubblicare? | **Dopo un giorno d'uso con i tuoi siti** | Con il tuo account la prova la puoi fare solo tu |

## Cosa non sappiamo ancora

1. **La 0.10 sul tuo PC**, con il monitor vero e i tuoi account.
2. **macOS e Windows 10.** Mai provati: né cosa fanno da soli, né cosa fa Sash. Gli altri browser sono stati provati con uno schermo solo.
3. **I concorrenti fianco a fianco.** Li abbiamo letti, non usati.
4. **Discord, WhatsApp e Teams** come programmi del PC: provati programmi dello stesso tipo, non loro.
5. **Gumroad vero**: chiave reale, acquisto reale. Non serve finché è gratis.

## Limiti

- Con "Continua dal punto in cui avevi interrotto" le finestre le riapre Chrome, e restano anche gli accessi ai siti. È ancora la strada migliore: quando riapre Sash, qualche sito può chiedere di nuovo la password.
- Le finestre compatte e le app web installate non si riaprono così: le compatte tornano con un layout automatico.
- L'estensione da sola sposta solo le finestre del browser.
- Due postazioni con schermi della stessa misura nello stesso punto si distinguono solo se il sistema dice il nome del monitor. Su Windows spesso non lo dice.
- I gruppi di schede in un layout non si conservano, solo le loro schede.
- Con più profili dello stesso browser, un link o un comando apre il layout nel profilo usato per ultimo.
- Su Linux serve X11: con Wayland Chrome non dice dove sono le sue finestre.
