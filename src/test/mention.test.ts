// Test delle funzioni pure in src/lib/agents/mention.ts.
// Il test del componente MentionMenu è in mention-menu.test.tsx
// (JSX richiede un file .tsx).
import { describe, it, expect, vi } from 'vitest';
import {
  allRowOffset,
  filterMentionBots,
  findActiveMention,
  handleMentionKeyDown,
  insertMention,
  matchesAllRow,
  mentionMenuRowCount,
  moveHighlight,
} from '../lib/agents/mention';
import { addressableBots, CHIEF_OF_STAFF_CARD } from '../lib/agents/orchestrator';
import {
  CHIEF_TRAVEL,
  FLIGHT_AGENT,
  HOTEL_AGENT,
  seedOrgChart,
} from '../lib/agents/divisions/travel';
import { CHIEF_SCUOLA } from '../lib/agents/divisions/scuola';
import { CHIEF_FAMIGLIA } from '../lib/agents/divisions/famiglia';
import { CHIEF_MEDIA } from '../lib/agents/divisions/media';
import { EINSTEIN_CARD, type BotCard } from '../lib/agents/orgChart';

/** Bot indirizzabili reali: [Thalia, Einstein, Chief Viaggi, Flight, Hotel]. */
const BOTS = addressableBots(seedOrgChart());

const CITTA_BOT: BotCard = {
  id: 'citta-bot',
  name: 'Città Bot',
  role: 'bot',
  divisionId: 'core',
  canDo: [],
  cantDo: [],
  tools: [],
  keywords: [],
  systemPrompt: '',
};

describe('findActiveMention', () => {
  it('@ a inizio stringa, cursore alla fine', () => {
    expect(findActiveMention('@Fl', 3)).toEqual({ query: 'Fl', start: 0, end: 3 });
  });

  it('@ vuota a inizio stringa: query vuota, menu con tutti i bot', () => {
    expect(findActiveMention('@', 1)).toEqual({ query: '', start: 0, end: 1 });
  });

  it('@ a metà frase', () => {
    expect(findActiveMention('ciao @Fl, come va', 8)).toEqual({
      query: 'Fl',
      start: 5,
      end: 8,
    });
  });

  it('due menzioni: conta solo quella sotto il cursore (la seconda)', () => {
    const value = '@Thalia ciao @Fl';
    expect(findActiveMention(value, value.length)).toEqual({
      query: 'Fl',
      start: 13,
      end: 16,
    });
  });

  it('due menzioni: cursore sotto la prima', () => {
    expect(findActiveMention('@Thalia ciao @Flight', 7)).toEqual({
      query: 'Thalia',
      start: 0,
      end: 7,
    });
  });

  it('@ seguita da spazio: non attiva', () => {
    expect(findActiveMention('@ ', 2)).toBeNull();
    expect(findActiveMention('ciao @ ', 7)).toBeNull();
  });

  it('@ seguita da punteggiatura: non attiva', () => {
    expect(findActiveMention('@!', 2)).toBeNull();
    expect(findActiveMention('@Fl!', 4)).toBeNull();
    expect(findActiveMention('@Fl,', 4)).toBeNull();
  });

  it('@ preceduta da una lettera (email): non attiva', () => {
    expect(findActiveMention('a@b', 3)).toBeNull();
    expect(findActiveMention('mail a@Fl', 8)).toBeNull();
  });

  it('nessuna @: null', () => {
    expect(findActiveMention('ciao come va', 4)).toBeNull();
    expect(findActiveMention('', 0)).toBeNull();
  });

  it('più di 2 parole dopo la @: non attiva', () => {
    expect(findActiveMention('@Flight Agent cerca', 19)).toBeNull();
  });

  it('nome di 2 parole: attivo', () => {
    expect(findActiveMention('@Flight Agent', 13)).toEqual({
      query: 'Flight Agent',
      start: 0,
      end: 13,
    });
  });

  it('spazio finale in corso di digitazione: la query resta la parola scritta', () => {
    expect(findActiveMention('@Flight ', 8)).toEqual({
      query: 'Flight',
      start: 0,
      end: 8,
    });
  });

  it('query accentata accettata', () => {
    expect(findActiveMention('@Città', 6)).toEqual({
      query: 'Città',
      start: 0,
      end: 6,
    });
  });

  it('cursore oltre la fine viene limitato alla lunghezza', () => {
    expect(findActiveMention('@Fl', 99)).toEqual({ query: 'Fl', start: 0, end: 3 });
  });
});

describe('filterMentionBots', () => {
  it("query vuota = tutti i bot, nello stesso ordine", () => {
    expect(filterMentionBots(BOTS, '')).toEqual(BOTS);
    expect(filterMentionBots(BOTS, '   ')).toEqual(BOTS);
  });

  it("prefisso '@Fl' -> solo Flight Agent", () => {
    expect(filterMentionBots(BOTS, 'Fl')).toEqual([FLIGHT_AGENT]);
  });

  it('case-insensitive', () => {
    expect(filterMentionBots(BOTS, 'fLiGhT')).toEqual([FLIGHT_AGENT]);
    expect(filterMentionBots(BOTS, 'EINSTEIN')).toEqual([EINSTEIN_CARD]);
  });

  it('senza accenti: "citta" trova "Città Bot"', () => {
    expect(filterMentionBots([CITTA_BOT], 'citta')).toEqual([CITTA_BOT]);
    expect(filterMentionBots([CITTA_BOT], 'CITTÀ')).toEqual([CITTA_BOT]);
  });

  it('filtra per id oltre che per nome', () => {
    expect(filterMentionBots(BOTS, 'chief-travel')).toEqual([CHIEF_TRAVEL]);
    expect(filterMentionBots(BOTS, 'hotel-agent')).toEqual([HOTEL_AGENT]);
  });

  it('"chief" trova Thalia (Chief of Staff) e i 4 Chief di divisione', () => {
    expect(filterMentionBots(BOTS, 'chief')).toEqual([
      CHIEF_OF_STAFF_CARD,
      CHIEF_TRAVEL,
      CHIEF_SCUOLA,
      CHIEF_FAMIGLIA,
      CHIEF_MEDIA,
    ]);
  });

  it('"staff" trova solo Thalia', () => {
    expect(filterMentionBots(BOTS, 'staff')).toEqual([CHIEF_OF_STAFF_CARD]);
  });

  it('"tutti" non filtra i bot: nessun bot si chiama così', () => {
    // La voce "Tutti i bot" è separata (matchesAllRow), non un filtro.
    expect(filterMentionBots(BOTS, 'tutti')).toEqual([]);
  });

  it('nessun match -> lista vuota', () => {
    expect(filterMentionBots(BOTS, 'zzz')).toEqual([]);
  });
});

describe('matchesAllRow / conteggi righe', () => {
  it('voce Tutti con query vuota o prefisso di "tutti"', () => {
    expect(matchesAllRow('')).toBe(true);
    expect(matchesAllRow('t')).toBe(true);
    expect(matchesAllRow('tu')).toBe(true);
    expect(matchesAllRow('tutti')).toBe(true);
    expect(matchesAllRow('TUTTI')).toBe(true);
  });

  it('nessuna voce Tutti con altre query', () => {
    expect(matchesAllRow('fl')).toBe(false);
    expect(matchesAllRow('tuttix')).toBe(false);
  });

  it('allRowOffset e mentionMenuRowCount coerenti col menu', () => {
    expect(allRowOffset('')).toBe(1);
    expect(allRowOffset('fl')).toBe(0);
    // query '': tutti i bot indirizzabili (BOTS.length) + voce Tutti;
    // 'fl': solo Flight Agent. Il conteggio deriva da BOTS così resta
    // valido quando Einstein crea nuove divisioni.
    expect(mentionMenuRowCount(BOTS, '')).toBe(BOTS.length + 1);
    expect(mentionMenuRowCount(BOTS, 'fl')).toBe(1);
  });
});

describe('insertMention', () => {
  it('sostituisce @query con @Nome e mette il cursore dopo lo spazio finale', () => {
    const r = insertMention('ciao @Fl come va', { start: 5, end: 8 }, 'Flight Agent');
    expect(r.value).toBe('ciao @Flight Agent come va');
    // Lo spazio dopo la menzione c'era già: non duplicato, cursore prima di esso.
    expect(r.cursorPos).toBe(5 + '@Flight Agent'.length);
    expect(r.value[r.cursorPos]).toBe(' ');
  });

  it('@ a inizio stringa', () => {
    const r = insertMention('@Th', { start: 0, end: 3 }, 'Thalia');
    expect(r).toEqual({ value: '@Thalia ', cursorPos: 8 });
  });

  it('@ vuota: inserisce comunque il nome', () => {
    const r = insertMention('@', { start: 0, end: 1 }, 'Einstein');
    expect(r).toEqual({ value: '@Einstein ', cursorPos: 10 });
  });

  it('testo dopo il cursore preservato', () => {
    const r = insertMention('@Fl cerca volo', { start: 0, end: 3 }, 'Flight Agent');
    expect(r.value).toBe('@Flight Agent cerca volo');
    expect(r.cursorPos).toBe('@Flight Agent'.length);
  });
});

describe('moveHighlight', () => {
  it('avanti e indietro senza wrap', () => {
    expect(moveHighlight(0, 1, 5)).toBe(1);
    expect(moveHighlight(2, -1, 5)).toBe(1);
  });

  it("wrap-around: dall'ultima riga alla prima e viceversa", () => {
    expect(moveHighlight(4, 1, 5)).toBe(0);
    expect(moveHighlight(0, -1, 5)).toBe(4);
  });

  it('da nessuna riga evidenziata (-1): giù -> 0, su -> ultima', () => {
    expect(moveHighlight(-1, 1, 5)).toBe(0);
    expect(moveHighlight(-1, -1, 5)).toBe(4);
  });

  it('count 0 -> 0 (menu vuoto)', () => {
    expect(moveHighlight(0, 1, 0)).toBe(0);
  });
});

describe('handleMentionKeyDown', () => {
  it('ArrowDown sposta giù con wrap, ArrowUp sposta su con wrap', () => {
    const onMove = vi.fn();
    expect(
      handleMentionKeyDown({
        key: 'ArrowDown',
        highlightedIndex: 4,
        itemCount: 5,
        onMove,
        onConfirm: vi.fn(),
        onClose: vi.fn(),
      }),
    ).toBe(true);
    expect(onMove).toHaveBeenCalledWith(0);

    onMove.mockClear();
    expect(
      handleMentionKeyDown({
        key: 'ArrowUp',
        highlightedIndex: 0,
        itemCount: 5,
        onMove,
        onConfirm: vi.fn(),
        onClose: vi.fn(),
      }),
    ).toBe(true);
    expect(onMove).toHaveBeenCalledWith(4);
  });

  it('Enter e Tab confermano la riga evidenziata', () => {
    for (const key of ['Enter', 'Tab']) {
      const onConfirm = vi.fn();
      expect(
        handleMentionKeyDown({
          key,
          highlightedIndex: 2,
          itemCount: 5,
          onMove: vi.fn(),
          onConfirm,
          onClose: vi.fn(),
        }),
      ).toBe(true);
      expect(onConfirm).toHaveBeenCalledWith(2);
    }
  });

  it('Enter senza riga evidenziata non consuma il tasto (il padre invia)', () => {
    const onConfirm = vi.fn();
    expect(
      handleMentionKeyDown({
        key: 'Enter',
        highlightedIndex: -1,
        itemCount: 5,
        onMove: vi.fn(),
        onConfirm,
        onClose: vi.fn(),
      }),
    ).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Escape chiude il menu', () => {
    const onClose = vi.fn();
    expect(
      handleMentionKeyDown({
        key: 'Escape',
        highlightedIndex: 0,
        itemCount: 5,
        onMove: vi.fn(),
        onConfirm: vi.fn(),
        onClose,
      }),
    ).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('altri tasti non consumati', () => {
    expect(
      handleMentionKeyDown({
        key: 'a',
        highlightedIndex: 0,
        itemCount: 5,
        onMove: vi.fn(),
        onConfirm: vi.fn(),
        onClose: vi.fn(),
      }),
    ).toBe(false);
  });
});

