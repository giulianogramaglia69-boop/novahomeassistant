// Orchestrator di Nova Home Hub.
//
// Thalia è il chief of staff in persona (non un modulo anonimo): unico
// ingresso, smista con il router, lancia i bot in parallelo per i broadcast
// e aggrega le risposte. L'implementazione reale che chiama la chat verrà
// cablata dopo: qui si definisce solo il tipo BotHandler e lo si usa con
// handler finti nei test.

import { findBot, type BotCard, type OrgChart } from './orgChart';
import { broadcastTargets, route } from './router';

/**
 * Card sintetica del chief of staff. Thalia non è una card dell'org chart:
 * è la chief in persona, la stessa Thalia della chat principale.
 */
export const CHIEF_OF_STAFF_CARD: BotCard = {
  id: 'thalia',
  name: 'Thalia',
  role: 'chief',
  divisionId: 'core',
  canDo: ['Coordinare tutti i bot'],
  cantDo: [],
  tools: [],
  keywords: [],
  icon: { name: 'crown', color: '#F59E0B' },
  systemPrompt:
    "Sei Thalia, chief of staff dell'organizzazione Nova. Parli in prima persona come Thalia: italiano, concisa, calda. Accogli Giuliano, smisti le richieste alle divisioni e riporti i risultati. Quando inoltri un compito a un bot, dillo chiaramente (es. 'Ho inoltrato a Flight Agent.').",
};

export interface BotHandle {
  botId: string;
  botName: string;
  reply: string;
  forwarded?: string[];
}

/**
 * Tutti i bot indirizzabili in chat, in ordine: prima Thalia (chief of
 * staff), poi tutti i bot del chart nell'ordine in cui sono registrati
 * (Einstein, chief di divisione, bot specialisti). Unica fonte di verità
 * per menu @ e barra dei bot.
 */
export function addressableBots(chart: OrgChart): BotCard[] {
  return [CHIEF_OF_STAFF_CARD, ...chart.bots];
}

export type BotHandler = (bot: BotCard, message: string) => Promise<string>;

/**
 * Smista un messaggio con route(message, null, chart) e lo fa gestire dal
 * bot destinatario. Se il destinatario è Thalia (botId 'thalia'), la
 * richiesta viene gestita dalla card sintetica CHIEF_OF_STAFF_CARD.
 * `forwarded` riporta la trace del routing (quando non vuota).
 */
export async function dispatch(
  message: string,
  chart: OrgChart,
  handle: BotHandler,
): Promise<BotHandle> {
  const result = route(message, null, chart);
  const forwarded =
    result.trace.length > 0 ? [...result.trace] : undefined;
  if (result.botId === 'thalia') {
    const reply = await handle(CHIEF_OF_STAFF_CARD, message);
    return { botId: 'thalia', botName: 'Thalia', reply, forwarded };
  }
  const bot = findBot(chart, result.botId);
  if (!bot) {
    const reply = await handle(CHIEF_OF_STAFF_CARD, message);
    return { botId: 'thalia', botName: 'Thalia', reply, forwarded };
  }
  const reply = await handle(bot, message);
  return { botId: bot.id, botName: bot.name, reply, forwarded };
}

/**
 * Lancia `handle` su TUTTI i broadcastTargets IN PARALLELO con Promise.all.
 * Se un bot fallisce, il suo handle riporta un messaggio d'errore e NON
 * blocca gli altri. L'ordine dei risultati è l'ordine dei bot nel chart.
 */
export async function broadcast(
  message: string,
  chart: OrgChart,
  handle: BotHandler,
): Promise<BotHandle[]> {
  const targets = broadcastTargets(chart);
  return Promise.all(
    targets.map(async (bot) => {
      try {
        const reply = await handle(bot, message);
        return { botId: bot.id, botName: bot.name, reply };
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        return {
          botId: bot.id,
          botName: bot.name,
          reply: `Errore: non sono riuscito a elaborare il messaggio (${detail}).`,
        };
      }
    }),
  );
}

/**
 * Unisce le risposte: per ogni handle una riga `**Nome:** risposta`
 * (con prefisso `(inoltrato: ...)` se l'handle è stato inoltrato).
 * Un solo handle: ritorna solo la reply, senza intestazione.
 * Le risposte di Thalia sono intestate `**Thalia:**`.
 */
export function aggregate(handles: BotHandle[]): string {
  if (handles.length === 0) return '';
  if (handles.length === 1) return handles[0].reply;
  return handles
    .map((h) => {
      const prefix =
        h.forwarded && h.forwarded.length > 0
          ? `(inoltrato: ${h.forwarded.join(' → ')}) `
          : '';
      return `**${h.botName}:** ${prefix}${h.reply}`;
    })
    .join('\n');
}
