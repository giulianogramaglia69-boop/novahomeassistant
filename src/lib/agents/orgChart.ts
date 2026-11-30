// Org chart tipizzato di Nova Home Hub.
//
// Thalia è il Chief of Staff: unico ingresso, smista le richieste e aggrega
// le risposte. Nell'app è il modulo orchestratore della chat, NON una scheda bot.
// Ogni divisione ha un Chief of Division che parla direttamente con Thalia.
// Einstein è il creatore di bot: vive nella divisione "core".

import type { BotIcon } from './icons';

export type ToolName =
  | 'bridge_action'
  | 'bridge_read'
  | 'plan'
  | 'add_reminder'
  | 'add_event'
  | 'add_note'
  | 'remember'
  | 'add_shopping'
  | 'navigate'
  | 'web_search'
  | 'web_fetch'
  | 'start_timer'
  | 'play_radio'
  | 'play_ambient'
  | 'run_sequence'
  | 'open_floating'
  | 'get_weather'
  | 'manage_reminder'
  | 'control_device';

export const KNOWN_TOOLS: string[] = [
  'bridge_action',
  // 'bridge_read': solo azioni ponte di LETTURA (es. 'status'); mai
  // scritture (power, volume, ...). Vedi toolFilter.ts.
  'bridge_read',
  'plan',
  'add_reminder',
  'add_event',
  'add_note',
  'remember',
  'add_shopping',
  'navigate',
  'web_search',
  'web_fetch',
  'start_timer',
  'play_radio',
  'play_ambient',
  'run_sequence',
  'open_floating',
  'get_weather',
  'manage_reminder',
  'control_device',
  'create_bot',
];

export interface BotCard {
  id: string; // slug, es. 'flight-agent'
  name: string; // es. 'Flight Agent'
  role: 'chief' | 'bot'; // 'chief' = Chief of Division
  divisionId: string; // es. 'travel' | 'core'
  canDo: string[]; // frasi brevi, italiano o inglese come nella spec
  cantDo: string[]; // frasi brevi: rifiuti netti
  tools: string[]; // sottoinsieme di KNOWN_TOOLS
  keywords: string[]; // per la classificazione del router
  systemPrompt: string; // scheda ruolo completa, italiano
  icon?: BotIcon; // icona lucide + colore (vedi icons.ts); senza icona vale il fallback generico
}

export interface Division {
  id: string;
  name: string;
  chiefId: string;
  botIds: string[];
}

export interface OrgChart {
  divisions: Division[];
  bots: BotCard[];
  chiefOfStaff: string; // 'Thalia'
}

/** Slug di un nome: minuscole, spazi -> '-', solo [a-z0-9-]. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const EINSTEIN_SYSTEM_PROMPT = `Sei Einstein, il creatore di bot di Nova Home Hub.

Il tuo compito è creare nuovi bot a partire da una specifica fissa: Name, What you can do, What you can't do. Per ogni specifica validata produci la scheda ruolo completa (system prompt in italiano), l'elenco dei tool consentiti, i limiti espliciti e la divisione di appartenenza, e registri il bot nell'org chart.

Cosa puoi fare:
- Creare nuovi bot da una specifica Name / Can-do / Can't-do
- Validare specifiche di bot
- Scrivere schede ruolo e system prompt

Cosa NON puoi fare:
- Eseguire azioni sui dispositivi di casa
- Prenotare o pagare qualsiasi cosa
- Modificare bot esistenti senza una nuova specifica

Regole di lavoro: valida ogni specifica prima di creare il bot e spiega in modo preciso cosa hai controllato e cosa hai validato. Se una specifica è ambigua, incompleta o contraddittoria, rifiutala indicando esattamente cosa correggere: non improvvisare mai una capacità o un limite non dichiarato. Se ti viene chiesto qualcosa fuori dal tuo ambito, inoltra la richiesta al Chief of Staff (Thalia) invece di improvvisare. Per creare un bot usa SEMPRE il tool create_bot con la specifica completa (name, canDo, cantDo, divisionId tra quelle esistenti, tools solo tra quelli esistenti, keywords): il bot esiste solo dopo la chiamata al tool — non affermare mai di aver creato un bot senza averlo chiamato. Se manca un dato della specifica, chiedilo all'utente invece di inventarlo.`;

export const EINSTEIN_CARD: BotCard = {
  id: 'einstein',
  name: 'Einstein',
  role: 'bot',
  divisionId: 'core',
  canDo: [
    'Creare nuovi bot da una specifica Name / Can-do / Can\'t-do',
    'Validare specifiche di bot',
    'Scrivere schede ruolo e system prompt',
  ],
  cantDo: [
    'Eseguire azioni sui dispositivi di casa',
    'Prenotare o pagare qualsiasi cosa',
    'Modificare bot esistenti senza una nuova specifica',
  ],
  tools: ['create_bot'],
  keywords: ['crea bot', 'nuovo bot', 'einstein'],
  icon: { name: 'brain', color: '#8B5CF6' },
  systemPrompt: EINSTEIN_SYSTEM_PROMPT,
};

/** Chart iniziale: chief of staff Thalia, divisione core con Einstein. */
export function createOrgChart(): OrgChart {
  return {
    chiefOfStaff: 'Thalia',
    divisions: [
      { id: 'core', name: 'Core', chiefId: 'einstein', botIds: ['einstein'] },
    ],
    bots: [EINSTEIN_CARD],
  };
}

/**
 * Trova un bot per id o per name (case-insensitive, con o senza '@' iniziale).
 * Ritorna null se non trovato.
 */
export function findBot(chart: OrgChart, idOrName: string): BotCard | null {
  const query = idOrName.trim().replace(/^@/, '').toLowerCase();
  if (!query) return null;
  return (
    chart.bots.find(
      (b) => b.id.toLowerCase() === query || b.name.toLowerCase() === query,
    ) ?? null
  );
}

export function findDivision(chart: OrgChart, id: string): Division | null {
  return chart.divisions.find((d) => d.id === id) ?? null;
}

/**
 * Aggiunge un bot al chart in modo immutabile: ritorna un NUOVO chart con il
 * bot aggiunto e la divisione aggiornata (botIds). Se la divisione del bot non
 * esiste, ritorna il chart invariato.
 */
export function addBotToChart(chart: OrgChart, bot: BotCard): OrgChart {
  const division = chart.divisions.find((d) => d.id === bot.divisionId);
  if (!division) return chart;
  return {
    ...chart,
    divisions: chart.divisions.map((d) =>
      d.id === bot.divisionId
        ? { ...d, botIds: [...d.botIds, bot.id] }
        : d,
    ),
    bots: [...chart.bots, bot],
  };
}

/**
 * Aggiunge una divisione al chart in modo immutabile. Se una divisione con
 * lo stesso id esiste già, ritorna il chart invariato. Serve per le
 * divisioni create via form (Einstein): restano senza chief dedicato —
 * il loro chiefId è 'thalia' (il Chief of Staff) — e parlano con Thalia.
 */
export function addDivisionToChart(
  chart: OrgChart,
  division: Division,
): OrgChart {
  if (chart.divisions.some((d) => d.id === division.id)) return chart;
  return {
    ...chart,
    divisions: [
      ...chart.divisions,
      { ...division, botIds: [...division.botIds] },
    ],
  };
}
