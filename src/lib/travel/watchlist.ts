// Watchlist viaggi — voli e hotel da tenere d'occhio.
//
import { buildAskThaliaMessage } from '@/lib/agents/askThalia';// REGOLA D'ORO: mai inventare prezzi live. L'app e l'edge function NON
// hanno una fonte prezzi gratuita (niente API key, niente scraping):
// in questo modulo non esiste NESSUN prezzo di default, NESSUN prezzo
// casuale e NESSUN prezzo di esempio. Un prezzo compare solo se è stato
// verificato da Thalia fuori app e registrato esplicitamente con
// recordVerifiedPrice (prezzo + data + fonte obbligatori). Finché un
// viaggio non ha un prezzo verificato, lastCheckedPrice resta undefined
// e la UI mostra "mai verificato", mai un numero.

export type WatchedKind = 'flight' | 'hotel';

export interface WatchedTrip {
  id: string;
  kind: WatchedKind;
  origin: string;
  destination: string;
  /** Data di partenza, YYYY-MM-DD. */
  departDate: string;
  /** Data di ritorno (voli) o di check-out (hotel), YYYY-MM-DD. */
  returnDate?: string;
  /** Soglia di avviso in euro: alert quando il prezzo VERIFICATO scende a o sotto questa soglia. */
  targetPrice?: number;
  /** Ultimo prezzo VERIFICATO da Thalia. Undefined = mai verificato: mai mostrare un numero al suo posto. */
  lastCheckedPrice?: number;
  /** Data della verifica, YYYY-MM-DD. Obbligatoria insieme a prezzo e fonte. */
  lastCheckedAt?: string;
  /** Fonte della verifica (es. "Google Flights, verificato da Thalia"). Obbligatoria insieme a prezzo e data. */
  lastCheckedSource?: string;
  notes?: string;
}

/** Dati per creare un viaggio: solo ciò che inserisce Giuliano. Nessun prezzo qui. */
export interface NewWatchedTrip {
  kind: WatchedKind;
  origin: string;
  destination: string;
  departDate: string;
  returnDate?: string;
  targetPrice?: number;
  notes?: string;
}

/** Prezzo verificato da registrare: tutti e tre i campi sono OBBLIGATORI. */
export interface VerifiedPrice {
  price: number;
  /** Data della verifica, YYYY-MM-DD. */
  checkedAt: string;
  /** Fonte della verifica (es. "Google Flights"). */
  source: string;
}

/** Chiave localStorage della watchlist. */
export const WATCHLIST_KEY = 'nova-watchlist';

/** Un prezzo verificato è "vecchio" dopo questo numero di giorni: da riverificare. */
export const STALE_AFTER_DAYS = 3;

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `trip-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Errore di validazione per un nuovo viaggio (null = valido). */
export function validateNewTrip(input: NewWatchedTrip): string | null {
  if (!input.origin.trim()) return 'Inserisci la città di partenza.';
  if (!input.destination.trim()) return 'Inserisci la destinazione.';
  if (!isValidDate(input.departDate)) return 'Inserisci una data di partenza valida.';
  if (input.returnDate && !isValidDate(input.returnDate)) return 'Inserisci una data di ritorno valida.';
  if (input.returnDate && input.returnDate < input.departDate) {
    return 'La data di ritorno non può essere prima della partenza.';
  }
  if (input.targetPrice !== undefined && !(Number.isFinite(input.targetPrice) && input.targetPrice > 0)) {
    return 'La soglia di prezzo deve essere un numero maggiore di zero.';
  }
  return null;
}

/** Crea un viaggio da salvare. Non imposta MAI lastCheckedPrice/At/Source: mai verificato finché Thalia non verifica. */
export function createWatchedTrip(input: NewWatchedTrip): WatchedTrip {
  const error = validateNewTrip(input);
  if (error) throw new Error(error);
  return {
    id: makeId(),
    kind: input.kind,
    origin: input.origin.trim(),
    destination: input.destination.trim(),
    departDate: input.departDate,
    ...(input.returnDate ? { returnDate: input.returnDate } : {}),
    ...(input.targetPrice !== undefined ? { targetPrice: input.targetPrice } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    // lastCheckedPrice / lastCheckedAt / lastCheckedSource: assenti di proposito.
  };
}

export function addWatchedTrip(list: WatchedTrip[], input: NewWatchedTrip): WatchedTrip[] {
  return [...list, createWatchedTrip(input)];
}

export function removeWatchedTrip(list: WatchedTrip[], id: string): WatchedTrip[] {
  return list.filter((t) => t.id !== id);
}

export interface WatchedTripPatch {
  origin?: string;
  destination?: string;
  departDate?: string;
  returnDate?: string;
  /** null = toglie la soglia. */
  targetPrice?: number | null;
  notes?: string;
}

/** Aggiorna un viaggio. I campi lastChecked* NON sono modificabili qui:
 *  l'unica via per registrarli è recordVerifiedPrice. */
export function updateWatchedTrip(list: WatchedTrip[], id: string, patch: WatchedTripPatch): WatchedTrip[] {
  return list.map((t) => {
    if (t.id !== id) return t;
    const next: WatchedTrip = {
      ...t,
      ...(patch.origin !== undefined ? { origin: patch.origin.trim() } : {}),
      ...(patch.destination !== undefined ? { destination: patch.destination.trim() } : {}),
      ...(patch.departDate !== undefined ? { departDate: patch.departDate } : {}),
      ...(patch.returnDate !== undefined ? { returnDate: patch.returnDate || undefined } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes.trim() || undefined } : {}),
    };
    if (patch.targetPrice !== undefined) {
      if (patch.targetPrice === null) delete next.targetPrice;
      else next.targetPrice = patch.targetPrice;
    }
    return next;
  });
}

/** Alert SOLO se esistono sia un prezzo verificato sia una soglia, e il
 *  prezzo verificato è a o sotto la soglia. Senza prezzo verificato:
 *  mai alert, mai un numero inventato. */
export function isAlert(trip: WatchedTrip): boolean {
  return (
    trip.targetPrice !== undefined &&
    trip.lastCheckedPrice !== undefined &&
    trip.lastCheckedPrice <= trip.targetPrice
  );
}

/** Il viaggio va riverificato se non è mai stato verificato, oppure se
 *  l'ultima verifica è più vecchia di STALE_AFTER_DAYS giorni. */
export function dueForCheck(trip: WatchedTrip, now: Date = new Date()): boolean {
  if (!trip.lastCheckedAt) return true;
  const checked = new Date(`${trip.lastCheckedAt}T00:00:00Z`);
  if (Number.isNaN(checked.getTime())) return true;
  const ageMs = now.getTime() - checked.getTime();
  return ageMs >= STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

/** Formatta una data YYYY-MM-DD in italiano corto ("11 dic"). */
export function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Messaggio pronto da mandare in chat a Thalia per il controllo live.
 *  Il controllo vero lo fa Thalia col browser fuori app: questo testo
 *  chiede solo la verifica, non contiene nessun prezzo. */
export function buildCheckRequestMessage(trip: WatchedTrip): string {
  const dates = trip.returnDate
    ? `${formatShortDate(trip.departDate)}–${formatShortDate(trip.returnDate)}`
    : formatShortDate(trip.departDate);
  const threshold = trip.targetPrice !== undefined ? `(soglia ${trip.targetPrice} €)` : undefined;
  if (trip.kind === 'hotel') {
    return buildAskThaliaMessage(`controlla i prezzi degli hotel a ${trip.destination} dal ${dates}`, threshold);
  }
  return buildAskThaliaMessage(`controlla i prezzi per ${trip.origin}→${trip.destination} ${dates}`, threshold);
}

/** Errore di validazione per un prezzo verificato (null = valido).
 *  Prezzo, data e fonte sono tutti obbligatori: senza uno di essi il
 *  prezzo NON viene registrato. */
export function validateVerifiedPrice(input: VerifiedPrice): string | null {
  if (!Number.isFinite(input.price) || input.price <= 0) {
    return 'Inserisci un prezzo verificato maggiore di zero.';
  }
  if (!isValidDate(input.checkedAt)) {
    return 'Inserisci la data della verifica (quando Thalia ha controllato il prezzo).';
  }
  if (!input.source.trim()) {
    return 'Inserisci la fonte della verifica (es. Google Flights).';
  }
  return null;
}

/** Registra un prezzo verificato su un viaggio. Lancia un Error se
 *  prezzo, data o fonte mancano o non sono validi: niente registrazioni
 *  incomplete, niente default. */
export function recordVerifiedPrice(trip: WatchedTrip, verified: VerifiedPrice): WatchedTrip {
  const error = validateVerifiedPrice(verified);
  if (error) throw new Error(error);
  return {
    ...trip,
    lastCheckedPrice: verified.price,
    lastCheckedAt: verified.checkedAt,
    lastCheckedSource: verified.source.trim(),
  };
}

/* ── Persistenza (localStorage) ── */

function isWatchedTrip(value: unknown): value is WatchedTrip {
  if (typeof value !== 'object' || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    (t.kind === 'flight' || t.kind === 'hotel') &&
    typeof t.origin === 'string' &&
    typeof t.destination === 'string' &&
    typeof t.departDate === 'string' &&
    isValidDate(t.departDate)
  );
}

/** Legge la watchlist da localStorage. Voci malformate scartate, mai eccezioni. */
export function loadWatchlist(): WatchedTrip[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isWatchedTrip);
  } catch {
    return [];
  }
}

/** Salva la watchlist in localStorage. */
export function saveWatchlist(list: WatchedTrip[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
}
