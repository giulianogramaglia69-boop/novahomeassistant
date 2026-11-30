// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildMorningSummary, type MorningSummaryInput } from '@/lib/morningSummary';

function base(over: Partial<MorningSummaryInput> = {}): MorningSummaryInput {
  return {
    profileName: 'Giuliano',
    weather: { description: 'Sereno', temperature: 18, city: 'Agrigento' },
    eventsToday: [],
    openReminders: [],
    offlineDevices: [],
    hour: 8,
    ...over,
  };
}

describe('buildMorningSummary', () => {
  it('giornata vuota: saluto + meteo + tutto a posto', () => {
    const text = buildMorningSummary(base());
    expect(text).toBe(
      'Buongiorno, Giuliano: a Agrigento il cielo è sereno con 18°C. ' +
        'Oggi non ha impegni in agenda e non ci sono promemoria aperti.',
    );
  });

  it('con un evento e promemoria aperti', () => {
    const text = buildMorningSummary(
      base({
        eventsToday: [{ title: 'Verifica di matematica', startTime: '09:00' }],
        openReminders: ['Comprare il latte', 'Chiamare la nonna'],
      }),
    );
    expect(text).toContain('Buongiorno, Giuliano:');
    expect(text).toContain('«Verifica di matematica» alle 09:00');
    expect(text).toContain('restano 2 promemoria aperti');
    expect(text).not.toContain('non risponde');
  });

  it('con più eventi conta solo il primo e gli altri', () => {
    const text = buildMorningSummary(
      base({
        eventsToday: [
          { title: 'Scuola', startTime: '08:00' },
          { title: 'Palestra', startTime: '17:00' },
          { title: 'Cena', startTime: '20:00' },
        ],
      }),
    );
    expect(text).toContain('«Scuola» alle 08:00 e altri 2 impegni');
  });

  it('con un dispositivo offline aggiunge la terza frase', () => {
    const text = buildMorningSummary(base({ offlineDevices: ['TV Samsung'] }));
    expect(text).toContain('Segnalo che TV Samsung non risponde al momento.');
    expect(text.split('.').filter(Boolean).length).toBe(3);
  });

  it('con più dispositivi offline li elenca', () => {
    const text = buildMorningSummary(base({ offlineDevices: ['TV Samsung', 'Chromecast'] }));
    expect(text).toContain('Segnalo che TV Samsung e Chromecast non rispondono al momento.');
  });

  it('senza meteo lo dice onestamente', () => {
    const text = buildMorningSummary(base({ weather: null }));
    expect(text).toContain('il meteo non è ancora disponibile.');
  });

  it('saluto pomeridiano dopo le 12', () => {
    const text = buildMorningSummary(base({ hour: 15 }));
    expect(text.startsWith('Buon pomeriggio, Giuliano:')).toBe(true);
  });
});
