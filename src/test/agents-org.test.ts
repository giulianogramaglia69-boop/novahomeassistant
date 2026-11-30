import { describe, it, expect } from 'vitest';
import { createOrgChart, findBot, addBotToChart, type BotCard } from '../lib/agents/orgChart';
import { validateSpec, createBot, type BotSpec } from '../lib/agents/einstein';

function validSpec(overrides: Partial<BotSpec> = {}): BotSpec {
  return {
    name: 'Flight Agent',
    canDo: ['Cercare voli', 'Confrontare prezzi dei voli'],
    cantDo: ['Prenotare voli', 'Pagare biglietti'],
    divisionId: 'travel',
    tools: ['web_search', 'get_weather'],
    keywords: ['voli', 'aereo'],
    ...overrides,
  };
}

/** Chart con la divisione travel oltre a core, per i test di createBot. */
function chartWithTravel() {
  const chart = createOrgChart();
  return {
    ...chart,
    divisions: [
      ...chart.divisions,
      { id: 'travel', name: 'Viaggi', chiefId: 'travel-chief', botIds: [] },
    ],
  };
}

describe('validateSpec', () => {
  it('accetta una spec valida', () => {
    expect(validateSpec(validSpec(), chartWithTravel())).toEqual([]);
  });

  it('rifiuta nome duplicato (anche con maiuscole diverse)', () => {
    const chart = chartWithTravel();
    const first = createBot(validSpec(), chart);
    expect('errors' in first).toBe(false);
    if ('errors' in first) return;
    const errors = validateSpec(validSpec({ name: 'flight agent' }), first.chart);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/già|duplicat/i);
  });

  it('rifiuta nome duplicato di Einstein (bot esistente)', () => {
    const errors = validateSpec(validSpec({ name: 'EINSTEIN' }), chartWithTravel());
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rifiuta canDo vuoto', () => {
    const errors = validateSpec(validSpec({ canDo: [] }), chartWithTravel());
    expect(errors.length).toBeGreaterThan(0);
    const blank = validateSpec(validSpec({ canDo: ['   '] }), chartWithTravel());
    expect(blank.length).toBeGreaterThan(0);
  });

  it("rifiuta can't-do vuoto", () => {
    const errors = validateSpec(validSpec({ cantDo: [] }), chartWithTravel());
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rifiuta tool inesistente', () => {
    const errors = validateSpec(
      validSpec({ tools: ['web_search', 'teletrasporto'] }),
      chartWithTravel(),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toContain('teletrasporto');
  });

  it('rifiuta divisione inesistente', () => {
    const errors = validateSpec(validSpec({ divisionId: 'cucina' }), chartWithTravel());
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toContain('cucina');
  });

  it("rifiuta can't-do che contraddice can-do (voci identiche)", () => {
    const errors = validateSpec(
      validSpec({ canDo: ['Prenotare voli'], cantDo: ['Prenotare voli'] }),
      chartWithTravel(),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/contraddi/i);
  });

  it("rifiuta can't-do che contraddice can-do (voce contenuta)", () => {
    const errors = validateSpec(
      validSpec({ canDo: ['Controllare la TV'], cantDo: ['Controllare la TV di casa'] }),
      chartWithTravel(),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/contraddi/i);
  });

  it("accetta can't-do coerente (parole diverse)", () => {
    const errors = validateSpec(
      validSpec({ canDo: ['Cercare voli'], cantDo: ['Prenotare voli'] }),
      chartWithTravel(),
    );
    expect(errors).toEqual([]);
  });
});

describe('createBot', () => {
  it('crea la card con id slug e systemPrompt con can-do e can\'t-do, e aggiorna il chart', () => {
    const chart = chartWithTravel();
    const result = createBot(validSpec(), chart);
    expect('errors' in result).toBe(false);
    if ('errors' in result) return;

    expect(result.bot.id).toBe('flight-agent');
    expect(result.bot.name).toBe('Flight Agent');
    expect(result.bot.role).toBe('bot');
    expect(result.bot.divisionId).toBe('travel');
    expect(result.bot.systemPrompt).toContain('Cercare voli');
    expect(result.bot.systemPrompt).toContain('Non posso prenotare voli');
    expect(result.bot.systemPrompt).toContain('Viaggi');

    const travel = result.chart.divisions.find((d) => d.id === 'travel')!;
    expect(travel.botIds).toContain('flight-agent');
    expect(result.chart.bots.map((b) => b.id)).toContain('flight-agent');
  });

  it('ritorna solo gli errori se la spec non è valida', () => {
    const result = createBot(validSpec({ canDo: [] }), chartWithTravel());
    expect('errors' in result).toBe(true);
    if (!('errors' in result)) return;
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('findBot', () => {
  it('trova per nome con/senza @ e case-insensitive', () => {
    const chart = createOrgChart();
    expect(findBot(chart, 'einstein')?.id).toBe('einstein');
    expect(findBot(chart, 'Einstein')?.id).toBe('einstein');
    expect(findBot(chart, '@Einstein')?.id).toBe('einstein');
    expect(findBot(chart, '@EINSTEIN')?.id).toBe('einstein');
    expect(findBot(chart, 'inesistente')).toBeNull();
  });
});

describe('addBotToChart', () => {
  it('è immutabile: il chart originale non cambia', () => {
    const chart = chartWithTravel();
    const bot: BotCard = {
      id: 'flight-agent',
      name: 'Flight Agent',
      role: 'bot',
      divisionId: 'travel',
      canDo: ['Cercare voli'],
      cantDo: ['Prenotare voli'],
      tools: ['web_search'],
      keywords: ['voli'],
      systemPrompt: 'Sei Flight Agent.',
    };
    const next = addBotToChart(chart, bot);
    expect(next).not.toBe(chart);
    expect(chart.bots).toHaveLength(1); // solo Einstein
    expect(next.bots).toHaveLength(2);
    expect(chart.divisions.find((d) => d.id === 'travel')!.botIds).toEqual([]);
    expect(next.divisions.find((d) => d.id === 'travel')!.botIds).toEqual(['flight-agent']);
  });

  it('ritorna il chart invariato se la divisione non esiste', () => {
    const chart = createOrgChart();
    const bot: BotCard = {
      id: 'x',
      name: 'X',
      role: 'bot',
      divisionId: 'inesistente',
      canDo: ['Fare x'],
      cantDo: ['Fare y'],
      tools: [],
      keywords: [],
      systemPrompt: '',
    };
    expect(addBotToChart(chart, bot)).toBe(chart);
  });
});
