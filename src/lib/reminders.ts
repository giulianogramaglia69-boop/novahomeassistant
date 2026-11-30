// Logica pura delle scadenze dei promemoria + fallback locale.
// ---------------------------------------------------------------------------
// NOTA PUSH — le notifiche push web vere NON sono implementate qui: servono
// chiavi VAPID (server) che non abbiamo. L'avviso in-app per i promemoria in
// scadenza è il banner "Oggi" in HomeSummary (buildHomeSummary): nessun
// service worker finto, nessuna push finta.
// ---------------------------------------------------------------------------
// NOTA PERSISTENZA — la colonna `due_date` su nova_reminders esiste solo dopo
// che la migration 20261130180000 è stata applicata sul database Supabase
// (da Lovable o dalla dashboard Supabase: la sync GitHub da sola NON applica
// le migration). Finché la colonna non c'è, la scadenza vive SOLO in
// localStorage (fallback qui sotto) e funziona lo stesso in-app; la scrittura
// su Supabase riprova senza la colonna per non rompere l'inserimento.

export type ReminderDueStatus = 'none' | 'upcoming' | 'dueToday' | 'overdue';

const FALLBACK_PREFIX = 'nova_reminder_due_';

function fallbackKey(id: string): string {
  return `${FALLBACK_PREFIX}${id}`;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/**
 * Stato della scadenza rispetto a `now` (default: adesso).
 * - 'none': nessuna scadenza impostata (o data non valida)
 * - 'overdue': scadenza già passata
 * - 'dueToday': scade oggi (stesso giorno locale, ora futura o passata? no:
 *   se l'ora è passata è 'overdue'; 'dueToday' = oggi ma ora ancora futura)
 * - 'upcoming': scade in un giorno futuro
 */
export function getDueStatus(dueDate: string | null | undefined, now: Date = new Date()): ReminderDueStatus {
  if (!dueDate) return 'none';
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return 'none';
  if (due.getTime() < now.getTime()) return 'overdue';
  if (sameLocalDay(due, now)) return 'dueToday';
  return 'upcoming';
}

/** "oggi alle 18:30" / "domani alle 09:00" / "ven 5 dic, 09:00" / "scaduto ieri alle 18:30". */
export function formatDueDate(dueDate: string | null | undefined, now: Date = new Date()): string {
  if (!dueDate) return '';
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return '';
  const time = due.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const status = getDueStatus(dueDate, now);
  if (sameLocalDay(due, now)) return status === 'overdue' ? `scaduto oggi alle ${time}` : `oggi alle ${time}`;
  if (sameLocalDay(due, tomorrow)) return `domani alle ${time}`;
  if (sameLocalDay(due, yesterday)) return `scaduto ieri alle ${time}`;
  const date = due.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
  return status === 'overdue' ? `scaduto ${date} alle ${time}` : `${date} alle ${time}`;
}

/**
 * Compone un ISO locale da un campo data (YYYY-MM-DD) e un campo ora (HH:MM).
 * Ora vuota → 09:00. Data vuota o non valida → null.
 * Il parse è locale (mai UTC): new Date(y, m-1, d, h, min).
 */
export function parseDueInput(dateStr: string, timeStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const tm = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  const hh = tm ? Number(tm[1]) : 9;
  const mm = tm ? Number(tm[2]) : 0;
  const due = new Date(Number(y), Number(mo) - 1, Number(d), hh, mm, 0, 0);
  if (Number.isNaN(due.getTime())) return null;
  return due.toISOString();
}

/** Scadenza ISO (YYYY-MM-DD) da un valore ISO completo, per il campo <input type="date">. */
export function dueDateToInputValue(dueDate: string | null | undefined): string {
  if (!dueDate) return '';
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Ora (HH:MM) da un valore ISO completo, per il campo <input type="time">. */
export function dueTimeToInputValue(dueDate: string | null | undefined): string {
  if (!dueDate) return '';
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ─── Fallback localStorage (colonna due_date assente sul DB) ───────────────

export function loadDueDateFallback(id: string): string | null {
  try {
    return localStorage.getItem(fallbackKey(id));
  } catch {
    return null;
  }
}

export function saveDueDateFallback(id: string, dueDate: string | null): void {
  try {
    if (dueDate) localStorage.setItem(fallbackKey(id), dueDate);
    else localStorage.removeItem(fallbackKey(id));
  } catch {
    /* storage non disponibile: la scadenza resta solo in memoria */
  }
}

export function removeDueDateFallback(id: string): void {
  try {
    localStorage.removeItem(fallbackKey(id));
  } catch {
    /* niente da fare */
  }
}

// ─── Fallback localStorage (colonna completed_at assente sul DB) ────────
// Stesso schema del fallback due_date: la colonna completed_at esiste solo
// dopo la migration 20261130180000; finché non è applicata, il momento del
// completamento vive SOLO in localStorage (chiave nova_reminder_done_<id>)
// e funziona lo stesso in-app. Niente retry: toggleDone scrive sempre il
// flag done sul DB e il completedAt nel fallback; alla lettura il DB ha
// priorità se la colonna esiste e non è vuota.

const COMPLETED_FALLBACK_PREFIX = 'nova_reminder_done_';

function completedFallbackKey(id: string): string {
  return `${COMPLETED_FALLBACK_PREFIX}${id}`;
}

export function loadCompletedAtFallback(id: string): string | null {
  try {
    return localStorage.getItem(completedFallbackKey(id));
  } catch {
    return null;
  }
}

export function saveCompletedAtFallback(id: string, completedAt: string | null): void {
  try {
    if (completedAt) localStorage.setItem(completedFallbackKey(id), completedAt);
    else localStorage.removeItem(completedFallbackKey(id));
  } catch {
    /* storage non disponibile: il completamento resta solo in memoria */
  }
}

export function removeCompletedAtFallback(id: string): void {
  try {
    localStorage.removeItem(completedFallbackKey(id));
  } catch {
    /* niente da fare */
  }
}

