// Sleep timer TV — spegne la TV Samsung dopo N minuti.
//
// Logica PURA (nessun fetch, nessun side effect): il conto alla rovescia
// e l'invio dell'azione vivono in TvRemote (src/components/nova/TvRemote.tsx).
//
// REGOLE:
// - Accetta 5–180 minuti; fuori range → null (niente timer).
// - La conferma è l'impostazione stessa del timer: chi lo imposta (pulsante
//   o voce) ha chiesto esplicitamente lo spegnimento, quindi allo scadere
//   NON si chiede conferma. Vedi TvRemote: invia
//   bridge.sendAction('samsung-tv', 'power', { want: 'off' }).
// - Funziona SOLO ad app aperta (e con la scheda Casa aperta, perché è lì
//   che vive TvRemote): a app chiusa non scatta NULLA — niente background
//   execution. È documentato anche nella UI del telecomando.
// - NON riusa useTimers: quelli sono timer generici con suono di fine,
//   lo sleep deve invece spegnere la TV.

/** Minuti minimi/massimi accettati per lo sleep timer. */
export const SLEEP_TIMER_MIN_MINUTES = 5;
export const SLEEP_TIMER_MAX_MINUTES = 180;

/** Preset dei pulsanti nel telecomando. */
export const SLEEP_TIMER_PRESETS = [15, 30, 60] as const;

/** Nome dell'evento window con cui la chat (Index) chiede a TvRemote di
 *  avviare uno sleep timer impostato a voce. TvRemote è in ascolto; il
 *  pattern è lo stesso di 'nova-agent-action' / 'nova-web-go' già usati
 *  nel progetto. Detail: SleepTimerRequest. */
export const SLEEP_TIMER_EVENT = 'nova-sleep-timer';

export interface SleepTimerRequest {
  minutes: number;
  /** Chi ha chiesto il timer: voce (chat) o pulsante (telecomando). */
  source: 'voice' | 'button';
}

/** Normalizza il testo: minuscole, toglie accenti e punteggiatura, collassa gli spazi. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(ehi nova|hey nova|ok nova|nova)\s+/, '');
}

const NUMBER_WORDS: Record<string, number> = {
  cinque: 5,
  dieci: 10,
  quindici: 15,
  venti: 20,
  venticinque: 25,
  trenta: 30,
  quarantacinque: 45,
  sessanta: 60,
  novanta: 90,
  centoventi: 120,
};

/**
 * Riconosce una richiesta di sleep timer in italiano.
 *   "spegni la tv tra 30 minuti" → { minutes: 30 }
 *   "timer tv 15 minuti"         → { minutes: 15 }
 *   "spegni tra un'ora"          → { minutes: 60 }
 *   "tra un'ora" / "tra 5 minuti" → { minutes: 60 } / { minutes: 5 }
 *     (forme nude ammesse: questa è la funzione pura, i test la
 *     chiamano anche senza contesto TV — il livello voce in
 *     voiceCommands.ts richiede invece il contesto tv/spegni, così un
 *     generico "metti un timer di 5 minuti" resta al timer generico/AI)
 *   "tra mezz'ora spegni la tv"  → { minutes: 30 }
 * Restituisce null se manca la durata ("spegni la tv"), se la durata è
 * fuori range 5–180 minuti, o se è un'accensione ritardata
 * ("accendi la tv tra 30 minuti" → null: non è uno sleep timer).
 */
export function parseSleepTimer(text: string): { minutes: number } | null {
  const t = normalize(text);
  if (!t) return null;
  // Accensione ritardata ≠ sleep timer.
  if (/\b(accendi|accendere)\b/.test(t)) return null;

  let minutes: number | null = null;

  // "un'ora e mezza" → 90 (prima delle altre forme con "ora").
  if (/\bun\s*ora\s*e\s*mezza\b/.test(t)) {
    minutes = 90;
  }
  // "tra 30 minuti" / "timer tv 15 minuti" / "spegni tra 5 minuti".
  if (minutes == null) {
    const m = t.match(/(\d+)\s*(minuti|minuto|min)\b/);
    if (m) minutes = Number(m[1]);
  }
  // "tra 2 ore" → 120.
  if (minutes == null) {
    const m = t.match(/(\d+)\s*(ore|ora)\b/);
    if (m) minutes = Number(m[1]) * 60;
  }
  // "mezz'ora" / "mezza ora" → 30.
  if (minutes == null && /\bmezz\s*ora\b/.test(t)) minutes = 30;
  // "un'ora" / "tra un ora" → 60.
  if (minutes == null && /\bun\s*ora\b/.test(t)) minutes = 60;
  // Numeri in lettere: "tra trenta minuti" → 30.
  if (minutes == null) {
    const words = Object.keys(NUMBER_WORDS).join('|');
    const m = t.match(new RegExp(`\\b(${words})\\s*(minuti|minuto|min)\\b`));
    if (m) minutes = NUMBER_WORDS[m[1]];
  }

  if (minutes == null) return null;
  if (minutes < SLEEP_TIMER_MIN_MINUTES || minutes > SLEEP_TIMER_MAX_MINUTES) return null;
  return { minutes };
}

/** Formatta i secondi restanti come "MM:SS" ("29:59", "01:00", "60:00"). */
export function formatCountdown(remainingSeconds: number): string {
  const s = Math.max(0, Math.floor(remainingSeconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
