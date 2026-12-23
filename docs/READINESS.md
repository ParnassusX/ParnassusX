# È pronta? Verdetto del 23 dicembre 2026

**In una riga.** Ora c'è qualcosa da vendere e il codice per venderlo. Mancano una prova dal vivo su Windows e macOS, e quattro campi che può riempire solo il proprietario. La lista è in [LAUNCH.md](LAUNCH.md).

**[MISURATO]** provato in Chrome 159 vero, su Linux, con monitor simulati. **[NON SO]** non verificato.

| Domanda | Verdetto | Perché |
|---|---|---|
| Interessante? | **Sì, per chi stacca e riattacca il portatile ogni giorno** | Risolve da sola un fastidio quotidiano. Per chi ha un solo schermo resta un gestore di layout, e ce ne sono altri. |
| Funziona? | **Sì, dove è stata provata** | Monitor staccato e ricollegato: ogni finestra torna al pixel, anche dopo un riavvio di Chrome. Con schermi a ingrandimento diverso (200% e 150%) entro 2 pixel. [MISURATO] |
| Facile? | **Sì** | Non c'è nulla da configurare e la prima applicazione non fa più domande. |
| Sicura per il lavoro? | **Sì** | Applicare un layout non chiude e non ricarica nulla; ciò che scrivevi resta. Tutto si annulla. [MISURATO] |
| Vendibile? | **Sì, a configurazione fatta** | Prova, scadenza, acquisto e chiave provati contro una copia locale di Gumroad. [MISURATO] Mai contro quello vero. |
| Si venderà? | **[NON SO]** | Per lo stesso problema la gente paga app per computer. Nessuno ha ancora dimostrato che pagherebbe un'estensione. |

## Cosa è cambiato da ottobre

Il verdetto di ottobre era "solido, ma niente da vendere". Da allora:

- **La funzione che si paga**: memoria per insieme di schermi, con rientro automatico.
- **Layout sul posto**: prima chiudeva e riapriva le finestre, ora sposta quelle aperte.
- **Split View** salvata e ripristinata, dove Chrome lo permette.
- **Licenza a pagamento unico**, spenta finché non è configurata.
- **Nome, prezzo, termini, rimborsi, informativa, pacchetto per lo store.**

Corretti strada facendo: l'ordine "ultimo usato" non funzionava nell'interfaccia; le finestre in incognito potevano finire in un layout; un secondo clic su Applica cancellava la possibilità di annullare; una presentazione a schermo intero sarebbe stata interrotta collegando un proiettore.

## Cosa non è stato provato

1. **Windows e macOS veri.** Spostano le finestre con tempi loro. I controlli sono ripetuti per 2,5 secondi proprio per questo, ma solo una prova dal vivo dice se bastano.
2. **App web installate** (PWA). Provata una finestra dello stesso tipo, che torna al suo posto; non un'app installata davvero.
3. **Gumroad vero**: chiave reale, acquisto reale.
4. **Altri browser** basati su Chrome. In teoria funziona, in pratica nessuno ha guardato.

## Limiti che restano

- Sposta solo le finestre del browser, non quelle degli altri programmi.
- Due scrivanie con monitor identici nella stessa posizione sono, per Sash, la stessa scrivania.
- Non salva i gruppi di tab dentro un layout.
