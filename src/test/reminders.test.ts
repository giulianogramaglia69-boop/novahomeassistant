// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// HomeSummary importa useNovaItems → client Supabase: stesso stub di
// homeSummary.test.ts per testare la funzione pura senza rete.
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    channel: () => ({ on: () => ({ subscribe: () => {} }), subscribe: () => {} }),
    removeChannel: () => {},
    from: () => ({
      select: () => ({
        eq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [] }) }) }),
      }),
    }),
  },
}));

import {
  getDueStatus,
  formatDueDate,
  parseDueInput,
  dueDateToInputValue,
  dueTimeToInputValue,
  loadDueDateFallback,
  saveDueDateFallback,
  removeDueDateFallback,
} from '@/lib/reminders';
import {
  isIOSDevice,
  isIOSWithoutSpeechRecognition,
} from '@/hooks/useSpeechInput';
import { buildHomeSummary, HomeSummaryInput } from '@/components/nova/HomeSummary';
import { Reminder } from '@/lib/types';

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPAD_OS13_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1';
const CHROME_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function isoFromNow(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function rem(id: string, text: string, dueDate?: string | null, done = false): Reminder {
  return { id, text, done, createdAt: '10:00', dueDate };
}

function base(over: Partial<HomeSummaryInput> = {}): HomeSummaryInput {
  return {
    reminders: [],
    shoppingItems: [],
    upcomingEvents: [],
    boardPosts: [],
    bridgeDevices: [],
    bridgeConfigured: true,
    bridgeError: null,
    ...over,
  };
}

describe('getDueStatus', () => {
  it('none senza scadenza', () => {
    expect(getDueStatus(null)).toBe('none');
    expect(getDueStatus(undefined)).toBe('none');
    expect(getDueStatus('non-una-data')).toBe('none');
  });

  it('overdue se la scadenza è passata', () => {
    expect(getDueStatus(isoFromNow(-HOUR))).toBe('overdue');
    expect(getDueStatus(isoFromNow(-3 * DAY))).toBe('overdue');
  });

  it('dueToday se scade oggi ma l\'ora è futura', () => {
    expect(getDueStatus(isoFromNow(2 * HOUR))).toBe('dueToday');
  });

  it('upcoming se scade in un giorno futuro', () => {
    expect(getDueStatus(isoFromNow(2 * DAY))).toBe('upcoming');
  });

  it('rispetta il parametro now (non solo l\'orologio reale)', () => {
    const now = new Date('2026-11-30T12:00:00');
    expect(getDueStatus('2026-11-30T18:00:00', now)).toBe('dueToday');
    expect(getDueStatus('2026-11-30T11:00:00', now)).toBe('overdue');
    expect(getDueStatus('2026-12-05T09:00:00', now)).toBe('upcoming');
  });
});

describe('formatDueDate', () => {
  it('vuoto senza scadenza', () => {
    expect(formatDueDate(null)).toBe('');
  });

  it('oggi / domani con l\'ora', () => {
    const now = new Date('2026-11-30T12:00:00');
    expect(formatDueDate('2026-11-30T18:30:00', now)).toBe('oggi alle 18:30');
    expect(formatDueDate('2026-12-01T09:00:00', now)).toBe('domani alle 09:00');
    expect(formatDueDate('2026-11-30T11:00:00', now)).toBe('scaduto oggi alle 11:00');
    expect(formatDueDate('2026-11-29T18:30:00', now)).toBe('scaduto ieri alle 18:30');
  });

  it('giorno futuro con data breve italiana', () => {
    const now = new Date('2026-11-30T12:00:00');
    expect(formatDueDate('2026-12-05T09:00:00', now)).toContain('dic');
    expect(formatDueDate('2026-12-05T09:00:00', now)).toContain('09:00');
  });
});

describe('parseDueInput / due*ToInputValue', () => {
  it('data+ora → ISO locale (mai UTC)', () => {
    const iso = parseDueInput('2026-12-04', '18:30');
    expect(iso).not.toBeNull();
    const d = new Date(iso!);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(4);
    expect(d.getHours()).toBe(18);
    expect(d.getMinutes()).toBe(30);
  });

  it('ora vuota → 09:00', () => {
    const iso = parseDueInput('2026-12-04', '');
    expect(new Date(iso!).getHours()).toBe(9);
  });

  it('data vuota o malformata → null', () => {
    expect(parseDueInput('', '18:30')).toBeNull();
    expect(parseDueInput('04/12/2026', '18:30')).toBeNull();
  });

  it('round-trip con i valori per gli input date/time', () => {
    const iso = parseDueInput('2026-12-04', '18:30');
    expect(dueDateToInputValue(iso)).toBe('2026-12-04');
    expect(dueTimeToInputValue(iso)).toBe('18:30');
    expect(dueDateToInputValue(null)).toBe('');
    expect(dueTimeToInputValue(null)).toBe('');
  });
});

describe('fallback localStorage dueDate', () => {
  beforeEach(() => localStorage.clear());

  it('salva, rilegge e rimuove per id', () => {
    expect(loadDueDateFallback('abc')).toBeNull();
    saveDueDateFallback('abc', '2026-12-04T18:30:00.000Z');
    expect(loadDueDateFallback('abc')).toBe('2026-12-04T18:30:00.000Z');
    removeDueDateFallback('abc');
    expect(loadDueDateFallback('abc')).toBeNull();
  });

  it('chiavi separate per id diversi', () => {
    saveDueDateFallback('a', '2026-12-04T18:30:00.000Z');
    saveDueDateFallback('b', '2026-12-05T09:00:00.000Z');
    expect(loadDueDateFallback('a')).toBe('2026-12-04T18:30:00.000Z');
    expect(loadDueDateFallback('b')).toBe('2026-12-05T09:00:00.000Z');
  });

  it('salvare null cancella', () => {
    saveDueDateFallback('a', '2026-12-04T18:30:00.000Z');
    saveDueDateFallback('a', null);
    expect(loadDueDateFallback('a')).toBeNull();
  });
});

describe('rilevamento iOS senza SpeechRecognition', () => {
  it('riconosce iPhone, iPad (anche iPadOS che si finge Mac) e iPod', () => {
    expect(isIOSDevice(IPHONE_UA)).toBe(true);
    expect(isIOSDevice(IPAD_OS13_UA)).toBe(true);
    expect(isIOSDevice('Mozilla/5.0 (iPod touch; CPU iPhone OS 16_0 like Mac OS X)')).toBe(true);
  });

  it('non scambia desktop e Android per iOS', () => {
    expect(isIOSDevice(CHROME_DESKTOP_UA)).toBe(false);
    expect(isIOSDevice(ANDROID_UA)).toBe(false);
  });

  it('iOS senza SR → suggerimento; con SR o non-iOS → niente', () => {
    expect(isIOSWithoutSpeechRecognition(IPHONE_UA, false)).toBe(true);
    expect(isIOSWithoutSpeechRecognition(IPHONE_UA, true)).toBe(false);
    expect(isIOSWithoutSpeechRecognition(CHROME_DESKTOP_UA, false)).toBe(false);
    expect(isIOSWithoutSpeechRecognition(ANDROID_UA, false)).toBe(false);
    expect(isIOSWithoutSpeechRecognition(ANDROID_UA, true)).toBe(false);
  });
});

describe('buildHomeSummary con scadenze', () => {
  it('banner: scaduto e scade-oggi con testo, prima del conteggio generico', () => {
    const s = buildHomeSummary(base({
      reminders: [
        rem('1', 'Pagare la bolletta', isoFromNow(-HOUR)),
        rem('2', 'Chiamare la nonna', isoFromNow(2 * HOUR)),
        rem('3', 'Senza scadenza'),
        rem('4', 'Già fatto e scaduto', isoFromNow(-DAY), true),
      ],
    }));
    expect(s.overdueReminderTexts).toEqual(['Pagare la bolletta']);
    expect(s.dueTodayReminderTexts).toEqual(['Chiamare la nonna']);
    expect(s.bannerIssues[0]).toContain('scaduto');
    expect(s.bannerIssues[0]).toContain('Pagare la bolletta');
    expect(s.bannerIssues[1]).toContain('Scade oggi');
    expect(s.bannerIssues[1]).toContain('Chiamare la nonna');
    expect(s.allClear).toBe(false);
  });

  it('più scaduti → riga di conteggio, non i testi', () => {
    const s = buildHomeSummary(base({
      reminders: [
        rem('1', 'A', isoFromNow(-HOUR)),
        rem('2', 'B', isoFromNow(-2 * HOUR)),
      ],
    }));
    expect(s.bannerIssues[0]).toContain('2 promemoria scaduti');
  });

  it('scadenza futura (non oggi) non entra nel banner', () => {
    const s = buildHomeSummary(base({
      reminders: [rem('1', 'Tra una settimana', isoFromNow(7 * DAY))],
    }));
    expect(s.overdueReminderTexts).toEqual([]);
    expect(s.dueTodayReminderTexts).toEqual([]);
    expect(s.bannerIssues).toEqual(['1 promemoria aperto']);
  });

  it('senza promemoria il banner resta tutto-a-posto', () => {
    const s = buildHomeSummary(base({}));
    expect(s.allClear).toBe(true);
    expect(s.bannerIssues).toEqual([]);
  });
});
