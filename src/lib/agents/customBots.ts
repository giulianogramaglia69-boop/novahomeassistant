// Bot creati con Einstein — persistenza locale.
//
// I bot creati dal form vivono in localStorage su QUESTO dispositivo
// (chiave 'nova-custom-bots'): niente Supabase, perché servirebbe una
// tabella nuova + migration applicata via Lovable AI, e quella strada è
// vietata per questo batch. Limite onesto: i bot creati NON si sincronizzano
// tra dispositivi (tablet, iPhone, PC) e si perdono se si svuota lo storage
// del browser. Se in futuro servirà la sincronizzazione, il contenuto da
// spostare è esattamente CustomBotStore (bot + divisioni) in una tabella
// Supabase con RLS login-only, come le altre tabelle dell'app.
//
// Il caricamento è difensivo: JSON corrotto o voci malformate vengono
// ignorati (mai crash all'avvio) e il resto viene comunque fuso nel chart.

import {
  addBotToChart,
  addDivisionToChart,
  type BotCard,
  type Division,
  type OrgChart,
} from './orgChart';
import { createBot, type BotSpec } from './einstein';
import { seedOrgChart } from './divisions/travel';

/** Chiave localStorage dei bot (e delle divisioni) creati con Einstein. */
export const CUSTOM_BOTS_KEY = 'nova-custom-bots';

/** Cosa viene persistito: i bot creati + le divisioni create via form. */
export interface CustomBotStore {
  version: 1;
  bots: BotCard[];
  divisions: Division[];
}

function emptyStore(): CustomBotStore {
  return { version: 1, bots: [], divisions: [] };
}

/** true se il valore ha la forma minima di una BotCard persistita. */
function isBotCard(value: unknown): value is BotCard {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return (
    typeof b.id === 'string' && b.id.length > 0 &&
    typeof b.name === 'string' && b.name.length > 0 &&
    typeof b.divisionId === 'string' && b.divisionId.length > 0 &&
    Array.isArray(b.canDo) &&
    Array.isArray(b.cantDo) &&
    Array.isArray(b.tools) &&
    Array.isArray(b.keywords) &&
    typeof b.systemPrompt === 'string'
  );
}

/** true se il valore ha la forma minima di una Division persistita. */
function isDivision(value: unknown): value is Division {
  if (!value || typeof value !== 'object') return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.id === 'string' && d.id.length > 0 &&
    typeof d.name === 'string' && d.name.length > 0 &&
    typeof d.chiefId === 'string' &&
    Array.isArray(d.botIds)
  );
}

function readStore(): CustomBotStore {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return emptyStore();
    const raw = window.localStorage.getItem(CUSTOM_BOTS_KEY);
    if (!raw) return emptyStore();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyStore();
    const store = parsed as Partial<CustomBotStore>;
    return {
      version: 1,
      bots: Array.isArray(store.bots) ? store.bots.filter(isBotCard) : [],
      divisions: Array.isArray(store.divisions)
        ? store.divisions.filter(isDivision)
        : [],
    };
  } catch {
    // JSON corrotto o storage inaccessibile: si riparte da zero, senza crash.
    return emptyStore();
  }
}

function writeStore(store: CustomBotStore): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CUSTOM_BOTS_KEY, JSON.stringify(store));
  } catch {
    // Storage pieno o bloccato: il bot resta in memoria per la sessione.
  }
}

/** I bot creati con Einstein (solo quelli, non i bot di default). */
export function loadCustomBots(): CustomBotStore {
  return readStore();
}

/**
 * Salva (o aggiorna, se esiste già un bot con lo stesso id) un bot creato
 * con Einstein. Se viene passata una divisione nuova, viene salvata anche
 * lei (le divisioni create via form restano senza chief dedicato:
 * chiefId 'thalia').
 */
export function saveCustomBot(bot: BotCard, division?: Division): void {
  const store = readStore();
  const idx = store.bots.findIndex((b) => b.id === bot.id);
  if (idx >= 0) store.bots[idx] = bot;
  else store.bots.push(bot);
  if (division && !store.divisions.some((d) => d.id === division.id)) {
    store.divisions.push(division);
  }
  writeStore(store);
}

/**
 * Rimuove un bot creato. Le divisioni create via form che restano vuote
 * (nessun bot salvato le usa più) vengono eliminate anche loro.
 */
export function removeCustomBot(botId: string): void {
  const store = readStore();
  const next: CustomBotStore = {
    version: 1,
    bots: store.bots.filter((b) => b.id !== botId),
    divisions: store.divisions.filter((d) =>
      nextBotsUseDivision(store.bots, botId, d.id),
    ),
  };
  writeStore(next);
}

/** true se, tolto `removedBotId`, resta almeno un bot nella divisione. */
function nextBotsUseDivision(
  bots: BotCard[],
  removedBotId: string,
  divisionId: string,
): boolean {
  return bots.some((b) => b.id !== removedBotId && b.divisionId === divisionId);
}

/**
 * Esegue un'azione `create_bot` in arrivo dalla chat (tool di Einstein):
 * parsa la specifica JSON, la valida e, se valida, crea il bot e lo
 * salva in localStorage. Ritorna il chart aggiornato oppure gli errori
 * di validazione — il chiamante (Index) aggiorna lo stato e, in caso di
 * errore, lo dice in chat invece di far credere che il bot esista.
 */
export function applyCreateBotAction(
  payload: string | undefined,
  chart: OrgChart,
): { ok: true; bot: BotCard; chart: OrgChart } | { ok: false; errors: string[] } {
  let spec: unknown;
  try {
    spec = JSON.parse(payload || '{}');
  } catch {
    return { ok: false, errors: ['La specifica del bot non è un JSON valido.'] };
  }
  const result = createBot(spec as BotSpec, chart);
  if ('errors' in result) return { ok: false, errors: result.errors };
  saveCustomBot(result.bot);
  return { ok: true, bot: result.bot, chart: result.chart };
}

/**
 * Chart completo all'avvio: seed (core + Viaggi + Casa) + divisioni e bot
 * creati con Einstein fusi dentro. I bot custom finiscono in chart.bots,
 * quindi addressableBots, menu @, BotBar e router li vedono come gli altri.
 * Un bot salvato il cui id collide con un bot di default viene ignorato
 * (lo storage è vecchio o manomesso: non si duplica mai un bot).
 */
export function loadOrgChart(): OrgChart {
  const store = readStore();
  let chart = store.divisions.reduce(
    (c, d) => addDivisionToChart(c, d),
    seedOrgChart(),
  );
  for (const bot of store.bots) {
    if (chart.bots.some((b) => b.id === bot.id)) continue;
    chart = addBotToChart(chart, bot);
  }
  return chart;
}
