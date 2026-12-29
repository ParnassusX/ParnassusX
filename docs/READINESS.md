# È pronta? Verdetto del 28 dicembre 2026

**In una riga.** Funziona su un PC Windows 11 vero, e il motivo per usarla è più stretto di quello che credevo: **finché Chrome resta aperto, Windows 11 fa già da solo la parte principale.** Sash serve quando Chrome viene chiuso.

## La misura

Portatile con Windows 11 (schermo al 125%) e un monitor esterno sopra (100%), Chrome 159. Il monitor è stato spento e riacceso via software, otto volte in due giri. Tre finestre stavano sul monitor: una lasciata stare, una spostata sul portatile nel frattempo, una massimizzata. "A posto" vuol dire stessa posizione, dimensione e stato.

| | Windows da solo | Con Sash |
|---|---|---|
| Il monitor torna, Chrome sempre aperto | 3 su 3 | 3 su 3, senza che Sash debba muovere nulla |
| Lo si stacca di nuovo: il portatile è come lasciato | 2 su 2 | 2 su 2 |
| Chrome riavviato nel frattempo, poi il monitor torna | **0 su 3** | **3 su 3** |
| Chrome chiuso sul portatile, riaperto alla scrivania | **0 su 3** | **3 su 3** |

Al primo giro Sash ne sistemava solo 1 su 3 nel caso che conta: Windows 11 riduce a icona le finestre del monitor che sparisce, e l'estensione le lasciava lì credendo che lo avesse voluto l'utente. Corretto, e coperto da test. Per rifare la misura: `node tools/live-check.js unplug`.

## Altri due buchi, trovati e chiusi il 24 dicembre

Trovati dopo la misura sul PC. Tutti e due stavano proprio nel caso che conta, "ho chiuso Chrome". Il primo è stato riprovato anche sul PC Windows 11, il secondo solo su Linux.

1. **Chiudere le finestre non sempre chiude Chrome.** Su un Mac continua a girare; su Windows anche, se resta aperta un'app web. Quando lo riapri le finestre tornano, ma per Sash non era un avvio: le lasciava alla posizione del portatile e, peggio, **sovrascriveva il posto buono** alla scrivania. Ora vale come un avvio. Per riprovarlo senza toccare gli schermi: `node tools/live-check.js reopen`.
2. **Le app web installate** (posta, calendario, chat). Chrome non le riapre all'avvio: le apre l'utente, quando le altre finestre sono già a posto. Restavano dov'erano sul portatile. Ora vanno al loro posto quando si aprono, e due app sullo stesso sito non si confondono.

Nello stesso giro: con "Chiedimelo prima" e con "Non fare niente" una finestra ridotta a icona si spostava comunque quando la riaprivi. Ora rispetta la scelta.

## Tre modi di lavorare, provati il 28 dicembre

| Chi | Cosa succede | Esito |
|---|---|---|
| Chi segue i mercati con 8 finestrelle | Le salva una volta. La mattina dopo parte Chrome e si aprono tutte al loro posto, senza un clic | Sì, anche sul PC Windows 11: tutte e otto a posto 6,6 secondi dopo l'avvio. Sono finestre compatte: quelle normali lì non scendono sotto i 516 pixel, ne servivano 384 |
| Chi tiene aperti posta, WhatsApp, Slack e Claude Code | Lo stesso, come pagine web. "Inizio giornata" è già pronto nella Libreria | Sì |
| Chi usa due profili di Chrome | Va installata in tutti e due: ognuna rimette a posto solo le finestre del suo | Sì, provato con due profili aperti insieme |
| Chi vuole aprire anche i programmi del PC | Un'estensione non può farlo | **No**, e non potrà mai: serve un'app per il computer |

Accendere tutto insieme al PC: in Chrome per Windows c'è un interruttore, nella pagina "All'avvio" delle impostazioni.

## I siti veri, provati la sera del 28 dicembre

Fino ad allora i test usavano pagine che rispondono subito e non cambiano mai indirizzo. Una prova su Windows, più lento, ha fatto sospettare il resto. Con siti che si comportano come quelli veri sono usciti tre difetti seri, tutti e tre corretti:

| Cosa succedeva | Quando | Ora |
|---|---|---|
| Lo stesso sito si riapriva a ogni aggancio e a ogni avvio: dopo un'ora di prove c'erano 7 copie | Un layout collegato agli schermi, con Gmail, Slack, Todoist e simili, che cambiano indirizzo da soli | Ne resta una. Vale l'indirizzo a cui il sito porta, la pagina più interna, la finestra che il layout aveva già aperto |
| "Annulla" lasciava aperte quelle pagine e diceva che le avevi usate | Gli stessi siti | Le chiude |
| I tab nascosti restavano bianchi, senza indirizzo | Un layout con più di 10 pagine e siti che impiegano un attimo a rispondere, cioè quasi tutti | Ogni tab si mette a riposo solo quando ha la sua pagina e il suo titolo |

Il test che li tiene chiusi è `tests/e2e-sites.js`: siti lenti, che rimandano altrove o che non rispondono mai.

Poi i siti veri, dalle macchine di GitHub: gli otto layout pronti, 33 indirizzi tra cui Gmail, Calendar, WhatsApp, Slack, Claude e TradingView. Aperti, applicati una seconda volta, ricollegato il monitor, annullato: **24 controlli su 24** (`tools/check-real-sites.js`). Senza un account, quindi molti si fermano alla pagina di accesso.

**La lezione:** il mio "funziona" di prima valeva per pagine semplici. Con il tuo account la prova la puoi fare solo tu: usala un giorno prima di inviarla.

## I controlli prima di pubblicare

- **Regole dello store**, lette alla fonte il 28 dicembre. Hanno cambiato tre cose. Sash registrava appena installata: ora mostra cosa ricorda e aspetta un sì, e prima di quello non conserva e non sposta niente. Un permesso non serviva: tolto. Icona e copertine rifatte come le vuole Google.
- **Il consenso con pacchetti firmati**, installati e aggiornati da Chrome come fa lo store: chi non risponde non viene disturbato a ogni avvio, un aggiornamento normale non chiede niente, uno che conserva dati nuovi chiede di nuovo e nel frattempo si ferma.
- **Sicurezza.** Il browser stesso le impedisce di contattare qualunque server (finché non c'è niente in vendita). Centomila backup malformati o ostili respinti; hanno trovato due modi di rompere l'importazione, corretti. Codice nei titoli delle pagine, indirizzi pericolosi, ordini da un sito: respinti.
- **Segreti e dati personali**: nessuno, né nei file né nella storia del repository.
- **Versioni di Chrome**: 159, 153 e 123, la più vecchia dichiarata (su questa senza la simulazione dei monitor, che non ha).
- **Accessibilità**: zero problemi nelle pagine nuove dell'estensione (due lingue, chiaro e scuro), e si risponde anche con la sola tastiera.
- **Sito**: zero problemi di accessibilità in 20 combinazioni, 100 su 100 per velocità e buone pratiche, nessuno script e nessun cookie.
- **A ogni modifica**, su GitHub: test, pacchetto identico due volte, tutti i percorsi in un browser vero, e il sito online confrontato con quello approvato. Su un vero Windows: la pagina del consenso, i siti lenti e che cambiano indirizzo, i layout, l'interfaccia nelle due lingue, Chrome chiuso e riaperto, le otto finestre all'avvio. Lì c'è un solo schermo, quindi i monitor si provano su Linux, simulati, e sul PC.

## Il verdetto

| Domanda | Risposta | Perché |
|---|---|---|
| Interessante? | **Per chi chiude il portatile la sera e lo riapre alla scrivania la mattina** | Lì Windows si arrende e Sash no. Per chi non chiude mai Chrome su Windows 11 aggiunge poco, oltre ai layout. |
| Funziona? | **Sì** | 11 finestre su 11 sul PC vero; 280 controlli in Chrome su monitor simulati, 135 test sulla logica. |
| Sicura per il lavoro? | **Sì** | Applicare un layout non chiude e non ricarica nulla. Tutto si annulla. |
| Vendibile? | **Tecnicamente sì** | Prova, scadenza, acquisto e chiave provati contro una copia locale di Gumroad, mai contro quello vero. |
| Regge un aggiornamento? | **Sì** | Pacchetto firmato, installato e aggiornato da Chrome, anche passando da gratis a in vendita: restano layout e posizioni, e chi l'aveva già tiene tutto gratis. |
| Si venderà? | **Meno di quanto stimavo prima della misura** | Il caso più comune è già coperto gratis da Windows 11. |

## Cosa non sappiamo ancora

1. **macOS e Windows 10.** Non provati: né cosa fanno da soli, né cosa fa Sash.
2. **Il cavo staccato a mano.** Per Windows è la stessa cosa che spegnerlo via software, ma nessuno l'ha guardato.
3. **App web installate su Windows**: provate con un'app installata davvero, ma su Linux.
4. **Gumroad vero**: chiave reale, acquisto reale.
5. **Altri browser** basati su Chrome.

## Limiti

- Le finestre le riapre Chrome, non Sash: va scelto "Continua dal punto in cui avevi interrotto" nelle impostazioni di avvio. La pagina di benvenuto lo dice e porta lì.
- Sposta solo le finestre del browser, non quelle degli altri programmi.
- Due scrivanie con monitor identici nella stessa posizione sono, per Sash, la stessa scrivania.
- Non salva i gruppi di tab dentro un layout.
