// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  BridgeError,
  bridgeLiveNote,
  bridgeTypeIcon,
  bridgeTypeLabel,
  fetchBridgeDevices,
  findBridgeTv,
  getBridgeConfig,
  isBridgeTvOnline,
  isLoopbackUrl,
  saveBridgeConfig,
  sendBridgeAction,
  BRIDGE_CONFIG_KEY,
} from '@/lib/bridge';

const CFG = { url: 'http://192.168.11.163:8090', token: 'token-di-test' };

function mockFetch(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('bridge config (localStorage)', () => {
  beforeEach(() => localStorage.clear());

  it('salva e rilegge URL e token', () => {
    saveBridgeConfig(CFG);
    expect(getBridgeConfig()).toEqual(CFG);
    expect(JSON.parse(localStorage.getItem(BRIDGE_CONFIG_KEY)!)).toEqual(CFG);
  });

  it('toglie lo slash finale e gli spazi', () => {
    saveBridgeConfig({ url: '  http://192.168.11.163:8090/ ', token: '  abc ' });
    expect(getBridgeConfig()).toEqual({ url: 'http://192.168.11.163:8090', token: 'abc' });
  });
});

describe('bridge client', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('senza token rifiuta con not-configured (prima di qualsiasi fetch)', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(fetchBridgeDevices({ url: CFG.url, token: '' })).rejects.toMatchObject({
      kind: 'not-configured',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('carica la lista dispositivi con header X-Nova-Token', async () => {
    const fetchSpy = mockFetch({ devices: [{ id: 'printer', name: 'Stampante' }] });
    vi.stubGlobal('fetch', fetchSpy);
    const devices = await fetchBridgeDevices(CFG);
    expect(devices).toEqual([{ id: 'printer', name: 'Stampante' }]);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://192.168.11.163:8090/api/devices',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Nova-Token': 'token-di-test' }),
      }),
    );
  });

  it('401 → errore unauthorized in italiano', async () => {
    vi.stubGlobal('fetch', mockFetch({ ok: false, error: 'token mancante o errato' }, 401));
    await expect(fetchBridgeDevices(CFG)).rejects.toMatchObject({
      kind: 'unauthorized',
    });
  });

  it('azione con ok:false propaga l’errore onesto del dispositivo', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch({ ok: false, error: 'handshake: nessuna risposta', code: 502 }, 502),
    );
    await expect(
      sendBridgeAction(CFG, 'chromecast-camera', 'status'),
    ).rejects.toMatchObject({
      message: expect.stringContaining('handshake'),
    } as Partial<BridgeError>);
  });
});

describe('helper', () => {
  it('isLoopbackUrl riconosce solo localhost', () => {
    expect(isLoopbackUrl('http://localhost:8090')).toBe(true);
    expect(isLoopbackUrl('http://127.0.0.1:8090')).toBe(true);
    expect(isLoopbackUrl('http://192.168.11.163:8090')).toBe(false);
    expect(isLoopbackUrl('https://novahomeassistant.lovable.app')).toBe(false);
  });

  it('bridgeTypeLabel in italiano', () => {
    expect(bridgeTypeLabel('chromecast')).toBe('Chromecast');
    expect(bridgeTypeLabel('airplay')).toBe('HomePod · AirPlay');
    expect(bridgeTypeLabel('tv')).toBe('TV Samsung');
    expect(bridgeTypeLabel('ps5')).toBe('PlayStation 5');
  });

  it('bridgeTypeIcon: PS5 ha il gamepad, mai icona generica', () => {
    expect(bridgeTypeIcon('ps5')).toBe('🎮');
    expect(bridgeTypeIcon('tv')).toBe('📺');
  });

  it('bridgeLiveNote: PS5 online = solo lettura, mai Wake-on-LAN', () => {
    const online = bridgeLiveNote({
      id: 'ps5',
      name: 'PS5',
      type: 'ps5',
      ip: '192.168.1.180',
      status: 'online',
      capabilities: ['status'],
      live: { online: true },
    });
    expect(online).toMatch(/Solo lettura/i);
    expect(online).toMatch(/pairing Riproduzione remota/i);
    expect(online).not.toMatch(/Wake-on-LAN/i);
  });

  it('bridgeLiveNote: PS5 spenta non suggerisce mai il WoL', () => {
    const note = bridgeLiveNote({
      id: 'ps5',
      name: 'PS5',
      type: 'ps5',
      ip: '192.168.1.180',
      status: 'unknown',
      capabilities: ['status'],
      pending: true,
    });
    expect(note).not.toMatch(/Wake-on-LAN/i);
    expect(note).toMatch(/controller|app PlayStation/i);
  });

  it('bridgeLiveNote: TV pending, HomePod solo lettura', () => {
    expect(
      bridgeLiveNote({
        id: 'samsung-tv',
        name: 'TV Samsung',
        type: 'tv',
        ip: null,
        status: 'unknown',
        capabilities: [],
        pending: true,
      }),
    ).toMatch(/Accendila/i);
    expect(
      bridgeLiveNote({
        id: 'airplay-apple',
        name: 'Salone',
        type: 'airplay',
        ip: '192.168.11.156',
        status: 'online',
        capabilities: ['identify'],
      }),
    ).toMatch(/pairing/i);
  });

  it('findBridgeTv trova la TV per type, isBridgeTvOnline solo se raggiungibile', () => {
    const tvOnline = {
      id: 'samsung-tv', name: 'TV Samsung', type: 'tv' as const,
      ip: '192.168.11.100', status: 'online' as const, capabilities: [],
      live: { online: true },
    };
    const tvOffline = { ...tvOnline, live: { online: false, error: 'tv offline' } };
    const tvPending = {
      ...tvOnline, ip: null, status: 'unknown' as const, pending: true,
      live: undefined,
    };
    const printer = {
      id: 'printer', name: 'Stampante', type: 'printer' as const,
      ip: '192.168.11.242', status: 'online' as const, capabilities: [],
    };
    expect(findBridgeTv([printer, tvOnline])).toBe(tvOnline);
    expect(findBridgeTv([printer])).toBeNull();
    expect(findBridgeTv([])).toBeNull();
    expect(isBridgeTvOnline(tvOnline)).toBe(true);
    expect(isBridgeTvOnline(tvOffline)).toBe(false);
    expect(isBridgeTvOnline(tvPending)).toBe(false);
    expect(isBridgeTvOnline(null)).toBe(false);
  });
});
