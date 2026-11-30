// Test divisioni C (Scuola), D (Famiglia), E (Media) di Nova Home Hub.
//
// - seedOrgChart registra le tre divisioni con chief e bot;
// - addressableBots le include (Thalia per prima, poi i bot in ordine);
// - il router classifica le richieste distintive sui bot giusti e segue
//   la menzione @Scuola Agent;
// - buildFamilySummary compone il riepilogo solo dai dati in input e,
//   a dati vuoti, dice "Niente da segnalare" senza inventare nulla;
// - le schede sono oneste: Scuola Agent non dichiara di leggere
//   Cambridge One (niente "leggo"/"direttamente", ma Thalia + login),
//   Musica Agent dichiara HomePod in sola lettura.

import { describe, it, expect } from 'vitest';
import { seedOrgChart } from '../lib/agents/divisions/travel';
import {
  CHIEF_SCUOLA,
  SCUOLA_AGENT,
  SCUOLA_DIVISION,
} from '../lib/agents/divisions/scuola';
import {
  CHIEF_FAMIGLIA,
  FAMIGLIA_AGENT,
  FAMIGLIA_DIVISION,
  buildFamilySummary,
} from '../lib/agents/divisions/famiglia';
import {
  CHIEF_MEDIA,
  MUSICA_AGENT,
  MEDIA_DIVISION,
} from '../lib/agents/divisions/media';
import { findBot } from '../lib/agents/orgChart';
import { addressableBots } from '../lib/agents/orchestrator';
import { classify, route } from '../lib/agents/router';
import type { NovaItem } from '../hooks/useNovaItems';
import type { ShoppingItem } from '../hooks/useShoppingList';
import type { NovaMessage } from '../hooks/useMessages';

describe('seedOrgChart (Divisioni C/D/E)', () => {
  it('registra divisione scuola + chief + Scuola Agent', () => {
    const chart = seedOrgChart();
    expect(chart.divisions.find((d) => d.id === 'scuola')).toEqual(SCUOLA_DIVISION);
    expect(findBot(chart, 'chief-scuola')).toEqual(CHIEF_SCUOLA);
    expect(findBot(chart, 'scuola-agent')).toEqual(SCUOLA_AGENT);
  });

  it('registra divisione famiglia + chief + Famiglia Agent', () => {
    const chart = seedOrgChart();
    expect(chart.divisions.find((d) => d.id === 'famiglia')).toEqual(FAMIGLIA_DIVISION);
    expect(findBot(chart, 'chief-famiglia')).toEqual(CHIEF_FAMIGLIA);
    expect(findBot(chart, 'famiglia-agent')).toEqual(FAMIGLIA_AGENT);
  });

  it('registra divisione media + chief + Musica Agent', () => {
    const chart = seedOrgChart();
    expect(chart.divisions.find((d) => d.id === 'media')).toEqual(MEDIA_DIVISION);
    expect(findBot(chart, 'chief-media')).toEqual(CHIEF_MEDIA);
    expect(findBot(chart, 'musica-agent')).toEqual(MUSICA_AGENT);
  });

  it('le divisioni A e B restano intatte', () => {
    const chart = seedOrgChart();
    expect(chart.divisions.find((d) => d.id === 'travel')).toBeDefined();
    expect(chart.divisions.find((d) => d.id === 'casa')).toBeDefined();
    expect(findBot(chart, 'flight-agent')).not.toBeNull();
    expect(findBot(chart, 'casa-agent')).not.toBeNull();
    expect(findBot(chart, 'einstein')).not.toBeNull();
  });
});

describe('addressableBots', () => {
  it('include chief e bot delle divisioni C/D/E, Thalia per prima', () => {
    const ids = addressableBots(seedOrgChart()).map((b) => b.id);
    expect(ids[0]).toBe('thalia');
    for (const id of [
      'chief-scuola',
      'scuola-agent',
      'chief-famiglia',
      'famiglia-agent',
      'chief-media',
      'musica-agent',
    ]) {
      expect(ids).toContain(id);
    }
  });
});

describe('router: divisioni C/D/E', () => {
  const chart = seedOrgChart();

  it('@Scuola Agent va a Scuola Agent, via mention', () => {
    const r = route('@Scuola Agent ricorda i compiti', null, chart);
    expect(r.botId).toBe('scuola-agent');
    expect(r.via).toBe('mention');
  });

  it('"ho compiti di inglese per venerdì" classifica Scuola Agent', () => {
    expect(classify('ho compiti di inglese per venerdì', chart)?.id).toBe(
      'scuola-agent',
    );
  });

  it('"cosa manca in dispensa" classifica Famiglia Agent', () => {
    expect(classify('cosa manca in dispensa', chart)?.id).toBe('famiglia-agent');
  });

  it('"metti Kid Yugi" classifica Musica Agent', () => {
    expect(classify('metti Kid Yugi', chart)?.id).toBe('musica-agent');
  });
});

describe('buildFamilySummary', () => {
  const items: NovaItem[] = [
    { id: '1', kind: 'postit', data: { text: 'Riunione condominio venerdì', color: 'yellow' }, created_by: 'Ilenia', created_at: '2026-11-30T10:00:00Z' },
    { id: '2', kind: 'announce', data: { text: 'Stasera pizza', to: 'Tutti' }, created_by: 'Giuliano', created_at: '2026-11-30T11:00:00Z' },
    { id: '3', kind: 'pantry', data: { name: 'Latte', qty: 0 }, created_by: 'Ilenia', created_at: '2026-11-30T09:00:00Z' },
    { id: '4', kind: 'pantry', data: { name: 'Pasta', qty: 2 }, created_by: 'Ilenia', created_at: '2026-11-30T09:00:00Z' },
    { id: '5', kind: 'expense', data: { title: 'Spesa Conad', amount: 42.5, category: 'Alimentari' }, created_by: 'Ilenia', created_at: '2026-11-30T08:00:00Z' },
    { id: '6', kind: 'parcel', data: { name: 'Cuffie', code: 'ABC123', carrier: 'Amazon', step: 2 }, created_by: 'Giuliano', created_at: '2026-11-30T07:00:00Z' },
  ];
  const shopping: ShoppingItem[] = [
    { id: 's1', item: 'Pane', qty: '1', category: null, done: false, added_by: 'Ilenia', created_at: '2026-11-30T10:00:00Z' },
    { id: 's2', item: 'Uova', qty: null, category: null, done: true, added_by: 'Ilenia', created_at: '2026-11-30T10:00:00Z' },
  ];
  const messages: NovaMessage[] = [
    { id: 'm1', from_profile: 'Ilenia', to_profile: 'Giuliano', content: 'Torno alle 18', read: false, created_at: '2026-11-30T12:00:00Z' },
  ];

  it('riepiloga solo i dati in input', () => {
    const summary = buildFamilySummary({ items, shopping, messages });
    expect(summary).toContain('Latte');
    expect(summary).toContain('Pasta');
    expect(summary).toContain('Pane');
    expect(summary).toContain('Spesa Conad');
    expect(summary).toContain('€42.50');
    expect(summary).toContain('Cuffie');
    expect(summary).toContain('In transito');
    expect(summary).toContain('Riunione condominio venerdì');
    expect(summary).toContain('Stasera pizza');
    expect(summary).toContain('Torno alle 18');
  });

  it('non elenca gli articoli già comprati (done)', () => {
    const summary = buildFamilySummary({ items, shopping, messages });
    expect(summary).not.toContain('Uova');
  });

  it('a dati vuoti dice niente da segnalare, senza inventare nulla', () => {
    const summary = buildFamilySummary({ items: [], shopping: [], messages: [] });
    expect(summary).toContain('Niente da segnalare');
    expect(summary).not.toContain('Latte');
    expect(summary).not.toContain('Pane');
    expect(summary).not.toContain('Cuffie');
  });
});

describe('schede oneste', () => {
  it('Scuola Agent: nessun claim di lettura di Cambridge One, ma Thalia + login', () => {
    const prompt = SCUOLA_AGENT.systemPrompt;
    expect(prompt).not.toMatch(/leggo|direttamente/i);
    expect(prompt).toContain('Thalia');
    expect(prompt).toContain('login');
    expect(prompt).toContain('UN solo tentativo');
  });

  it('Musica Agent: HomePod in sola lettura', () => {
    expect(MUSICA_AGENT.systemPrompt).toMatch(/homepod[^.]*solo lettura/i);
    expect(MUSICA_AGENT.tools).not.toContain('bridge_action');
    expect(MUSICA_AGENT.tools).toContain('bridge_read');
  });

  it('tutti i tool delle nuove schede esistono in KNOWN_TOOLS', async () => {
    const { KNOWN_TOOLS } = await import('../lib/agents/orgChart');
    for (const bot of [
      CHIEF_SCUOLA,
      SCUOLA_AGENT,
      CHIEF_FAMIGLIA,
      FAMIGLIA_AGENT,
      CHIEF_MEDIA,
      MUSICA_AGENT,
    ]) {
      for (const tool of bot.tools) {
        expect(KNOWN_TOOLS).toContain(tool);
      }
    }
  });
});
