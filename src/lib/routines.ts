// Routine automatiche — tipi + logica PURA (orologio iniettabile, nessun fetch).
//
// REGOLE (valgono ovunque, file + UI):
// 1. CONFERMA: le azioni power dentro una routine NON chiedono conferma al
//    momento dello scatto. La conferma è l'APPROVAZIONE della routine da
//    parte di Giuliano: attivare una routine (toggle in RoutinesPanel) imposta
//    approvedByUser = true e vale come consenso a tutte le sue azioni,
//    incluso spegnere la TV. Ogni altra azione segue le regole normali.
// 2. SOLO AD APP APERTA: le routine vengono valutate da useRoutines con un
//    setInterval mentre l'app è aperta. A app chiusa non scatta NULLA —
//    niente background execution, niente service worker, niente server.
//    Documentato anche nella UI di RoutinesPanel.
// 3. AZIONI PONTE: le azioni di una routine sono solo azioni ponte reali
//    (resolveSceneActions). I dispositivi locali delle scene (id '1'..'6',
//    luci/condizionatore/presa...) NON sono azioni ponte e vengono saltati;
//    la lavatrice non ha alcuna azione ponte (nessuna API locale) e viene
//    saltata. Vedi resolveSceneActions per la mappa scena → azioni.
// 4. 'power' sul ponte è un TOGGLE: params.want ('on' | 'off') documenta
//    l'intenzione, ma chi ESEGUE (Index, vedi SPEC di cablaggio nel report)
//    DEVE controllare lo stato live prima di inviare — esattamente come
//    executeStep in Index.tsx fa per i passi 'bridge'/'power' — e saltare
//    l'azione se lo stato è già quello voluto.
//
// NOTA NOMI: esiste già un tipo `Routine` in src/hooks/useProactivity.ts
// (routine di proattività su Supabase: briefing, pre-evento, ...). Questa
// `Routine` è un'altra cosa: routine sui DISPOSITIVI del ponte. Chi importa
// entrambe deve usare un alias, es:
//   import type { Routine as DeviceRoutine } from '@/lib/routines';

import { SCENES } from './devices';

export type RoutineDeviceState = 'online' | 'offline';

export interface RoutineAction {
  /** Id ponte del dispositivo, es. 'samsung-tv'. */
  deviceId: string;
  /** Azione ponte, es. 'power'. */
  action: string;
  /** Parametri, es. { want: 'off' } per lo spegnimento (vedi regola 4). */
  params?: Record<string, unknown>;
}

export type RoutineTrigger =
  | {
      kind: 'time';
      /** Orario locale 'HH:MM', es. '07:00'. */
      time: string;
      /** Giorni della settimana (0 = domenica … 6 = sabato); assente = tutti i giorni. */
      days?: number[];
    }
  | {
      kind: 'device';
      /** Id ponte del dispositivo da osservare, es. 'samsung-tv'. */
      deviceId: string;
      /** Stato che fa scattare la routine QUANDO VI SI ENTRA (cambio di stato). */
      state: RoutineDeviceState;
    };

export interface Routine {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger: RoutineTrigger;
  actions: RoutineAction[];
  /** true quando Giuliano ha approvato la routine (vedi regola 1). */
  approvedByUser: boolean;
}

/** Finestra di tolleranza dopo l'orario: una routine oraria scatta solo
 *  entro 60 minuti dall'orario previsto. Senza finestra, aprire l'app
 *  alle 20:00 farebbe scattare "Buongiorno" (07:00) alle 20:00 — senza
 *  senso. Con la finestra, una routine persa perché l'app era chiusa
 *  resta persa per quel giorno (e lastFiredAt resta vuoto, quindi non
 *  blocca il giorno dopo). */
export const TIME_FIRE_WINDOW_MS = 60 * 60 * 1000;

/** Anti-rimbalzo per i trigger device: dopo uno scatto, lo stesso cambio
 *  di stato non fa riscattare la routine per 60 s (TV che lampeggia
 *  online/offline). */
export const DEVICE_REFIRE_COOLDOWN_MS = 60_000;

/* ── Scene → azioni ponte ──────────────────────────────────────────────
 * Mappa da SCENES (src/lib/devices.ts), solo azioni ponte REALI:
 *   cinema   → TV on   (smart.tv 'on'; le luci '1'/'5'/'6' sono dispositivi
 *                        locali, non ponte → saltate)
 *   sera     → nessuna azione ponte (solo luci locali) → []
 *   mattino  → nessuna azione ponte (solo luci locali) → []
 *   lavaggio → nessuna azione ponte (la lavatrice non ha API locale né
 *                        dispositivo ponte) → []
 *   esco     → TV off  (smart.tv 'off'; lavatrice saltata come sopra;
 *                        luci locali saltate)
 * Una scena senza azioni ponte restituisce [] e viene documentata qui,
 * non inventata. */
export function resolveSceneActions(sceneId: string): RoutineAction[] {
  const scene = SCENES.find((s) => s.id === sceneId);
  if (!scene) return [];
  const actions: RoutineAction[] = [];
  if (scene.smart?.tv === 'on') {
    actions.push({ deviceId: 'samsung-tv', action: 'power', params: { want: 'on' } });
  } else if (scene.smart?.tv === 'off') {
    actions.push({ deviceId: 'samsung-tv', action: 'power', params: { want: 'off' } });
  }
  // scene.smart?.washer: NESSUNA azione ponte (nessuna API locale) → saltata.
  // scene.devices (id locali '1'..'6'): NON sono azioni ponte → saltati.
  return actions;
}

/** true se la scena ha almeno un'azione ponte reale. */
export function sceneHasBridgeActions(sceneId: string): boolean {
  return resolveSceneActions(sceneId).length > 0;
}

/* ── Routine predefinite ─────────────────────────────────────────────
 * Tutte enabled: false di default — Giuliano le attiva dal pannello.
 *   Buongiorno (07:00): NESSUNA azione ponte sensata — la scena
 *     'mattino' è solo luci locali. La routine scatta e onRoutineFired
 *     riceve actions = []: Index risponde con il riepilogo in chat
 *     (meteo, agenda, promemoria) via callback, senza toccare dispositivi.
 *   Cinema (TV online): quando la TV si accende, actions =
 *     resolveSceneActions('cinema') = TV on (già accesa: chi esegue salta
 *     l'azione se lo stato è già quello voluto, regola 4). Lo scatto
 *     serve a Index per applicare la scena Cinema (luci locali) e/o
 *     proporla in chat — solo se Giuliano ha approvato la routine.
 *   Spegni tutto (00:00): actions = resolveSceneActions('esco') = TV off. */
export const DEFAULT_ROUTINES: Routine[] = [
  {
    id: 'buongiorno',
    name: 'Buongiorno',
    description: 'Alle 07:00: riepilogo in chat (meteo, agenda, promemoria). Nessuna azione sui dispositivi.',
    enabled: false,
    trigger: { kind: 'time', time: '07:00' },
    actions: [],
    approvedByUser: false,
  },
  {
    id: 'cinema',
    name: 'Cinema',
    description: 'Quando la TV si accende: applica la scena Cinema (luci soffuse).',
    enabled: false,
    trigger: { kind: 'device', deviceId: 'samsung-tv', state: 'online' },
    actions: resolveSceneActions('cinema'),
    approvedByUser: false,
  },
  {
    id: 'spegni-tutto',
    name: 'Spegni tutto',
    description: 'A mezzanotte spegne la TV via ponte.',
    enabled: false,
    trigger: { kind: 'time', time: '00:00' },
    actions: resolveSceneActions('esco'),
    approvedByUser: false,
  },
];

/* ── Valutazione (pura, orologio iniettabile) ───────────────────────── */

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export interface DeviceTriggerState {
  /** Stato attuale del dispositivo osservato. */
  current: RoutineDeviceState;
  /** Stato all'ultimo controllo; null al primo controllo (stato precedente sconosciuto). */
  lastKnown: RoutineDeviceState | null;
}

/**
 * true se la routine deve scattare ADESSO.
 * - Trigger orario: scatta se `now` è alle o dopo l'orario di oggi (ma
 *   ENTRO la finestra di 60 minuti dopo l'orario — aprire l'app alle
 *   20:00 NON fa scattare "Buongiorno" delle 07:00), il giorno della
 *   settimana è tra `days` (se indicati) e non è già scattata oggi
 *   (lastFiredAt entro oggi → no).
 * - Trigger device: scatta SOLO sul CAMBIO di stato (lastKnown → current
 *   entra nello stato atteso). Non scatta a ogni controllo, non scatta al
 *   primo controllo (lastKnown null = nessuno stato precedente noto) e
 *   non riscatta entro DEVICE_REFIRE_COOLDOWN_MS dall'ultimo scatto.
 * - Routine disabilitata: mai.
 */
export function isRoutineDue(
  routine: Routine,
  now: Date,
  lastFiredAt: number | null,
  device?: DeviceTriggerState,
): boolean {
  if (!routine.enabled) return false;

  if (routine.trigger.kind === 'time') {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(routine.trigger.time);
    if (!m) return false;
    if (routine.trigger.days && !routine.trigger.days.includes(now.getDay())) return false;
    const scheduled = new Date(now);
    scheduled.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (now < scheduled) return false;
    // Fuori finestra (app aperta ore dopo l'orario): persa per oggi.
    if (now.getTime() - scheduled.getTime() > TIME_FIRE_WINDOW_MS) return false;
    if (lastFiredAt != null && sameDay(new Date(lastFiredAt), now)) return false;
    return true;
  }

  // Trigger device.
  if (!device) return false;
  if (device.lastKnown == null) return false;
  if (device.current !== routine.trigger.state) return false;
  if (device.lastKnown === device.current) return false;
  if (lastFiredAt != null && now.getTime() - lastFiredAt < DEVICE_REFIRE_COOLDOWN_MS) return false;
  return true;
}

/* ── Etichette UI ───────────────────────────────────────────────────── */

const DAY_SHORT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

const DEVICE_LABELS: Record<string, string> = {
  'samsung-tv': 'la TV',
};

/** Descrizione italiana del trigger, per il pannello. */
export function describeRoutineTrigger(routine: Routine): string {
  if (routine.trigger.kind === 'time') {
    const days = routine.trigger.days;
    const dayPart =
      !days || days.length === 7
        ? 'Ogni giorno'
        : days.length === 0
          ? 'Mai'
          : days
              .slice()
              .sort((a, b) => a - b)
              .map((d) => DAY_SHORT[d])
              .join(', ');
    return `${dayPart} alle ${routine.trigger.time}`;
  }
  const label = DEVICE_LABELS[routine.trigger.deviceId] ?? routine.trigger.deviceId;
  return routine.trigger.state === 'online'
    ? `Quando ${label} si accende`
    : `Quando ${label} si spegne`;
}

/** Descrizione italiana di un'azione ponte, per il pannello. */
export function describeRoutineAction(action: RoutineAction): string {
  const label = DEVICE_LABELS[action.deviceId] ?? action.deviceId;
  if (action.action === 'power') {
    const want = (action.params as { want?: string } | undefined)?.want;
    if (want === 'on') return `Accendi ${label}`;
    if (want === 'off') return `Spegni ${label}`;
    return `Accendi/spegni ${label}`;
  }
  return `${action.action} su ${label}`;
}

/* ── Persistenza localStorage ───────────────────────────────────────── */

export const ROUTINES_STORAGE_KEY = 'nova-routines';
/** Mappa id routine → timestamp (ms) dell'ultimo scatto. */
export const ROUTINES_FIRED_STORAGE_KEY = 'nova-routines-fired';

function isValidTimeTrigger(t: unknown): boolean {
  if (typeof t !== 'object' || t === null) return false;
  const o = t as Record<string, unknown>;
  if (o.kind !== 'time' || typeof o.time !== 'string') return false;
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(o.time)) return false;
  if (o.days !== undefined) {
    if (!Array.isArray(o.days)) return false;
    if (!o.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return false;
  }
  return true;
}

function isValidDeviceTrigger(t: unknown): boolean {
  if (typeof t !== 'object' || t === null) return false;
  const o = t as Record<string, unknown>;
  return (
    o.kind === 'device' &&
    typeof o.deviceId === 'string' &&
    o.deviceId.length > 0 &&
    (o.state === 'online' || o.state === 'offline')
  );
}

/** Validazione stretta di una routine letta da localStorage: ciò che è
 *  malformato viene scartato (mai fatto crashare l'app). */
export function isValidRoutine(v: unknown): v is Routine {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return false;
  if (typeof o.name !== 'string' || !o.name) return false;
  if (typeof o.description !== 'string') return false;
  if (typeof o.enabled !== 'boolean') return false;
  if (typeof o.approvedByUser !== 'boolean') return false;
  if (!isValidTimeTrigger(o.trigger) && !isValidDeviceTrigger(o.trigger)) return false;
  if (!Array.isArray(o.actions)) return false;
  for (const a of o.actions as unknown[]) {
    if (typeof a !== 'object' || a === null) return false;
    const ao = a as Record<string, unknown>;
    if (typeof ao.deviceId !== 'string' || !ao.deviceId) return false;
    if (typeof ao.action !== 'string' || !ao.action) return false;
    if (ao.params !== undefined && (typeof ao.params !== 'object' || ao.params === null)) return false;
  }
  return true;
}

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function cloneDefaults(): Routine[] {
  return JSON.parse(JSON.stringify(DEFAULT_ROUTINES)) as Routine[];
}

/** Carica le routine: se la chiave manca → predefinite; voci malformate
 *  scartate una a una; JSON malformato o non-array → predefinite. */
export function loadRoutines(): Routine[] {
  if (!storageAvailable()) return cloneDefaults();
  try {
    const raw = localStorage.getItem(ROUTINES_STORAGE_KEY);
    if (!raw) return cloneDefaults();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cloneDefaults();
    const valid = parsed.filter(isValidRoutine);
    // Se dopo lo scarto non resta nulla di valido, meglio le predefinite
    // che un pannello vuoto e muto.
    return valid.length > 0 ? valid : cloneDefaults();
  } catch {
    return cloneDefaults();
  }
}

export function saveRoutines(routines: Routine[]): void {
  if (!storageAvailable()) return;
  try {
    localStorage.setItem(ROUTINES_STORAGE_KEY, JSON.stringify(routines));
  } catch {
    /* storage pieno o bloccato: le routine restano in memoria per la sessione */
  }
}

export function loadLastFired(): Record<string, number> {
  if (!storageAvailable()) return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ROUTINES_FIRED_STORAGE_KEY) || '{}');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLastFired(map: Record<string, number>): void {
  if (!storageAvailable()) return;
  try {
    localStorage.setItem(ROUTINES_FIRED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage pieno o bloccato: gli scatti restano in memoria per la sessione */
  }
}
