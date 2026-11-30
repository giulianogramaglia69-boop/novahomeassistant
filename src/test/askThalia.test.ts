// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { buildAskThaliaMessage } from '@/lib/agents/askThalia';
import { buildCheckRequestMessage, createWatchedTrip } from '@/lib/travel/watchlist';

describe('buildAskThaliaMessage', () => {
  it('compone "Thalia, <topic>"', () => {
    expect(buildAskThaliaMessage('controlla i prezzi per Palermo→Roma 11 dic–12 dic')).toBe(
      'Thalia, controlla i prezzi per Palermo→Roma 11 dic–12 dic',
    );
  });

  it('aggiunge il dettaglio dopo il topic, separato da uno spazio', () => {
    expect(buildAskThaliaMessage('controlla i prezzi per Palermo→Roma 11 dic–12 dic', '(soglia 100 €)')).toBe(
      'Thalia, controlla i prezzi per Palermo→Roma 11 dic–12 dic (soglia 100 €)',
    );
  });

  it('senza dettaglio non lascia spazi finali', () => {
    expect(buildAskThaliaMessage('controlla i prezzi', undefined)).toBe('Thalia, controlla i prezzi');
    expect(buildAskThaliaMessage('controlla i prezzi', '   ')).toBe('Thalia, controlla i prezzi');
  });

  it('tollera spazi extra in input', () => {
    expect(buildAskThaliaMessage('  controlla i prezzi  ', '  (soglia 100 €)  ')).toBe(
      'Thalia, controlla i prezzi (soglia 100 €)',
    );
  });

  it('topic vuoto → solo il nome', () => {
    expect(buildAskThaliaMessage('   ')).toBe('Thalia');
  });
});

describe('buildCheckRequestMessage usa buildAskThaliaMessage (output invariato)', () => {
  it('volo con soglia: output identico a prima del refactor', () => {
    const msg = buildCheckRequestMessage(
      createWatchedTrip({
        kind: 'flight',
        origin: 'Palermo',
        destination: 'Roma',
        departDate: '2026-12-11',
        returnDate: '2026-12-12',
        targetPrice: 100,
      }),
    );
    expect(msg).toBe('Thalia, controlla i prezzi per Palermo→Roma 11 dic–12 dic (soglia 100 €)');
  });

  it('hotel senza soglia: output identico a prima del refactor', () => {
    const msg = buildCheckRequestMessage(
      createWatchedTrip({
        kind: 'hotel',
        origin: 'Palermo',
        destination: 'Roma',
        departDate: '2026-12-11',
        returnDate: '2026-12-12',
      }),
    );
    expect(msg).toBe('Thalia, controlla i prezzi degli hotel a Roma dal 11 dic–12 dic');
  });
});
