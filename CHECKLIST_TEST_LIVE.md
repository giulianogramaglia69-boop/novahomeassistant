# Checklist test live — Nova Home Hub (batch "migliora tutto")

Da fare DOPO push + pubblicazione, con Giuliano. I passi con 🔑 sono suoi
e bloccano i passi successivi che li usano.

## Pre-requisiti (di Giuliano, prima di tutto)

1. ✅ FATTA 30 nov 20:37 via Lovable (AI ha applicato lo SQL e verificato su information_schema: colonne `due_date` e `completed_at` su nova_reminders) — non serve più farla a mano. **Migration scadenza promemoria**: applicare
   `supabase/migrations/20261130180000_add_due_date_to_nova_reminders.sql`
   dalla dashboard Supabase → SQL Editor (oppure via Lovable).
   Senza di essa la scadenza funziona solo in localStorage su quel dispositivo.
2. 🔑 **Ponte in app**: Admin → Ponte Nova → URL tunnel Cloudflare
   (leggerlo con `cat ~/cloudflared/current-url.txt` sul tablet) + token
   (leggerlo con `cat ~/nova-bridge/token.txt` via SSH).
3. 🔑 **Pairing TV**: in Casa, premere un tasto del telecomando e confermare
   il pairing sullo schermo della TV (il token si salva sul tablet).

## Chat e organizzazione

4. Login famiglia → PIN → Home: banner "Oggi" visibile, dispositivi reali
   in "Dispositivi reali · Ponte Nova".
5. Chat: scrivere un messaggio semplice — la risposta deve essere firmata
   **Thalia** sotto la bolla.
6. Scrivere `@` nell'input: deve aprirsi il menu con tutti i bot
   (Thalia, Einstein, Chief Viaggi, Flight Agent, Hotel Agent, Casa Agent).
   Filtrare con `@Fl` → solo Flight Agent. Frecce + Invio e tap funzionano.
7. Barra dei bot sopra l'input: tap su Hotel Agent → inserisce
   `@Hotel Agent` nell'input. Tap su **＋ Crea bot** → compilare
   Nome / Cosa può fare / Cosa NON può fare / Divisione → il bot creato
   appare subito in barra, menu @ e router. (La rimozione di un bot
   creato è per ora solo via codice: `removeCustomBot`.)
8. Inoltro: scrivere `@Hotel Agent cercami un volo` → deve rispondere
   "Hotel Agent ha inoltrato a Flight Agent." e far rispondere Flight Agent.
9. Broadcast: `@tutti ciao` → una risposta firmata per bot, in parallelo.

## Piani, memoria, Casa

10. Piani multi-passo: chiedere "prepara la casa per la sera" → piano con
    progresso in chat; alla richiesta di accensione chiedere conferma
    prima di agire. Verificare che due piani di bot diversi vadano in
    parallelo (es. un piano di Flight Agent + uno di Casa Agent).
11. Handoff: a piano completato, Thalia pubblica in chat il riepilogo
    ("Flight Agent ha completato … Resta: …") una sola volta.
12. Casa Agent: `@Casa Agent com'è la casa` → stato dispositivi via ponte.
    `@Casa Agent accendi la TV` → NON deve accendere da solo: deve
    inoltrare a Thalia (che chiede conferma).
13. 🔑 Ponte/TV (serve il passo 2 e 3): da Casa premere un tasto del
    telecomando → TV risponde. In chat: "accendi la TV" → conferma in
    chat → TV si accende; poi volume e "apri YouTube sulla TV".

## Viaggi

14. Home → "Viaggi da tenere d'occhio": aggiungere Palermo → Roma,
    11–12 dic 2026, soglia 100 € → deve dire **"mai verificato"**,
    mai un prezzo.
15. "Chiedi a Thalia di controllare i prezzi" → il messaggio arriva in
    chat a Thalia; Thalia (fuori app, col browser) fa il controllo vero.
16. "Registra prezzo verificato" SOLO dopo un controllo vero, con prezzo +
    data + fonte: sotto soglia deve scattare l'avviso.

## Promemoria e mobile

17. Promemoria: crearne uno con data/ora → badge scadenza sulla riga;
    se scade oggi compare nel banner "Oggi" (dopo il passo 1, persistente
    sul DB; prima del passo 1, solo su quel dispositivo).
18. Da iPhone: menu @, barra bot scorrevole, input senza zoom al focus,
    D-pad TV usabile. Il microfono in chat è disabilitato con il
    suggerimento "usa il microfono della tastiera per dettare": dettare
    con la tastiera e verificare che il testo arrivi in chat.

## Già verificato senza Giuliano (codice, non live)

- Edge function: tool `bridge_action` e `create_plan`, marcatori
  `TOOL_ACTION:BRIDGE_ACTION:` emessi, system prompt Thalia chief of staff.
- Conferma power: bloccante per piano, coda FIFO tra bot diversi.
- Piani isolati per bot + handoff: 372 test verdi (vitest), build verde,
  tsc con il solo errore pre-esistente `useCalendar.ts:55`.
- Mai prezzi inventati: la watchlist non genera prezzi (test dedicato).
- Nessun segreto nel codice nuovo (grep pulito; unico IP in
  `src/lib/bridge.ts:69` è il default Tailscale pre-esistente, già
  pubblicato in precedenza).
