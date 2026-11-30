// Rilevamento puro delle transizioni offline dei dispositivi del ponte
// + throttle degli avvisi (una notifica per dispositivo ogni 6 ore).
// Usato da Index.tsx per la proattività dispositivi; nessuna dipendenza
// da React, dal ponte o da localStorage (lo store è passato dall'esterno).

export interface DeviceStatusEntry {
  id: string;
  label: string;
  status: string;
}

/** Chiave localStorage con l'ultimo avviso per dispositivo. */
export const OFFLINE_ALERTS_KEY = 'nova-offline-alerts';

/** Throttle: al massimo un avviso per dispositivo ogni 6 ore. */
export const OFFLINE_ALERT_THROTTLE_MS = 6 * 60 * 60 * 1000;

/**
 * Dispositivi passati online → offline, o spariti dall'elenco, tra due
 * snapshot. Il primo snapshot vuoto è la baseline e non genera avvisi.
 * Le transizioni offline → offline (già segnalate) non si ripetono.
 */
export function detectOfflineTransitions(
  prev: DeviceStatusEntry[],
  next: DeviceStatusEntry[],
): Array<{ id: string; label: string }> {
  if (!prev || prev.length === 0) return [];
  const prevById = new Map(prev.map((d) => [d.id, d]));
  const nextIds = new Set(next.map((d) => d.id));
  const out: Array<{ id: string; label: string }> = [];

  for (const n of next) {
    const p = prevById.get(n.id);
    if (p && p.status === 'online' && n.status === 'offline') {
      out.push({ id: n.id, label: n.label });
    }
  }
  // Sparizioni: presente e online prima, assente ora.
  for (const p of prev) {
    if (p.status === 'online' && !nextIds.has(p.id)) {
      out.push({ id: p.id, label: p.label });
    }
  }
  return out;
}

/** true se per `id` non c'è un avviso recente (oltre il throttle). */
export function shouldAlertDevice(
  id: string,
  now: number,
  store: Record<string, number>,
  throttleMs: number = OFFLINE_ALERT_THROTTLE_MS,
): boolean {
  const last = store[id];
  return last === undefined || now - last >= throttleMs;
}

/** Nuovo store con l'avviso per `id` registrato a `now` (non muta l'input). */
export function markAlerted(
  id: string,
  now: number,
  store: Record<string, number>,
): Record<string, number> {
  return { ...store, [id]: now };
}

/** Legge lo store degli avvisi da localStorage (vuoto se assente/corrotto). */
export function loadAlertStore(): Record<string, number> {
  try {
    const raw = localStorage.getItem(OFFLINE_ALERTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** Salva lo store degli avvisi in localStorage (best-effort). */
export function saveAlertStore(store: Record<string, number>): void {
  try {
    localStorage.setItem(OFFLINE_ALERTS_KEY, JSON.stringify(store));
  } catch {
    /* storage non disponibile: il throttle resta in memoria per la sessione */
  }
}
