// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import TvRemote from '@/components/nova/TvRemote';
import { BridgeDevice } from '@/lib/bridge';
import { BridgeDevicesHook } from '@/hooks/useBridgeDevices';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
});

const TV_ONLINE: BridgeDevice = {
  id: 'samsung-tv',
  name: 'TV Samsung (salotto)',
  type: 'tv',
  ip: '192.168.11.100',
  status: 'online',
  capabilities: ['power'],
  live: { online: true },
};

function makeBridge(overrides: Partial<BridgeDevicesHook> = {}): BridgeDevicesHook {
  return {
    config: { url: 'http://192.168.11.163:8090', token: 'token-di-test' },
    saveConfig: vi.fn(),
    configured: true,
    devices: [],
    loading: false,
    error: null,
    lastUpdated: null,
    refresh: vi.fn(),
    scan: vi.fn(),
    sendAction: vi.fn().mockResolvedValue({ ok: true }),
    busyAction: null,
    actionError: null,
    ...overrides,
  } as unknown as BridgeDevicesHook;
}

function btn(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

describe('TvRemote — sleep timer', () => {
  it('pulsante 15 min: parte il conto alla rovescia 15:00 e scende', () => {
    const bridge = makeBridge();
    render(<TvRemote tv={TV_ONLINE} bridge={bridge} />);
    fireEvent.click(btn('Spegni la TV tra 15 minuti'));
    expect(screen.getByText('15:00')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('14:00')).toBeTruthy();
    expect(bridge.sendAction).not.toHaveBeenCalled();
  });

  it('annulla ferma il timer senza spegnere', () => {
    const bridge = makeBridge();
    render(<TvRemote tv={TV_ONLINE} bridge={bridge} />);
    fireEvent.click(btn('Spegni la TV tra 30 minuti'));
    expect(screen.getByText('30:00')).toBeTruthy();
    fireEvent.click(btn('Annulla sleep timer'));
    expect(screen.queryByText('30:00')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(31 * 60_000);
    });
    expect(bridge.sendAction).not.toHaveBeenCalled();
  });

  it('allo scadere invia power off con want off', () => {
    const bridge = makeBridge();
    render(<TvRemote tv={TV_ONLINE} bridge={bridge} />);
    fireEvent.click(btn('Spegni la TV tra 15 minuti'));
    act(() => {
      vi.advanceTimersByTime(15 * 60_000);
    });
    expect(bridge.sendAction).toHaveBeenCalledWith('samsung-tv', 'power', { want: 'off' });
  });

  it('TV offline: i preset sono disabilitati', () => {
    const bridge = makeBridge();
    const tvOff = { ...TV_ONLINE, live: { online: false, error: 'tv offline' } };
    render(<TvRemote tv={tvOff} bridge={bridge} />);
    expect(btn('Spegni la TV tra 15 minuti').disabled).toBe(true);
    expect(btn('Spegni la TV tra 60 minuti').disabled).toBe(true);
  });

  it('la nota "solo ad app aperta" è visibile', () => {
    const bridge = makeBridge();
    render(<TvRemote tv={TV_ONLINE} bridge={bridge} />);
    expect(screen.getByText(/solo ad app aperta, con la scheda Casa aperta/i)).toBeTruthy();
  });
});
