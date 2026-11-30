// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildDailyDiary, type DailyDiaryInput } from '@/lib/diary';

function base(over: Partial<DailyDiaryInput> = {}): DailyDiaryInput {
  return {
    profileName: 'Giuliano',
    hour: 21,
    completedReminders: [],
    completedPlans: [],
    openRemindersDueTomorrow: [],
    eventsTomorrow: [],
    offlineDevices: [],
    watchedTripsDue: [],
    isFridayTomorrow: false,
    ...over,
  };
}

describe('buildDailyDiary', () => {
  it('giorno pieno: completati + domani con lezione venerdì + watchlist in alert', () => {
    const text = buildDailyDiary(
      base({
        completedReminders: ['Comprare il latte', 'Chiamare la nonna'],
        completedPlans: [{ botName: 'Flight Agent', title: 'Roma 11–12 dic' }],
        openRemindersDueTomorrow: ['Preparare lo zaino'],
        eventsTomorrow: [{ title: 'Verifica di matematica', startTime: '09:00' }],
        offlineDevices: ['Chromecast'],
        watchedTripsDue: ['Palermo→Roma 11–12 dic — prezzo sotto soglia'],
        isFridayTomorrow: true,
      }),
    );
    expect(text).toContain('Buonasera, Giuliano:');
    expect(text).toContain('hai completato 2 promemoria');
    expect(text).toContain('Flight Agent ha completato «Roma 11–12 dic»');
    expect(text).toContain('«Verifica di matematica» alle 09:00');
    expect(text).toContain('scade 1 promemoria');
    expect(text).toContain('Domani è venerdì: ricorda la lezione Cambridge One.');
    expect(text).toContain('Chromecast non risponde');
    expect(text).toContain('1 viaggio in watchlist da riverificare');
    expect(text).toContain('Palermo→Roma 11–12 dic — prezzo sotto soglia');
    expect(text).not.toContain('niente da segnalare');
  });

  it('giorno vuoto: testo onesto, niente sezioni inventate', () => {
    const text = buildDailyDiary(base());
    expect(text).toBe("Buonasera, Giuliano: oggi non c'è niente da segnalare.");
    expect(text).not.toContain('✓');
    expect(text).not.toContain('Cambridge');
  });

  it('solo promemoria completati: domani non inventato', () => {
    const text = buildDailyDiary(
      base({ completedReminders: ['Comprare il latte'] }),
    );
    expect(text).toContain('hai completato 1 promemoria');
    expect(text).toContain('✓ Comprare il latte');
    expect(text).not.toContain('nessun promemoria completato');
    expect(text).not.toContain('Domani');
    expect(text).not.toContain('Cambridge');
    expect(text).not.toContain('niente da segnalare');
  });

  it('domani senza lezione: nessuna menzione Cambridge', () => {
    const text = buildDailyDiary(
      base({
        eventsTomorrow: [{ title: 'Allenamento', startTime: '17:00' }],
        isFridayTomorrow: false,
      }),
    );
    expect(text).toContain('«Allenamento» alle 17:00');
    expect(text).not.toContain('Cambridge');
    expect(text).toContain('nessun promemoria completato');
  });

  it('più eventi domani: primo + conteggio degli altri', () => {
    const text = buildDailyDiary(
      base({
        eventsTomorrow: [
          { title: 'Scuola', startTime: '08:00' },
          { title: 'Palestra', startTime: '17:00' },
          { title: 'Cena', startTime: '20:00' },
        ],
      }),
    );
    expect(text).toContain('«Scuola» alle 08:00 e altri 2 impegni');
  });

  it('più dispositivi offline: elenco con "e"', () => {
    const text = buildDailyDiary(
      base({ offlineDevices: ['TV Samsung', 'Chromecast'] }),
    );
    expect(text).toContain('TV Samsung e Chromecast non rispondono al momento');
  });
});
