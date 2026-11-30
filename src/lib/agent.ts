// Nucleo agente lato client — tipi, parsing e persistenza dei piani.
// Un piano è una sequenza di passi (bridge, scene, timer, ...) che NOVA
// esegue in ordine; i passi "power" richiedono conferma prima di partire.

export type AgentStepKind =
  | 'bridge'
  | 'scene'
  | 'timer'
  | 'radio'
  | 'ambient'
  | 'navigate'
  | 'speak'
  | 'delay';

export interface AgentStep {
  kind: AgentStepKind;
  label: string;
  payload: string | Record<string, unknown>;
}

export interface AgentPlan {
  id: string;
  title: string;
  steps: AgentStep[];
  createdAt: number;
  status: 'active' | 'paused' | 'done' | 'cancelled';
  currentIndex: number;
  profileName: string;
  /** Slug del bot proprietario del piano ('thalia', 'flight-agent', ...).
   *  Ogni bot ha la sua coda di piani: i piani di bot diversi non si
   *  bloccano né si mescolano. I piani salvati prima di questo campo
   *  (legacy) appartengono a Thalia. */
  botId: string;
}

/** Bot proprietario dei piani legacy salvati senza `botId`. */
export const DEFAULT_PLAN_BOT_ID = 'thalia';

/** Payload atteso per un passo 'bridge'. */
export interface BridgeStepPayload {
  device: 'tv' | 'chromecast' | 'printer';
  action: string;
  params?: Record<string, unknown>;
}

const AGENT_STEP_KINDS: AgentStepKind[] = [
  'bridge',
  'scene',
  'timer',
  'radio',
  'ambient',
  'navigate',
  'speak',
  'delay',
];

const AGENT_PLAN_STATUSES: AgentPlan['status'][] = [
  'active',
  'paused',
  'done',
  'cancelled',
];

/** Chiave localStorage per i piani salvati. */
export const AGENT_PLANS_KEY = 'nova-agent-plans';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Valida un oggetto piano (già parsato): null se malformato. */
function parsePlanObject(data: unknown): AgentPlan | null {
  if (!isRecord(data)) return null;
  if (typeof data.id !== 'string' || !data.id.trim()) return null;
  if (typeof data.title !== 'string' || !data.title.trim()) return null;
  if (!Array.isArray(data.steps) || data.steps.length === 0) return null;

  const steps: AgentStep[] = [];
  for (const rawStep of data.steps) {
    if (!isRecord(rawStep)) return null;
    if (
      typeof rawStep.kind !== 'string' ||
      !(AGENT_STEP_KINDS as string[]).includes(rawStep.kind)
    ) {
      return null;
    }
    const label = typeof rawStep.label === 'string' ? rawStep.label : '';
    const payload =
      typeof rawStep.payload === 'string' || isRecord(rawStep.payload)
        ? rawStep.payload
        : {};
    steps.push({ kind: rawStep.kind as AgentStepKind, label, payload });
  }

  const status =
    typeof data.status === 'string' &&
    (AGENT_PLAN_STATUSES as string[]).includes(data.status)
      ? (data.status as AgentPlan['status'])
      : 'active';
  const currentIndex =
    typeof data.currentIndex === 'number' &&
    Number.isInteger(data.currentIndex) &&
    data.currentIndex >= 0 &&
    data.currentIndex < steps.length
      ? data.currentIndex
      : 0;

  return {
    id: data.id,
    title: data.title,
    steps,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
    status,
    currentIndex,
    profileName: typeof data.profileName === 'string' ? data.profileName : '',
    // Migrazione legacy: un piano salvato senza botId appartiene a Thalia.
    botId:
      typeof data.botId === 'string' && data.botId.trim()
        ? data.botId.trim()
        : DEFAULT_PLAN_BOT_ID,
  };
}

/** Parsa il JSON di un piano arrivato dall'edge (marker TOOL_ACTION:PLAN).
 *  Ritorna null se il JSON è rotto o il piano è malformato
 *  (id/title mancanti, steps vuoto o assente, kind sconosciuto). */
export function parsePlanPayload(raw: string): AgentPlan | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  return parsePlanObject(data);
}

/* ── describeStep ── */

function deviceLabel(device: string): string {
  switch (device) {
    case 'tv':
      return 'la TV';
    case 'chromecast':
      return 'il Chromecast';
    case 'printer':
      return 'la stampante';
    default:
      return `il dispositivo ${device}`;
  }
}

/** Forma con "di": "della TV", "del Chromecast", "della stampante". */
function deviceLabelDi(device: string): string {
  switch (device) {
    case 'tv':
      return 'della TV';
    case 'chromecast':
      return 'del Chromecast';
    case 'printer':
      return 'della stampante';
    default:
      return `del dispositivo ${device}`;
  }
}

/** Forma con "su": "sulla TV", "sul Chromecast", "sulla stampante". */
function deviceLabelSu(device: string): string {
  switch (device) {
    case 'tv':
      return 'sulla TV';
    case 'chromecast':
      return 'sul Chromecast';
    case 'printer':
      return 'sulla stampante';
    default:
      return `sul dispositivo ${device}`;
  }
}

function asBridgePayload(payload: AgentStep['payload']): BridgeStepPayload | null {
  const raw = typeof payload === 'string' ? safeJson(payload) : payload;
  if (!isRecord(raw)) return null;
  if (typeof raw.device !== 'string' || typeof raw.action !== 'string') return null;
  return raw as unknown as BridgeStepPayload;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Testo di durata in italiano da un payload timer/delay. */
function durationText(payload: AgentStep['payload']): string | null {
  if (typeof payload === 'string' && payload.trim()) return payload.trim();
  if (typeof payload === 'number' && Number.isFinite(payload)) {
    return payload >= 60
      ? `${Math.round(payload / 60)} minuti`
      : `${payload} secondi`;
  }
  if (isRecord(payload)) {
    const minutes = payload.minutes ?? payload.minuti;
    if (typeof minutes === 'number' && minutes > 0) {
      return minutes === 1 ? '1 minuto' : `${minutes} minuti`;
    }
    const seconds = payload.seconds ?? payload.secondi;
    if (typeof seconds === 'number' && seconds > 0) {
      return seconds === 1 ? '1 secondo' : `${seconds} secondi`;
    }
    if (typeof payload.duration === 'string' && payload.duration.trim()) {
      return payload.duration.trim();
    }
    if (typeof payload.label === 'string' && payload.label.trim()) {
      return payload.label.trim();
    }
  }
  return null;
}

function namedPayload(payload: AgentStep['payload']): string | null {
  if (typeof payload === 'string' && payload.trim()) return payload.trim();
  if (isRecord(payload)) {
    for (const key of ['name', 'station', 'sound', 'page', 'scene', 'title']) {
      if (typeof payload[key] === 'string' && (payload[key] as string).trim()) {
        return (payload[key] as string).trim();
      }
    }
  }
  return null;
}

/** Frase italiana naturale che descrive un passo del piano. */
export function describeStep(step: AgentStep): string {
  const { kind, label, payload } = step;
  switch (kind) {
    case 'bridge': {
      // La label fornita dal modello va preferita: "power" è un toggle,
      // solo chi ha scritto il piano sa se accende o spegne.
      if (label) return label;
      const p = asBridgePayload(payload);
      if (!p) return 'Controllo un dispositivo';
      const dev = deviceLabel(p.device);
      const devDi = deviceLabelDi(p.device);
      const devSu = deviceLabelSu(p.device);
      switch (p.action) {
        case 'power':
          return `Accendo o spengo ${dev}`;
        case 'volume_up':
          return `Alzo il volume ${devDi}`;
        case 'volume_down':
          return `Abbasso il volume ${devDi}`;
        case 'volume_set': {
          const level = p.params?.level ?? p.params?.volume;
          if (typeof level === 'number') {
            const pct = level <= 1 ? Math.round(level * 100) : Math.round(level);
            return `Imposto il volume ${devDi} al ${pct}%`;
          }
          return `Imposto il volume ${devDi}`;
        }
        case 'mute':
          return `Silenzio ${dev}`;
        case 'channel_up':
          return `Passo al canale successivo ${devDi}`;
        case 'channel_down':
          return `Torno al canale precedente ${devDi}`;
        case 'source':
          return `Cambio sorgente ${devDi}`;
        case 'key':
          return `Premo un tasto ${devSu}`;
        case 'play':
          return `Avvio la riproduzione ${devSu}`;
        case 'pause':
          return `Metto in pausa la riproduzione ${devSu}`;
        case 'launch_app': {
          const app =
            typeof p.params?.app === 'string'
              ? p.params.app
              : typeof p.params?.appId === 'string'
                ? p.params.appId
                : null;
          return app ? `Apro ${app} ${devSu}` : `Apro un'app ${devSu}`;
        }
        default:
          return `Eseguo "${p.action}" ${devSu}`;
      }
    }
    case 'scene': {
      const name = namedPayload(payload) ?? (label || null);
      return name ? `Attivo la scena "${name}"` : 'Attivo una scena';
    }
    case 'timer': {
      const duration = durationText(payload);
      if (duration) return `Avvio il timer di ${duration}`;
      return label ? `Avvio il timer: ${label}` : 'Avvio un timer';
    }
    case 'radio': {
      const name = namedPayload(payload);
      return name ? `Avvio la radio: ${name}` : 'Avvio la radio';
    }
    case 'ambient': {
      const name = namedPayload(payload);
      return name ? `Avvio il suono ambientale "${name}"` : 'Avvio un suono ambientale';
    }
    case 'navigate': {
      const page = namedPayload(payload);
      return page ? `Apro la pagina ${page}` : 'Cambio pagina';
    }
    case 'speak': {
      const text = typeof payload === 'string' ? payload.trim() : label;
      if (!text) return 'Dico qualcosa';
      const short = text.length > 80 ? `${text.slice(0, 77)}…` : text;
      return `Dico: "${short}"`;
    }
    case 'delay': {
      const duration = durationText(payload);
      return duration ? `Attendo ${duration}` : 'Attendo un attimo';
    }
    default:
      return label || 'Eseguo un passo del piano';
  }
}

/** true SOLO per i passi bridge di accensione/spegnimento: accendere o
 *  spegnere un dispositivo è l'unica azione che richiede conferma. */
export function stepNeedsConfirmation(step: AgentStep): boolean {
  if (step.kind !== 'bridge') return false;
  const p = asBridgePayload(step.payload);
  return p?.action === 'power';
}

/* ── Persistenza (localStorage) ── */

function storageAvailable(): boolean {
  return typeof localStorage !== 'undefined';
}

/** Tutti i piani salvati; [] se assenti o JSON corrotto. */
export function loadPlans(): AgentPlan[] {
  if (!storageAvailable()) return [];
  try {
    const raw = localStorage.getItem(AGENT_PLANS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const plans: AgentPlan[] = [];
    for (const item of parsed) {
      const plan = parsePlanObject(item);
      if (plan) plans.push(plan);
    }
    return plans;
  } catch {
    return [];
  }
}

/** Piani di un solo bot (coda isolata): i piani degli altri bot restano fuori. */
export function plansForBot(plans: AgentPlan[], botId: string): AgentPlan[] {
  return plans.filter((p) => (p.botId?.trim() || DEFAULT_PLAN_BOT_ID) === botId);
}

/** Salva i piani; ignora silenziosamente se lo storage non è disponibile. */
export function savePlans(plans: AgentPlan[]): void {
  if (!storageAvailable()) return;
  try {
    localStorage.setItem(AGENT_PLANS_KEY, JSON.stringify(plans));
  } catch {
    /* storage pieno o bloccato: i piani restano solo in memoria */
  }
}

/** Elimina i piani di un bot (es. quando il bot viene rimosso): gli altri restano intatti. */
export function removePlansForBot(botId: string): void {
  savePlans(loadPlans().filter((p) => (p.botId?.trim() || DEFAULT_PLAN_BOT_ID) !== botId));
}
