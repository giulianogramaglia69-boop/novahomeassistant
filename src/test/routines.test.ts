// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_ROUTINES,
  ROUTINES_STORAGE_KEY,
  isRoutineDue,
  isValidRoutine,
  loadLastFired,
  loadRoutines,
  resolveSceneActions,
  saveLastFired,
  saveRoutines,
  type Routine,
} from '@/lib/routines';

function timeRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: 'test-time',
    name: 'Test oraria',
    description: 'Routine di test',
    enabled: true,
    trigger: { kind: 'time', time: '07:00' },
    actions: [],
    approvedByUser: true,
    ...overrides,
  };
}

function deviceRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: 'test-device',
    name: 'Test device',
    description: 'Routine di test',
    enabled: true,
    trigger: { kind: 'device', deviceId: 'samsung-tv', state: 'online' },
    actions: [{ deviceId: 'samsung-tv', action: 'power', params: { want: 'on' } }],
    approvedByUser: true,
    ...overrides,
  };
}

// 2026-11-30 è lunedì, 2026-12-01 è martedì (verificato con `date`).
const MON_0700 = new Date(2026, 10, 30, 7, 0, 0);
const MON_0659 = new Date(2026, 10, 30, 6, 59, 0);
const MON_0730 = new Date(2026, 10, 30, 7, 30, 0);
const MON_0705 = new Date(2026, 10, 30, 7, 5, 0).getTime();
const TUE_0700 = new Date(2026, 11, 1, 7, 0, 0);

describe('isRoutineDue — trigger orario', () => {
  it('scatta all’orario esatto, mai scattata', () => {
    expect(isRoutineDue(timeRoutine(), MON_0700, null)).toBe(true);
  });

  it('non scatta prima dell’orario', () => {
    expect(isRoutineDue(timeRoutine(), MON_0659, null)).toBe(false);
  });

  it('scatta al primo controllo dopo l’orario, entro la finestra di 60 minuti', () => {
    expect(isRoutineDue(timeRoutine(), MON_0730, null)).toBe(true);
  });

  it('non scatta ore dopo l’orario (app aperta alle 20:00: "Buongiorno" persa per oggi)', () => {
    const MON_2000 = new Date(2026, 10, 30, 20, 0, 0);
    expect(isRoutineDue(timeRoutine(), MON_2000, null)).toBe(false);
  });

  it('scatta una sola volta al giorno', () => {
    expect(isRoutineDue(timeRoutine(), MON_0730, MON_0705)).toBe(false);
  });

  it('scatta di nuovo il giorno dopo', () => {
    expect(isRoutineDue(timeRoutine(), TUE_0700, MON_0705)).toBe(true);
  });

  it('routine disabilitata non scatta mai', () => {
    expect(isRoutineDue(timeRoutine({ enabled: false }), MON_0730, null)).toBe(false);
  });

  it('rispetta i giorni: lunedì sì, martedì no (days [1])', () => {
    const r = timeRoutine({ trigger: { kind: 'time', time: '07:00', days: [1] } });
    expect(isRoutineDue(r, MON_0700, null)).toBe(true);
    expect(isRoutineDue(r, TUE_0700, null)).toBe(false);
  });

  it('orario malformato non scatta', () => {
    const r = timeRoutine({ trigger: { kind: 'time', time: '25:00' } });
    expect(isRoutineDue(r, MON_0730, null)).toBe(false);
  });
});

describe('isRoutineDue — trigger device (cambio di stato)', () => {
  it('non scatta al primo controllo (stato precedente sconosciuto)', () => {
    expect(
      isRoutineDue(deviceRoutine(), MON_0700, null, { current: 'online', lastKnown: null }),
    ).toBe(false);
  });

  it('scatta sul cambio offline → online', () => {
    expect(
      isRoutineDue(deviceRoutine(), MON_0700, null, { current: 'online', lastKnown: 'offline' }),
    ).toBe(true);
  });

  it('non scatta senza cambio (online → online)', () => {
    expect(
      isRoutineDue(deviceRoutine(), MON_0700, null, { current: 'online', lastKnown: 'online' }),
    ).toBe(false);
  });

  it('non scatta se entra nello stato opposto (online → offline, atteso online)', () => {
    expect(
      isRoutineDue(deviceRoutine(), MON_0700, null, { current: 'offline', lastKnown: 'online' }),
    ).toBe(false);
  });

  it('scatta sullo spegnimento se lo stato atteso è offline', () => {
    const r = deviceRoutine({
      trigger: { kind: 'device', deviceId: 'samsung-tv', state: 'offline' },
    });
    expect(
      isRoutineDue(r, MON_0700, null, { current: 'offline', lastKnown: 'online' }),
    ).toBe(true);
  });

  it('routine disabilitata non scatta mai, nemmeno sul cambio', () => {
    expect(
      isRoutineDue(deviceRoutine({ enabled: false }), MON_0700, null, {
        current: 'online',
        lastKnown: 'offline',
      }),
    ).toBe(false);
  });

  it('anti-rimbalzo: non riscatta entro 60 s dallo scatto', () => {
    const now = new Date(2026, 10, 30, 7, 0, 30);
    expect(
      isRoutineDue(deviceRoutine(), now, now.getTime() - 30_000, {
        current: 'online',
        lastKnown: 'offline',
      }),
    ).toBe(false);
    expect(
      isRoutineDue(deviceRoutine(), now, now.getTime() - 61_000, {
        current: 'online',
        lastKnown: 'offline',
      }),
    ).toBe(true);
  });

  it('senza stato device passato non scatta', () => {
    expect(isRoutineDue(deviceRoutine(), MON_0700, null)).toBe(false);
  });
});

describe('resolveSceneActions — scene → azioni ponte reali', () => {
  it('cinema → TV on', () => {
    expect(resolveSceneActions('cinema')).toEqual([
      { deviceId: 'samsung-tv', action: 'power', params: { want: 'on' } },
    ]);
  });

  it('esco → TV off', () => {
    expect(resolveSceneActions('esco')).toEqual([
      { deviceId: 'samsung-tv', action: 'power', params: { want: 'off' } },
    ]);
  });

  it('sera e mattino non hanno azioni ponte (solo luci locali)', () => {
    expect(resolveSceneActions('sera')).toEqual([]);
    expect(resolveSceneActions('mattino')).toEqual([]);
  });

  it('lavaggio non ha azioni ponte (lavatrice senza API locale)', () => {
    expect(resolveSceneActions('lavaggio')).toEqual([]);
  });

  it('scena sconosciuta → []', () => {
    expect(resolveSceneActions('inesistente')).toEqual([]);
  });
});

describe('routine predefinite', () => {
  it('sono tre, tutte disattive di default', () => {
    expect(DEFAULT_ROUTINES.map((r) => r.id)).toEqual(['buongiorno', 'cinema', 'spegni-tutto']);
    expect(DEFAULT_ROUTINES.every((r) => r.enabled === false)).toBe(true);
    expect(DEFAULT_ROUTINES.every((r) => r.approvedByUser === false)).toBe(true);
  });

  it('buongiorno: solo riepilogo, nessuna azione ponte', () => {
    expect(DEFAULT_ROUTINES[0].actions).toEqual([]);
  });

  it('spegni-tutto: spegne la TV a mezzanotte', () => {
    const r = DEFAULT_ROUTINES[2];
    expect(r.trigger).toEqual({ kind: 'time', time: '00:00' });
    expect(r.actions).toEqual([
      { deviceId: 'samsung-tv', action: 'power', params: { want: 'off' } },
    ]);
  });
});

describe('persistenza localStorage (nova-routines)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('senza chiave → predefinite', () => {
    expect(loadRoutines().map((r) => r.id)).toEqual(['buongiorno', 'cinema', 'spegni-tutto']);
  });

  it('save/load round-trip', () => {
    const custom = [timeRoutine({ id: 'mia', name: 'Mia routine' })];
    saveRoutines(custom);
    expect(loadRoutines()).toEqual(custom);
  });

  it('JSON malformato → predefinite', () => {
    localStorage.setItem(ROUTINES_STORAGE_KEY, '{non-json');
    expect(loadRoutines().map((r) => r.id)).toEqual(['buongiorno', 'cinema', 'spegni-tutto']);
  });

  it('voce malformata scartata, voce valida tenuta', () => {
    const valid = timeRoutine({ id: 'valida' });
    localStorage.setItem(
      ROUTINES_STORAGE_KEY,
      JSON.stringify([valid, { id: 'rotta', enabled: 'sì' }, 'stringa', null]),
    );
    expect(loadRoutines()).toEqual([valid]);
  });

  it('array vuoto o tutto malformato → predefinite (mai pannello vuoto)', () => {
    localStorage.setItem(ROUTINES_STORAGE_KEY, JSON.stringify([{ no: true }]));
    expect(loadRoutines().map((r) => r.id)).toEqual(['buongiorno', 'cinema', 'spegni-tutto']);
  });

  it('isValidRoutine rifiuta trigger orario malformato e azioni senza device', () => {
    expect(isValidRoutine(timeRoutine({ trigger: { kind: 'time', time: '7:00' } }))).toBe(false);
    expect(
      isValidRoutine(timeRoutine({ actions: [{ deviceId: '', action: 'power' }] })),
    ).toBe(false);
    expect(isValidRoutine(timeRoutine())).toBe(true);
  });

  it('lastFired: save/load round-trip, valori malformati scartati', () => {
    saveLastFired({ buongiorno: MON_0705, cinema: 123 });
    expect(loadLastFired()).toEqual({ buongiorno: MON_0705, cinema: 123 });
    localStorage.setItem(
      'nova-routines-fired',
      JSON.stringify({ buongiorno: MON_0705, rotta: 'ieri', altra: null }),
    );
    expect(loadLastFired()).toEqual({ buongiorno: MON_0705 });
  });
});
