// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  detectOfflineTransitions,
  shouldAlertDevice,
  markAlerted,
  loadAlertStore,
  saveAlertStore,
  OFFLINE_ALERTS_KEY,
  OFFLINE_ALERT_THROTTLE_MS,
  type DeviceStatusEntry,
} from '@/lib/deviceAlerts';

const dev = (id: string, label: string, status: string): DeviceStatusEntry => ({ id, label, status });

beforeEach(() => {
  localStorage.clear();
});

describe('detectOfflineTransitions', () => {
  it('rileva online → offline', () => {
    const prev = [dev('tv', 'TV Samsung', 'online'), dev('cc', 'Chromecast', 'online')];
    const next = [dev('tv', 'TV Samsung', 'offline'), dev('cc', 'Chromecast', 'online')];
    expect(detectOfflineTransitions(prev, next)).toEqual([{ id: 'tv', label: 'TV Samsung' }]);
  });

  it('rileva la sparizione di un dispositivo online', () => {
    const prev = [dev('tv', 'TV Samsung', 'online'), dev('cc', 'Chromecast', 'online')];
    const next = [dev('cc', 'Chromecast', 'online')];
    expect(detectOfflineTransitions(prev, next)).toEqual([{ id: 'tv', label: 'TV Samsung' }]);
  });

  it('ignora il primo snapshot vuoto (baseline)', () => {
    const next = [dev('tv', 'TV Samsung', 'offline')];
    expect(detectOfflineTransitions([], next)).toEqual([]);
  });

  it('non segnala offline → offline (già spento)', () => {
    const prev = [dev('tv', 'TV Samsung', 'offline')];
    const next = [dev('tv', 'TV Samsung', 'offline')];
    expect(detectOfflineTransitions(prev, next)).toEqual([]);
  });

  it('non segnala la sparizione di un dispositivo già offline', () => {
    const prev = [dev('tv', 'TV Samsung', 'offline')];
    expect(detectOfflineTransitions(prev, [])).toEqual([]);
  });

  it('non segnala nulla se tutto resta online', () => {
    const prev = [dev('tv', 'TV Samsung', 'online')];
    const next = [dev('tv', 'TV Samsung', 'online')];
    expect(detectOfflineTransitions(prev, next)).toEqual([]);
  });
});

describe('shouldAlertDevice / markAlerted', () => {
  it('avvisa al primo passaggio (nessuno store)', () => {
    expect(shouldAlertDevice('tv', 1_000, {})).toBe(true);
  });

  it('blocca entro il throttle di 6 ore', () => {
    const store = markAlerted('tv', 1_000, {});
    expect(shouldAlertDevice('tv', 1_000 + OFFLINE_ALERT_THROTTLE_MS - 1, store)).toBe(false);
  });

  it('riavvisa dopo il throttle', () => {
    const store = markAlerted('tv', 1_000, {});
    expect(shouldAlertDevice('tv', 1_000 + OFFLINE_ALERT_THROTTLE_MS, store)).toBe(true);
  });

  it('markAlerted non muta lo store originale', () => {
    const store: Record<string, number> = {};
    const next = markAlerted('tv', 500, store);
    expect(store).toEqual({});
    expect(next).toEqual({ tv: 500 });
  });

  it('il throttle è per-dispositivo', () => {
    const store = markAlerted('tv', 1_000, {});
    expect(shouldAlertDevice('cc', 1_001, store)).toBe(true);
  });
});

describe('loadAlertStore / saveAlertStore', () => {
  it('round-trip via localStorage', () => {
    saveAlertStore({ tv: 123 });
    expect(loadAlertStore()).toEqual({ tv: 123 });
    expect(localStorage.getItem(OFFLINE_ALERTS_KEY)).toBe('{"tv":123}');
  });

  it('store vuoto se assente o corrotto', () => {
    expect(loadAlertStore()).toEqual({});
    localStorage.setItem(OFFLINE_ALERTS_KEY, 'non-json{');
    expect(loadAlertStore()).toEqual({});
  });
});
