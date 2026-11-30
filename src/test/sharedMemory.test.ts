// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  SHARED_MEMORY_KEY,
  MAX_HANDOFFS,
  addHandoff,
  listHandoffs,
  loadHandoffs,
  saveHandoffs,
  clearHandoffs,
  pruneHandoffs,
  formatHandoffSummary,
  type HandoffNote,
} from '@/lib/agents/sharedMemory';

function makeNote(overrides: Partial<HandoffNote> = {}): HandoffNote {
  return {
    id: `n-${Math.random().toString(36).slice(2)}`,
    fromBot: 'flight-agent',
    task: 'Cercare voli per Roma',
    result: '2/2 passi riusciti',
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('sharedMemory — scrittura e lettura', () => {
  beforeEach(() => localStorage.clear());

  it('addHandoff + listHandoffs: round-trip, più recenti prima', () => {
    const first = addHandoff({
      fromBot: 'flight-agent',
      task: 'Voli Roma',
      result: '2/2 passi riusciti',
    });
    const second = addHandoff({
      fromBot: 'hotel-agent',
      task: 'Hotel Roma',
      result: '1/1 passi riusciti',
    });
    const notes = listHandoffs();
    expect(notes).toHaveLength(2);
    expect(notes[0].id).toBe(second.id);
    expect(notes[1].id).toBe(first.id);
    expect(notes[0].fromBot).toBe('hotel-agent');
    expect(notes[0].task).toBe('Hotel Roma');
  });

  it('chiave localStorage corretta, [] se assente', () => {
    expect(SHARED_MEMORY_KEY).toBe('nova-shared-memory');
    expect(listHandoffs()).toEqual([]);
  });

  it('JSON corrotto → []', () => {
    localStorage.setItem(SHARED_MEMORY_KEY, '{rotto');
    expect(listHandoffs()).toEqual([]);
  });

  it('valore non-array → []', () => {
    localStorage.setItem(SHARED_MEMORY_KEY, '{"id":"x"}');
    expect(listHandoffs()).toEqual([]);
  });

  it('note malformate dentro la lista vengono scartate', () => {
    localStorage.setItem(
      SHARED_MEMORY_KEY,
      JSON.stringify([makeNote(), { id: 'rotta', task: 'senza bot' }, 'stringa']),
    );
    expect(loadHandoffs()).toHaveLength(1);
  });

  it('remaining è opzionale e viene conservato', () => {
    const note = addHandoff({
      fromBot: 'thalia',
      task: 'Serata film',
      result: '1/2 passi riusciti',
      remaining: ['Accendi la TV'],
    });
    expect(listHandoffs()[0].remaining).toEqual(['Accendi la TV']);
    expect(note.remaining).toEqual(['Accendi la TV']);
  });

  it('clearHandoffs svuota la memoria', () => {
    addHandoff({ fromBot: 'thalia', task: 'T', result: '1/1 passi riusciti' });
    expect(listHandoffs()).toHaveLength(1);
    clearHandoffs();
    expect(listHandoffs()).toEqual([]);
  });
});

describe('sharedMemory — prune', () => {
  it('pruneHandoffs tiene al massimo max note, le più recenti', () => {
    const notes = Array.from({ length: 5 }, (_, i) => makeNote({ id: `n${i}` }));
    expect(pruneHandoffs(notes, 3)).toHaveLength(3);
    expect(pruneHandoffs(notes, 3).map((n) => n.id)).toEqual(['n0', 'n1', 'n2']);
    expect(pruneHandoffs(notes, 0)).toEqual([]);
    expect(pruneHandoffs([], 10)).toEqual([]);
  });

  it('MAX_HANDOFFS è 50 e addHandoff non supera il limite', () => {
    expect(MAX_HANDOFFS).toBe(50);
    for (let i = 0; i < 55; i++) {
      addHandoff({ fromBot: 'thalia', task: `Piano ${i}`, result: '1/1 passi riusciti' });
    }
    const notes = listHandoffs();
    expect(notes).toHaveLength(50);
    // La più vecchia (Piano 0) è stata potata, la più recente è in testa.
    expect(notes.some((n) => n.task === 'Piano 0')).toBe(false);
    expect(notes[0].task).toBe('Piano 54');
  });

  it('saveHandoffs applica il prune', () => {
    const notes = Array.from({ length: 60 }, (_, i) => makeNote({ id: `n${i}` }));
    saveHandoffs(notes);
    expect(loadHandoffs()).toHaveLength(50);
  });
});

describe('formatHandoffSummary', () => {
  it('senza remaining: bot, titolo e risultato', () => {
    expect(
      formatHandoffSummary(makeNote({ task: 'Voli Roma' }), 'Flight Agent'),
    ).toBe('Flight Agent ha completato «Voli Roma» (2/2 passi riusciti).');
  });

  it('con remaining: aggiunge "Resta: ..." in italiano', () => {
    expect(
      formatHandoffSummary(
        makeNote({ task: 'Serata film', result: '1/2 passi riusciti', remaining: ['Accendi la TV'] }),
        'Thalia',
      ),
    ).toBe('Thalia ha completato «Serata film» (1/2 passi riusciti). Resta: Accendi la TV.');
  });

  it('senza nome leggibile usa lo slug del bot', () => {
    expect(formatHandoffSummary(makeNote({ fromBot: 'hotel-agent' }))).toContain(
      'hotel-agent ha completato',
    );
  });
});
