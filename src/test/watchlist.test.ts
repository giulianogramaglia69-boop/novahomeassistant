// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  WATCHLIST_KEY,
  addWatchedTrip,
  buildCheckRequestMessage,
  createWatchedTrip,
  dueForCheck,
  isAlert,
  loadWatchlist,
  recordVerifiedPrice,
  removeWatchedTrip,
  saveWatchlist,
  updateWatchedTrip,
  validateVerifiedPrice,
  type NewWatchedTrip,
  type WatchedTrip,
} from '@/lib/travel/watchlist';

const FLIGHT: NewWatchedTrip = {
  kind: 'flight',
  origin: 'Palermo',
  destination: 'Roma',
  departDate: '2026-12-11',
  returnDate: '2026-12-12',
  targetPrice: 100,
};

const HOTEL: NewWatchedTrip = {
  kind: 'hotel',
  origin: 'Palermo',
  destination: 'Roma',
  departDate: '2026-12-11',
  returnDate: '2026-12-12',
};

function verifiedFlight(price = 80): WatchedTrip {
  return recordVerifiedPrice(createWatchedTrip(FLIGHT), {
    price,
    checkedAt: '2026-11-30',
    source: 'Google Flights',
  });
}

beforeEach(() => {
  localStorage.clear();
});

describe('watchlist CRUD', () => {
  it('aggiunge un viaggio alla lista', () => {
    const list = addWatchedTrip([], FLIGHT);
    expect(list).toHaveLength(1);
    expect(list[0].origin).toBe('Palermo');
    expect(list[0].destination).toBe('Roma');
    expect(list[0].departDate).toBe('2026-12-11');
    expect(list[0].returnDate).toBe('2026-12-12');
    expect(list[0].targetPrice).toBe(100);
  });

  it('rimuove un viaggio per id', () => {
    const list = addWatchedTrip(addWatchedTrip([], FLIGHT), HOTEL);
    const kept = removeWatchedTrip(list, list[0].id);
    expect(kept).toHaveLength(1);
    expect(kept[0].kind).toBe('hotel');
  });

  it('aggiorna soglia e note senza toccare i campi verificati', () => {
    const trip = verifiedFlight();
    const updated = updateWatchedTrip([trip], trip.id, { targetPrice: 60, notes: 'solo bagaglio a mano' });
    expect(updated[0].targetPrice).toBe(60);
    expect(updated[0].notes).toBe('solo bagaglio a mano');
    expect(updated[0].lastCheckedPrice).toBe(80);
    expect(updated[0].lastCheckedAt).toBe('2026-11-30');
    expect(updated[0].lastCheckedSource).toBe('Google Flights');
  });

  it('toglie la soglia con null', () => {
    const trip = createWatchedTrip(FLIGHT);
    const updated = updateWatchedTrip([trip], trip.id, { targetPrice: null });
    expect(updated[0].targetPrice).toBeUndefined();
  });

  it('rifiuta date non valide e ritorno prima della partenza', () => {
    expect(() => createWatchedTrip({ ...FLIGHT, departDate: '11/12/2026' })).toThrow();
    expect(() => createWatchedTrip({ ...FLIGHT, returnDate: '2026-12-10' })).toThrow();
    expect(() => createWatchedTrip({ ...FLIGHT, origin: '  ' })).toThrow();
  });

  it('persiste in localStorage e ricarica solo voci valide', () => {
    const list = addWatchedTrip([], FLIGHT);
    saveWatchlist(list);
    expect(loadWatchlist()).toEqual(list);
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify([{ id: 'x' }, ...list, 'no']));
    expect(loadWatchlist()).toEqual(list);
  });

  it('loadWatchlist non esplode con JSON rotto', () => {
    localStorage.setItem(WATCHLIST_KEY, '{rotto');
    expect(loadWatchlist()).toEqual([]);
  });
});

describe('regola di avviso', () => {
  it('prezzo verificato sotto soglia → alert', () => {
    expect(isAlert(verifiedFlight(80))).toBe(true);
  });

  it('prezzo verificato uguale alla soglia → alert', () => {
    expect(isAlert(verifiedFlight(100))).toBe(true);
  });

  it('prezzo verificato sopra soglia → nessun alert', () => {
    expect(isAlert(verifiedFlight(120))).toBe(false);
  });

  it('senza prezzo verificato → mai alert, anche con soglia', () => {
    expect(isAlert(createWatchedTrip(FLIGHT))).toBe(false);
  });

  it('senza soglia → mai alert, anche con prezzo verificato', () => {
    const trip = recordVerifiedPrice(createWatchedTrip({ ...FLIGHT, targetPrice: undefined }), {
      price: 50,
      checkedAt: '2026-11-30',
      source: 'Google Flights',
    });
    expect(isAlert(trip)).toBe(false);
  });
});

describe('dueForCheck', () => {
  it('mai verificato → da controllare', () => {
    expect(dueForCheck(createWatchedTrip(FLIGHT))).toBe(true);
  });

  it('verificato oggi → non da controllare', () => {
    const trip = verifiedFlight();
    expect(dueForCheck(trip, new Date('2026-11-30T12:00:00Z'))).toBe(false);
  });

  it('verificato più di 3 giorni fa → da riverificare', () => {
    const trip = verifiedFlight();
    expect(dueForCheck(trip, new Date('2026-12-04T12:00:00Z'))).toBe(true);
  });
});

describe('registrazione prezzo verificato', () => {
  it('registra prezzo + data + fonte', () => {
    const trip = recordVerifiedPrice(createWatchedTrip(FLIGHT), {
      price: 79,
      checkedAt: '2026-11-30',
      source: 'Google Flights',
    });
    expect(trip.lastCheckedPrice).toBe(79);
    expect(trip.lastCheckedAt).toBe('2026-11-30');
    expect(trip.lastCheckedSource).toBe('Google Flights');
  });

  it('rifiuta senza fonte', () => {
    const trip = createWatchedTrip(FLIGHT);
    expect(() => recordVerifiedPrice(trip, { price: 79, checkedAt: '2026-11-30', source: '   ' })).toThrow(/fonte/);
    expect(validateVerifiedPrice({ price: 79, checkedAt: '2026-11-30', source: '' })).toMatch(/fonte/);
  });

  it('rifiuta senza data o con data non valida', () => {
    const trip = createWatchedTrip(FLIGHT);
    expect(() => recordVerifiedPrice(trip, { price: 79, checkedAt: '30/11/2026', source: 'Google Flights' })).toThrow(/data/);
    expect(() => recordVerifiedPrice(trip, { price: 79, checkedAt: '', source: 'Google Flights' })).toThrow(/data/);
  });

  it('rifiuta prezzo zero o negativo', () => {
    const trip = createWatchedTrip(FLIGHT);
    expect(() => recordVerifiedPrice(trip, { price: 0, checkedAt: '2026-11-30', source: 'Google Flights' })).toThrow(/prezzo/);
    expect(() => recordVerifiedPrice(trip, { price: -5, checkedAt: '2026-11-30', source: 'Google Flights' })).toThrow(/prezzo/);
  });
});

describe('messaggio di controllo a Thalia', () => {
  it('volo: chiede a Thalia il controllo con tratta e date, senza prezzi', () => {
    const msg = buildCheckRequestMessage(createWatchedTrip({ ...FLIGHT, targetPrice: undefined }));
    expect(msg).toContain('Thalia');
    expect(msg).toContain('Palermo→Roma');
    expect(msg).toContain('11 dic');
    expect(msg).toContain('12 dic');
    expect(msg).not.toContain('€');
  });

  it('la soglia, se presente, è etichettata come soglia — mai come prezzo', () => {
    const msg = buildCheckRequestMessage(createWatchedTrip(FLIGHT));
    expect(msg).toContain('(soglia 100 €)');
    expect(msg).not.toMatch(/prezzo (attuale|verificato|di|è)/i);
  });

  it('hotel: chiede il controllo hotel a destinazione', () => {
    const msg = buildCheckRequestMessage(createWatchedTrip(HOTEL));
    expect(msg).toContain('Thalia');
    expect(msg).toContain('hotel');
    expect(msg).toContain('Roma');
  });
});

describe('MAI PREZZI INVENTATI', () => {
  it('un viaggio appena creato non ha NESSUN prezzo verificato', () => {
    const trip = createWatchedTrip(FLIGHT);
    expect(trip.lastCheckedPrice).toBeUndefined();
    expect(trip.lastCheckedAt).toBeUndefined();
    expect(trip.lastCheckedSource).toBeUndefined();
  });

  it('due viaggi creati in sequenza non condividono né generano prezzi', () => {
    const a = createWatchedTrip(FLIGHT);
    const b = createWatchedTrip(HOTEL);
    expect(a.lastCheckedPrice).toBeUndefined();
    expect(b.lastCheckedPrice).toBeUndefined();
    expect(a.id).not.toBe(b.id);
  });

  it('la watchlist caricata da localStorage vuoto non contiene prezzi', () => {
    expect(loadWatchlist()).toEqual([]);
  });

  it('il messaggio a Thalia non contiene mai un prezzo (solo la soglia dell\'utente, se impostata)', () => {
    for (const input of [{ ...FLIGHT, targetPrice: undefined }, { ...HOTEL, targetPrice: undefined }]) {
      const msg = buildCheckRequestMessage(createWatchedTrip(input));
      expect(msg).not.toContain('€');
      expect(msg).not.toContain('lastCheckedPrice');
    }
    // Con soglia impostata, l'unico numero in euro è la soglia, etichettata come tale.
    const withThreshold = buildCheckRequestMessage(createWatchedTrip(FLIGHT));
    expect(withThreshold).toContain('(soglia 100 €)');
    expect(withThreshold).not.toMatch(/prezzo (attuale|verificato|di|è)/i);
  });

  it('nessuna registrazione parziale: senza fonte o data il viaggio resta "mai verificato"', () => {
    const trip = createWatchedTrip(FLIGHT);
    expect(() => recordVerifiedPrice(trip, { price: 79, checkedAt: '2026-11-30', source: '' })).toThrow();
    // il viaggio originale non è stato toccato
    expect(trip.lastCheckedPrice).toBeUndefined();
  });
});
