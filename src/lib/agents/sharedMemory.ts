// Memoria di lavoro condivisa tra i bot di Nova Home Hub.
//
// Quando un bot completa un piano lascia qui una nota di handoff
// (cosa ha fatto, cosa resta): Thalia la legge e la annuncia in chat,
// e un altro bot può riprendere da dove il primo si è fermato.
// Solo localStorage, niente nuove tabelle Supabase: la memoria vive
// sul dispositivo, come i piani agente.

export interface HandoffNote {
  id: string;
  /** Slug del bot che ha lasciato la nota ('thalia', 'flight-agent', ...). */
  fromBot: string;
  /** Cosa doveva fare (di solito il titolo del piano). */
  task: string;
  /** Com'è andata, in breve (es. "3/3 passi riusciti"). */
  result: string;
  /** Cosa resta da fare (passi falliti, in linguaggio naturale). */
  remaining?: string[];
  createdAt: number;
}

/** Chiave localStorage della memoria condivisa. */
export const SHARED_MEMORY_KEY = 'nova-shared-memory';

/** Quante note tenere al massimo: le più vecchie vengono potate. */
export const MAX_HANDOFFS = 50;

export interface NewHandoff {
  fromBot: string;
  task: string;
  result: string;
  remaining?: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function storageAvailable(): boolean {
  return typeof localStorage !== 'undefined';
}

/** Valida una nota già parsata: null se malformata. */
function parseHandoffObject(data: unknown): HandoffNote | null {
  if (!isRecord(data)) return null;
  if (typeof data.id !== 'string' || !data.id.trim()) return null;
  if (typeof data.fromBot !== 'string' || !data.fromBot.trim()) return null;
  if (typeof data.task !== 'string' || !data.task.trim()) return null;
  if (typeof data.result !== 'string') return null;
  const remaining = Array.isArray(data.remaining)
    ? data.remaining.filter(
        (r): r is string => typeof r === 'string' && !!r.trim(),
      )
    : undefined;
  return {
    id: data.id,
    fromBot: data.fromBot,
    task: data.task,
    result: data.result,
    ...(remaining && remaining.length > 0 ? { remaining } : {}),
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
  };
}

/** Pura: tiene al massimo `max` note, le più recenti (l'ordine in ingresso
 *  è già "più recenti prima"). */
export function pruneHandoffs(
  notes: HandoffNote[],
  max: number = MAX_HANDOFFS,
): HandoffNote[] {
  if (max <= 0) return [];
  return notes.slice(0, max);
}

/** Tutte le note salvate, più recenti prima; [] se assenti o corrotte. */
export function loadHandoffs(): HandoffNote[] {
  if (!storageAvailable()) return [];
  try {
    const raw = localStorage.getItem(SHARED_MEMORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const notes: HandoffNote[] = [];
    for (const item of parsed) {
      const note = parseHandoffObject(item);
      if (note) notes.push(note);
    }
    notes.sort((a, b) => b.createdAt - a.createdAt);
    return notes;
  } catch {
    return [];
  }
}

/** Salva le note (con prune a MAX_HANDOFFS); ignora se lo storage non va. */
export function saveHandoffs(notes: HandoffNote[]): void {
  if (!storageAvailable()) return;
  try {
    localStorage.setItem(
      SHARED_MEMORY_KEY,
      JSON.stringify(pruneHandoffs(notes)),
    );
  } catch {
    /* storage pieno o bloccato: le note restano solo in memoria */
  }
}

/** Crea la nota (id + timestamp) senza scriverla. */
export function createHandoffNote(input: NewHandoff): HandoffNote {
  return {
    id: crypto.randomUUID(),
    fromBot: input.fromBot.trim(),
    task: input.task.trim(),
    result: input.result,
    ...(input.remaining && input.remaining.length > 0
      ? { remaining: [...input.remaining] }
      : {}),
    createdAt: Date.now(),
  };
}

/** Scrive una nota in testa alla memoria condivisa e la ritorna. */
export function addHandoff(input: NewHandoff): HandoffNote {
  const note = createHandoffNote(input);
  saveHandoffs([note, ...loadHandoffs()]);
  return note;
}

/** Alias di lettura: tutte le note, più recenti prima. */
export function listHandoffs(): HandoffNote[] {
  return loadHandoffs();
}

/** Svuota la memoria condivisa (utile nei test). */
export function clearHandoffs(): void {
  if (!storageAvailable()) return;
  try {
    localStorage.removeItem(SHARED_MEMORY_KEY);
  } catch {
    /* ignore */
  }
}

/** Riepilogo in italiano per la chat, firmato Thalia in Index.
 *  `botName` è il nome leggibile del bot ('Flight Agent'); senza, si usa
 *  lo slug. Es: "Flight Agent ha completato «Serata film» (2/2 passi
 *  riusciti). Resta: Accendi la TV." */
export function formatHandoffSummary(
  note: HandoffNote,
  botName?: string,
): string {
  const name = botName?.trim() || note.fromBot;
  const base = `${name} ha completato «${note.task}» (${note.result}).`;
  if (note.remaining && note.remaining.length > 0) {
    return `${base} Resta: ${note.remaining.join(', ')}.`;
  }
  return base;
}
