// Test di routing / orchestrazione per l'organizzazione Nova.
//
// Comportamento atteso della classificazione (documentato qui perché la
// specifica lascia la definizione del caso ambiguo a questo test):
// - "cercami un volo" -> flight-agent (pareggio chief 2 / flight 2: a parità
//   di punteggio vince il bot con ruolo 'bot', perché le keyword del chief
//   di divisione si sovrappongono di proposito a quelle dei suoi bot).
// - "voglio organizzare un viaggio" -> chief-travel (chief 2, flight 1
//   dalla sola parola can-do "viaggio": il generico va al coordinatore).
// - "volo e hotel" -> chief-travel (chief 4, flight 2, hotel 2: serve
//   entrambi, decide il coordinatore).
// - "trovami un hotel a Roma" -> chief-travel (chief 4 contro hotel 2:
//   "Roma" è keyword anche di Flight Agent e del chief; il chief aggrega).
// - Testo senza match -> null (ambiguo) e route() cade su Thalia.
// - "Ciao Thalia, sei online?" -> null (i nomi dei bot non contano nel
//   punteggio canDo: un saluto a Thalia non deve finire a un bot che la
//   cita nella scheda — bug live 30 nov 2026: risposta firmata Flight Agent).

import { describe, it, expect } from 'vitest';
import {
  CHIEF_TRAVEL,
  FLIGHT_AGENT,
  HOTEL_AGENT,
  TRAVEL_DIVISION,
  seedOrgChart,
} from '../lib/agents/divisions/travel';
import {
  addBotToChart,
  createOrgChart,
  findBot,
  type OrgChart,
} from '../lib/agents/orgChart';
import {
  aggregate,
  broadcast,
  CHIEF_OF_STAFF_CARD,
  dispatch,
  type BotHandler,
} from '../lib/agents/orchestrator';
import {
  broadcastTargets,
  classify,
  parseMention,
  route,
} from '../lib/agents/router';

const fakeHandler: BotHandler = async (bot) => `Risposta di ${bot.name}`;

describe('seedOrgChart (Divisione A)', () => {
  it('registra divisione travel + chief + flight + hotel', () => {
    const chart = seedOrgChart();
    expect(chart.chiefOfStaff).toBe('Thalia');
    const division = chart.divisions.find((d) => d.id === 'travel');
    expect(division).toEqual(TRAVEL_DIVISION);
    expect(findBot(chart, 'chief-travel')).toEqual(CHIEF_TRAVEL);
    expect(findBot(chart, 'flight-agent')).toEqual(FLIGHT_AGENT);
    expect(findBot(chart, 'hotel-agent')).toEqual(HOTEL_AGENT);
    // La base (Einstein / core) resta intatta.
    expect(findBot(chart, 'einstein')).not.toBeNull();
    expect(createOrgChart().bots).toHaveLength(1);
  });
});

describe('parseMention', () => {
  it('trova la menzione a inizio testo', () => {
    expect(parseMention('@Flight Agent cerca voli')).toBe('Flight Agent');
  });
  it('trova la menzione in mezzo al testo', () => {
    expect(parseMention('chiedi a @hotel agent')).toBe('hotel agent');
  });
  it('accetta nomi multi-parola', () => {
    expect(parseMention('@Chief Viaggi organizza il viaggio')).toBe('Chief Viaggi');
  });
  it('non cattura il testo dopo un nome di una parola', () => {
    expect(parseMention('@Thalia ciao')).toBe('Thalia');
  });
  it('ritorna null se assente', () => {
    expect(parseMention('cercami un volo per Roma')).toBeNull();
    expect(parseMention('')).toBeNull();
  });
});

describe('classify', () => {
  const chart = seedOrgChart();

  it('testo sui voli -> flight-agent', () => {
    expect(classify('cercami un volo per Roma', chart)?.id).toBe('flight-agent');
  });
  it('testo sugli hotel -> hotel-agent', () => {
    expect(
      classify('cerco un hotel economico per il soggiorno', chart)?.id,
    ).toBe('hotel-agent');
  });
  it('testo generico sul viaggio -> chief-travel', () => {
    expect(classify('voglio organizzare un viaggio', chart)?.id).toBe(
      'chief-travel',
    );
  });
  it('testo senza match -> null', () => {
    expect(classify('ciao, come stai?', chart)).toBeNull();
  });
  it('saluto a Thalia -> null, route cade su Thalia (bug live 30 nov 2026)', () => {
    // Chart minima come la versione pubblicata (5237aa5): solo chief-travel
    // e flight-agent citano "Thalia" nelle canDo. Senza l'esclusione dei
    // nomi dal punteggio canDo, chief 1 / flight 1 -> pareggio -> lo
    // spareggio chief-vs-bot sceglieva flight-agent e la risposta veniva
    // firmata Flight Agent.
    const base = createOrgChart();
    const withTravel: OrgChart = {
      ...base,
      divisions: [...base.divisions, { ...TRAVEL_DIVISION, botIds: [] }],
    };
    const minimal = [CHIEF_TRAVEL, FLIGHT_AGENT].reduce(
      (c, bot) => addBotToChart(c, bot),
      withTravel,
    );
    expect(classify('Ciao Thalia, sei online?', minimal)).toBeNull();
    expect(route('Ciao Thalia, sei online?', null, minimal).botId).toBe(
      'thalia',
    );
  });
  it('saluto a Thalia con topic vero -> il topic vince comunque', () => {
    expect(classify('Thalia, cercami un volo per Roma', chart)?.id).toBe(
      'flight-agent',
    );
  });
  it('volo e hotel insieme -> chief-travel (coordinatore)', () => {
    expect(classify('volo e hotel', chart)?.id).toBe('chief-travel');
  });
  it('hotel a Roma -> chief-travel (match più ampio del chief)', () => {
    expect(classify('trovami un hotel a Roma', chart)?.id).toBe('chief-travel');
  });
  it('richiesta di creare un bot -> einstein', () => {
    expect(classify('crea un nuovo bot per la musica', chart)?.id).toBe(
      'einstein',
    );
  });
});

describe('route', () => {
  const chart = seedOrgChart();

  it('menzione a bot esistente -> quel bot, via mention', () => {
    const r = route('@Flight Agent cerca voli per Roma', null, chart);
    expect(r.botId).toBe('flight-agent');
    expect(r.via).toBe('mention');
    expect(r.trace).toEqual(['Indirizzato a Flight Agent']);
  });
  it('menzione a Thalia -> thalia, via mention', () => {
    const r = route('@Thalia ciao', null, chart);
    expect(r.botId).toBe('thalia');
    expect(r.via).toBe('mention');
    expect(r.trace).toEqual(['Indirizzato a Thalia']);
  });
  it('menzione a bot inesistente -> Thalia, trace che la nomina', () => {
    const r = route('@Pippo fai qualcosa', null, chart);
    expect(r.botId).toBe('thalia');
    expect(r.via).toBe('chief');
    expect(r.trace[0]).toContain('Thalia ha preso in carico la richiesta');
    expect(r.trace[0]).toContain('@Pippo');
  });
  it('messaggio sui voli arrivato a Hotel Agent -> inoltrato a Flight Agent', () => {
    const r = route('cercami un volo per Roma', 'hotel-agent', chart);
    expect(r.botId).toBe('flight-agent');
    expect(r.via).toBe('keyword');
    expect(r.forwardedFrom).toBe('hotel-agent');
    expect(r.trace).toEqual(['Hotel Agent ha inoltrato a Flight Agent']);
  });
  it('messaggio arrivato al bot giusto -> resta lì', () => {
    const r = route('cercami un volo per Roma', 'flight-agent', chart);
    expect(r.botId).toBe('flight-agent');
    expect(r.via).toBe('keyword');
    expect(r.forwardedFrom).toBeUndefined();
    expect(r.trace).toEqual([]);
  });
  it('messaggio ambiguo arrivato a un bot -> chief della sua divisione', () => {
    const r = route('ciao, come stai?', 'hotel-agent', chart);
    expect(r.botId).toBe('chief-travel');
    expect(r.via).toBe('chief');
    expect(r.forwardedFrom).toBe('hotel-agent');
    expect(r.trace).toEqual(['Hotel Agent ha inoltrato a Chief Viaggi']);
  });
  it('messaggio ambiguo arrivato al chief di divisione -> resta a lui', () => {
    const r = route('ciao, come stai?', 'chief-travel', chart);
    expect(r.botId).toBe('chief-travel');
    expect(r.via).toBe('chief');
  });
  it('messaggio ambiguo in ingresso libero -> Thalia', () => {
    const r = route('ciao, come stai?', null, chart);
    expect(r.botId).toBe('thalia');
    expect(r.via).toBe('chief');
    expect(r.trace).toEqual(['Thalia ha preso in carico la richiesta']);
  });
});

describe('dispatch', () => {
  const chart = seedOrgChart();

  it('smista al bot giusto con handler finto', async () => {
    const h = await dispatch('cercami un volo per Roma', chart, fakeHandler);
    expect(h.botId).toBe('flight-agent');
    expect(h.botName).toBe('Flight Agent');
    expect(h.reply).toBe('Risposta di Flight Agent');
  });
  it('segue la menzione', async () => {
    const h = await dispatch('@Hotel Agent cerco una stanza', chart, fakeHandler);
    expect(h.botId).toBe('hotel-agent');
    expect(h.reply).toBe('Risposta di Hotel Agent');
  });
  it('messaggio ambiguo -> Thalia, botName Thalia', async () => {
    const h = await dispatch('ciao, come stai?', chart, fakeHandler);
    expect(h.botId).toBe('thalia');
    expect(h.botName).toBe('Thalia');
    expect(h.reply).toBe('Risposta di Thalia');
    expect(h.forwarded).toEqual(['Thalia ha preso in carico la richiesta']);
  });
  it('la card sintetica di Thalia ha il system prompt in prima persona', () => {
    expect(CHIEF_OF_STAFF_CARD.id).toBe('thalia');
    expect(CHIEF_OF_STAFF_CARD.name).toBe('Thalia');
    expect(CHIEF_OF_STAFF_CARD.systemPrompt).toBe(
      "Sei Thalia, chief of staff dell'organizzazione Nova. Parli in prima persona come Thalia: italiano, concisa, calda. Accogli Giuliano, smisti le richieste alle divisioni e riporti i risultati. Quando inoltri un compito a un bot, dillo chiaramente (es. 'Ho inoltrato a Flight Agent.').",
    );
  });
});

describe('broadcast', () => {
  const chart = seedOrgChart();

  it('raggiunge tutti i bot, inclusi chief ed Einstein', () => {
    const targets = broadcastTargets(chart);
    expect(targets.map((b) => b.id)).toEqual([
      'einstein',
      'chief-travel',
      'flight-agent',
      'hotel-agent',
      'casa-agent',
      'chief-scuola',
      'scuola-agent',
      'chief-famiglia',
      'famiglia-agent',
      'chief-media',
      'musica-agent',
    ]);
  });
  it('un bot che fallisce non blocca gli altri; ordine rispettato', async () => {
    const handler: BotHandler = async (bot) => {
      if (bot.id === 'flight-agent') throw new Error('boom');
      return `Risposta di ${bot.name}`;
    };
    const handles = await broadcast('ciao a tutti', chart, handler);
    expect(handles.map((h) => h.botId)).toEqual([
      'einstein',
      'chief-travel',
      'flight-agent',
      'hotel-agent',
      'casa-agent',
      'chief-scuola',
      'scuola-agent',
      'chief-famiglia',
      'famiglia-agent',
      'chief-media',
      'musica-agent',
    ]);
    expect(handles[0].reply).toBe('Risposta di Einstein');
    expect(handles[1].reply).toBe('Risposta di Chief Viaggi');
    expect(handles[2].reply).toContain('Errore');
    expect(handles[3].reply).toBe('Risposta di Hotel Agent');
  });
});

describe('aggregate', () => {
  it('un solo handle -> solo la reply, senza intestazione', () => {
    expect(
      aggregate([
        { botId: 'flight-agent', botName: 'Flight Agent', reply: 'Ciao' },
      ]),
    ).toBe('Ciao');
  });
  it('più handle -> una riga intestata per bot', () => {
    const out = aggregate([
      { botId: 'flight-agent', botName: 'Flight Agent', reply: 'Volo trovato' },
      { botId: 'hotel-agent', botName: 'Hotel Agent', reply: 'Hotel trovato' },
    ]);
    expect(out).toBe(
      '**Flight Agent:** Volo trovato\n**Hotel Agent:** Hotel trovato',
    );
  });
  it('handle inoltrato -> prefisso con la trace', () => {
    const out = aggregate([
      {
        botId: 'flight-agent',
        botName: 'Flight Agent',
        reply: 'Volo trovato',
        forwarded: ['Hotel Agent ha inoltrato a Flight Agent'],
      },
      { botId: 'hotel-agent', botName: 'Hotel Agent', reply: 'Ok' },
    ]);
    expect(out).toContain(
      '**Flight Agent:** (inoltrato: Hotel Agent ha inoltrato a Flight Agent) Volo trovato',
    );
  });
  it('le risposte di Thalia sono intestate **Thalia:**', () => {
    const out = aggregate([
      { botId: 'thalia', botName: 'Thalia', reply: 'Ho inoltrato a Flight Agent.' },
      { botId: 'flight-agent', botName: 'Flight Agent', reply: 'Volo trovato' },
    ]);
    expect(out).toContain('**Thalia:** Ho inoltrato a Flight Agent.');
    expect(out).not.toContain('Chief of Staff');
  });
  it('nessun handle -> stringa vuota', () => {
    expect(aggregate([])).toBe('');
  });
});
