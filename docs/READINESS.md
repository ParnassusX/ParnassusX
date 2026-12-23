# È pronta? Verdetto del 23 dicembre 2026, dopo la prova dal vivo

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

## Il verdetto

| Domanda | Risposta | Perché |
|---|---|---|
| Interessante? | **Per chi chiude il portatile la sera e lo riapre alla scrivania la mattina** | Lì Windows si arrende e Sash no. Per chi non chiude mai Chrome su Windows 11 aggiunge poco, oltre ai layout. |
| Funziona? | **Sì** | 11 finestre su 11 sul PC vero; 198 controlli in Chrome su monitor simulati, 107 test sulla logica. |
| Sicura per il lavoro? | **Sì** | Applicare un layout non chiude e non ricarica nulla. Tutto si annulla. |
| Vendibile? | **Tecnicamente sì** | Prova, scadenza, acquisto e chiave provati contro una copia locale di Gumroad, mai contro quello vero. |
| Si venderà? | **Meno di quanto stimavo prima della misura** | Il caso più comune è già coperto gratis da Windows 11. |

## Cosa non sappiamo ancora

1. **macOS e Windows 10.** Non provati: né cosa fanno da soli, né cosa fa Sash.
2. **Il cavo staccato a mano.** Per Windows è la stessa cosa che spegnerlo via software, ma nessuno l'ha guardato.
3. **App web installate** (PWA): provata solo una finestra dello stesso tipo, in simulazione.
4. **Gumroad vero**: chiave reale, acquisto reale.
5. **Altri browser** basati su Chrome.

## Limiti

- Le finestre le riapre Chrome, non Sash: va scelto "Continua dal punto in cui avevi interrotto" nelle impostazioni di avvio. La pagina di benvenuto lo dice e porta lì.
- Sposta solo le finestre del browser, non quelle degli altri programmi.
- Due scrivanie con monitor identici nella stessa posizione sono, per Sash, la stessa scrivania.
- Non salva i gruppi di tab dentro un layout.
