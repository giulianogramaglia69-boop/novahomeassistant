// @vitest-environment jsdom
// Test Punto 1 — Einstein: creazione reale di bot + Divisione B Casa.
//
// Copre: validazione/creazione via Einstein (duplicato, contraddizione
// can-do/can't-do), persistenza localStorage (round-trip, rimozione, JSON
// corrotto), fusione dei bot custom nel chart (addressableBots + router),
// Divisione B Casa (scheda onesta + toolFilter lettura vs power).

import { describe, it, expect, beforeEach } from 'vitest';
import type { ChatToolAction } from '@/hooks/useChat';
import {
  CASA_AGENT,
  CASA_DIVISION,
} from '@/lib/agents/divisions/casa';
import { seedOrgChart } from '@/lib/agents/divisions/travel';
import {
  CUSTOM_BOTS_KEY,
  applyCreateBotAction,
  loadCustomBots,
  loadOrgChart,
  removeCustomBot,
  saveCustomBot,
} from '@/lib/agents/customBots';
import { createBot, validateSpec, type BotSpec } from '@/lib/agents/einstein';
import {
  addDivisionToChart,
  findBot,
  type Division,
  type OrgChart,
} from '@/lib/agents/orgChart';
import { addressableBots } from '@/lib/agents/orchestrator';
import { classify, route } from '@/lib/agents/router';
import {
  bridgeActionName,
  filterActionsForBot,
} from '@/lib/agents/toolFilter';

beforeEach(() => {
  localStorage.clear();
});

function meteoSpec(overrides: Partial<BotSpec> = {}): BotSpec {
  return {
    name: 'Meteo Bot',
    canDo: ['Dire il meteo di Agrigento', 'Ricordare le preferenze meteo'],
    cantDo: ['Prenotare viaggi', 'Accendere dispositivi'],
    divisionId: 'travel',
    tools: ['remember', 'add_note', 'plan'],
    keywords: ['meteo', 'pioggia'],
    ...overrides,
  };
}

/** Crea un bot meteo nel chart e lo salva; ritorna bot + chart aggiornato. */
function createAndSaveMeteo(chart: OrgChart) {
  const result = createBot(meteoSpec(), chart);
  expect('errors' in result).toBe(false);
  if ('errors' in result) throw new Error('spec meteo inattesa non valida');
  saveCustomBot(result.bot);
  return result;
}

describe('seedOrgChart (Divisione B Casa)', () => {
  it('registra divisione casa + Casa Agent, senza toccare la Divisione A', () => {
    const chart = seedOrgChart();
    const division = chart.divisions.find((d) => d.id === 'casa');
    expect(division).toEqual(CASA_DIVISION);
    expect(findBot(chart, 'casa-agent')).toEqual(CASA_AGENT);
    // La Divisione A resta intatta.
    expect(findBot(chart, 'flight-agent')).not.toBeNull();
    expect(findBot(chart, 'hotel-agent')).not.toBeNull();
    expect(findBot(chart, 'chief-travel')).not.toBeNull();
  });

  it('la Divisione B non ha chief dedicato: parla con Thalia', () => {
    expect(CASA_DIVISION.chiefId).toBe('thalia');
    expect(findBot(seedOrgChart(), 'thalia')).toBeNull();
  });
});

describe('Casa Agent: scheda onesta', () => {
  it("can-do: solo lettura (stato, riepilogo, avvisi offline)", () => {
    expect(CASA_AGENT.canDo.join(' ')).toMatch(/stato dei dispositivi/i);
    expect(CASA_AGENT.canDo.join(' ')).toMatch(/riepilogare/i);
    expect(CASA_AGENT.canDo.join(' ')).toMatch(/offline/i);
  });

  it("can't-do: niente power da solo, niente lavatrice, niente offline", () => {
    const cant = CASA_AGENT.cantDo.join(' ');
    expect(cant).toMatch(/accendere o spegnere/i);
    expect(cant).toMatch(/Thalia con conferma/i);
    expect(cant).toMatch(/lavatrice/i);
    expect(cant).toMatch(/dispositivi offline/i);
    expect(CASA_AGENT.systemPrompt).toMatch(/lavatrice/i);
  });

  it("tools: bridge_read + plan; MAI bridge_action (scrittura)", () => {
    expect(CASA_AGENT.tools).toContain('bridge_read');
    expect(CASA_AGENT.tools).toContain('plan');
    expect(CASA_AGENT.tools).not.toContain('bridge_action');
  });

  it('icona House verde, colore non usato da altri bot', () => {
    expect(CASA_AGENT.icon).toEqual({ name: 'house', color: '#22C55E' });
  });

  it('classificazione: "com\'è la casa" e "tv offline" -> casa-agent', () => {
    const chart = seedOrgChart();
    expect(classify("com'è la casa?", chart)?.id).toBe('casa-agent');
    expect(classify('la tv è offline', chart)?.id).toBe('casa-agent');
    expect(classify('dimmi lo stato dei dispositivi', chart)?.id).toBe(
      'casa-agent',
    );
  });

  it('menzione @Casa Agent -> casa-agent', () => {
    const chart = seedOrgChart();
    expect(route('@Casa Agent com\'è la casa?', null, chart).botId).toBe(
      'casa-agent',
    );
  });
});

describe('toolFilter per Casa Agent', () => {
  const chart = seedOrgChart();
  const casa = findBot(chart, 'casa-agent')!;

  const bridge = (action: string): ChatToolAction => ({
    type: 'bridge_action',
    payload: JSON.stringify({ device: 'tv', action, params: {}, label: action }),
  });
  const act = (type: ChatToolAction['type']): ChatToolAction => ({ type });

  it('bridgeActionName legge il campo action dal payload JSON', () => {
    expect(bridgeActionName(bridge('power'))).toBe('power');
    expect(bridgeActionName(bridge('status'))).toBe('status');
    expect(bridgeActionName({ type: 'bridge_action', payload: '{rotto' })).toBeNull();
    expect(bridgeActionName({ type: 'bridge_action' })).toBeNull();
  });

  it('consente la lettura ponte (status) + refresh_devices + plan', () => {
    const actions = [bridge('status'), act('refresh_devices'), act('plan')];
    expect(filterActionsForBot(actions, casa).map((a) => a.type)).toEqual([
      'bridge_action',
      'refresh_devices',
      'plan',
    ]);
  });

  it('blocca power (want on/off) e le altre scritture ponte', () => {
    const actions = [
      bridge('power'),
      bridge('volume_up'),
      bridge('launch_app'),
      bridge('mute'),
    ];
    expect(filterActionsForBot(actions, casa)).toEqual([]);
  });

  it('blocca le scene legacy', () => {
    expect(filterActionsForBot([act('scene'), act('plan')], casa).map((a) => a.type)).toEqual([
      'plan',
    ]);
  });

  it('payload ponte illeggibile: negato (fail closed)', () => {
    const actions: ChatToolAction[] = [
      { type: 'bridge_action', payload: '{rotto' },
      act('plan'),
    ];
    expect(filterActionsForBot(actions, casa).map((a) => a.type)).toEqual([
      'plan',
    ]);
  });
});

describe('Einstein: creazione via form', () => {
  it('rifiuta nome duplicato di un bot già creato', () => {
    const chart = seedOrgChart();
    const first = createAndSaveMeteo(chart);
    const errors = validateSpec(meteoSpec({ name: 'meteo bot' }), first.chart);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/già/i);
  });

  it('rifiuta il nome riservato Thalia', () => {
    const errors = validateSpec(meteoSpec({ name: 'Thalia' }), seedOrgChart());
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/riservato/i);
  });

  it("rifiuta can't-do che contraddice can-do", () => {
    const errors = validateSpec(
      meteoSpec({
        canDo: ['Dire il meteo di Agrigento'],
        cantDo: ['Dire il meteo di Agrigento'],
      }),
      seedOrgChart(),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/contraddi/i);
  });

  it('crea il bot con icona default Bot grigia e tool sicuri', () => {
    const result = createBot(meteoSpec(), seedOrgChart());
    expect('errors' in result).toBe(false);
    if ('errors' in result) return;
    expect(result.bot.id).toBe('meteo-bot');
    expect(result.bot.icon).toEqual({ name: 'bot', color: '#64748B' });
    expect(result.bot.tools).not.toContain('bridge_action');
    expect(result.bot.tools).not.toContain('bridge_read');
    expect(result.chart.bots.map((b) => b.id)).toContain('meteo-bot');
  });
});

describe('customBots: persistenza localStorage', () => {
  it('round-trip: salva, ricarica, ritrova bot e divisione', () => {
    const chart = seedOrgChart();
    const { bot } = createAndSaveMeteo(chart);
    const stored = loadCustomBots();
    expect(stored.bots).toHaveLength(1);
    expect(stored.bots[0].id).toBe(bot.id);
    expect(stored.bots[0].name).toBe('Meteo Bot');
    // Il JSON grezzo sta sotto la chiave attesa.
    expect(JSON.parse(localStorage.getItem(CUSTOM_BOTS_KEY)!).bots).toHaveLength(1);
  });

  it('loadOrgChart fonde i bot salvati nel seed (senza duplicare)', () => {
    const { bot } = createAndSaveMeteo(seedOrgChart());
    const chart = loadOrgChart();
    expect(findBot(chart, bot.id)).toEqual(bot);
    expect(chart.bots.filter((b) => b.id === bot.id)).toHaveLength(1);
    // I bot di default ci sono ancora, una sola volta.
    expect(findBot(chart, 'casa-agent')).toEqual(CASA_AGENT);
    expect(chart.bots.filter((b) => b.id === 'casa-agent')).toHaveLength(1);
  });

  it('salva anche una divisione nuova e la rifonde con chiefId thalia', () => {
    const base = seedOrgChart();
    const musica: Division = {
      id: 'musica',
      name: 'Musica',
      chiefId: 'thalia',
      botIds: [],
    };
    const withDiv = addDivisionToChart(base, musica);
    const result = createBot(meteoSpec({ divisionId: 'musica' }), withDiv);
    expect('errors' in result).toBe(false);
    if ('errors' in result) return;
    saveCustomBot(result.bot, musica);
    const chart = loadOrgChart();
    expect(chart.divisions.find((d) => d.id === 'musica')).toEqual({
      ...musica,
      botIds: ['meteo-bot'],
    });
    expect(findBot(chart, 'meteo-bot')?.divisionId).toBe('musica');
  });

  it('removeCustomBot toglie il bot e svuota la divisione custom', () => {
    const base = seedOrgChart();
    const musica: Division = {
      id: 'musica',
      name: 'Musica',
      chiefId: 'thalia',
      botIds: [],
    };
    const withDiv = addDivisionToChart(base, musica);
    const result = createBot(meteoSpec({ divisionId: 'musica' }), withDiv);
    expect('errors' in result).toBe(false);
    if ('errors' in result) return;
    saveCustomBot(result.bot, musica);
    expect(loadOrgChart().divisions.some((d) => d.id === 'musica')).toBe(true);

    removeCustomBot('meteo-bot');
    const chart = loadOrgChart();
    expect(findBot(chart, 'meteo-bot')).toBeNull();
    expect(chart.divisions.some((d) => d.id === 'musica')).toBe(false);
    // I bot di default non sono toccati.
    expect(findBot(chart, 'casa-agent')).not.toBeNull();
  });

  it('JSON corrotto in storage: loadOrgChart non crasha, ritorna il seed', () => {
    localStorage.setItem(CUSTOM_BOTS_KEY, '{rotto');
    const chart = loadOrgChart();
    expect(findBot(chart, 'casa-agent')).toEqual(CASA_AGENT);
    expect(loadCustomBots().bots).toEqual([]);
  });

  it('voci malformate vengono scartate, le buone restano', () => {
    const { bot } = createAndSaveMeteo(seedOrgChart());
    const raw = JSON.parse(localStorage.getItem(CUSTOM_BOTS_KEY)!);
    raw.bots.push({ id: 'rotto' });
    raw.divisions = [{ id: 'rotta' }];
    localStorage.setItem(CUSTOM_BOTS_KEY, JSON.stringify(raw));
    const chart = loadOrgChart();
    expect(findBot(chart, bot.id)).not.toBeNull();
    expect(findBot(chart, 'rotto')).toBeNull();
    expect(chart.divisions.some((d) => d.id === 'rotta')).toBe(false);
  });
});

describe('bot custom: visibile e instradabile', () => {
  it('appare in addressableBots (BotBar + menu @)', () => {
    createAndSaveMeteo(seedOrgChart());
    const bots = addressableBots(loadOrgChart());
    expect(bots.map((b) => b.id)).toContain('meteo-bot');
    expect(bots[0].id).toBe('thalia');
  });

  it('menzione @Meteo Bot -> meteo-bot', () => {
    createAndSaveMeteo(seedOrgChart());
    const chart = loadOrgChart();
    const r = route('@Meteo Bot che tempo fa?', null, chart);
    expect(r.botId).toBe('meteo-bot');
    expect(r.via).toBe('mention');
  });

  it('keyword "meteo" -> meteo-bot', () => {
    createAndSaveMeteo(seedOrgChart());
    const chart = loadOrgChart();
    expect(classify('che meteo fa domani?', chart)?.id).toBe('meteo-bot');
  });

  it('bot in divisione senza chief: messaggio ambiguo -> Thalia', () => {
    const base = seedOrgChart();
    const musica: Division = {
      id: 'musica',
      name: 'Musica',
      chiefId: 'thalia',
      botIds: [],
    };
    const withDiv = addDivisionToChart(base, musica);
    const result = createBot(meteoSpec({ divisionId: 'musica' }), withDiv);
    expect('errors' in result).toBe(false);
    if ('errors' in result) return;
    saveCustomBot(result.bot, musica);
    const chart = loadOrgChart();
    const r = route('ciao, come stai?', 'meteo-bot', chart);
    expect(r.botId).toBe('thalia');
    expect(r.trace).toEqual(['Thalia ha preso in carico la richiesta']);
  });
});

describe('applyCreateBotAction (tool create_bot dalla chat)', () => {
  it('spec valida: crea, salva e ritorna il chart col bot', () => {
    const chart = seedOrgChart();
    const r = applyCreateBotAction(JSON.stringify(meteoSpec()), chart);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bot.id).toBe('meteo-bot');
    expect(findBot(r.chart, 'meteo-bot')?.name).toBe('Meteo Bot');
    // Persistito: un loadOrgChart fresco lo ritrova (è così che appare
    // nella barra dei bot, nel menu @ e nel router).
    expect(loadCustomBots().bots.map((b) => b.id)).toContain('meteo-bot');
    expect(findBot(loadOrgChart(), 'meteo-bot')).toBeDefined();
  });

  it('spec invalida (senza can-do): errori, niente salvato', () => {
    const chart = seedOrgChart();
    const r = applyCreateBotAction(
      JSON.stringify(meteoSpec({ canDo: [] })),
      chart,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.length).toBeGreaterThan(0);
    expect(loadCustomBots().bots).toHaveLength(0);
  });

  it('nome duplicato: errore, il primo bot resta', () => {
    const chart = seedOrgChart();
    expect(applyCreateBotAction(JSON.stringify(meteoSpec()), chart).ok).toBe(true);
    const again = applyCreateBotAction(
      JSON.stringify(meteoSpec()),
      loadOrgChart(),
    );
    expect(again.ok).toBe(false);
    expect(loadCustomBots().bots).toHaveLength(1);
  });

  it('JSON rotto: errore, niente salvato', () => {
    const r = applyCreateBotAction('{non json', seedOrgChart());
    expect(r.ok).toBe(false);
    expect(loadCustomBots().bots).toHaveLength(0);
  });

  it('nome Thalia riservato: errore', () => {
    const r = applyCreateBotAction(
      JSON.stringify(meteoSpec({ name: 'Thalia' })),
      seedOrgChart(),
    );
    expect(r.ok).toBe(false);
  });
});
