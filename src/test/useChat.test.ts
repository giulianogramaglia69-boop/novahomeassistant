// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// useChat importa il client Supabase, che a import-time chiama createClient
// con VITE_SUPABASE_URL undefined (niente .env qui): si stubba il modulo
// per testare l'hook senza rete (stesso pattern di agent.test.ts).
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { renderHook, act } from '@testing-library/react';
import { supabase } from '@/integrations/supabase/client';
import { useChat } from '@/hooks/useChat';

const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({
    data: { content: 'Risposta di prova.', tool_actions: ['TOOL_ACTION:ADD_REMINDER:comprare il latte'] },
    error: null,
  });
});

describe('useChat — identità Thalia e routing org', () => {
  it('il messaggio di benvenuto è firmato Thalia', () => {
    const { result } = renderHook(() => useChat());
    expect(result.current.messages[0].fromBot).toBe('Thalia');
    expect(result.current.messages[0].content).toContain('Sono Thalia');
  });

  it('sendMessage inoltra systemExtra e firma la risposta col bot', async () => {
    const { result } = renderHook(() => useChat());
    let out: Awaited<ReturnType<typeof result.current.sendMessage>> | undefined;
    await act(async () => {
      out = await result.current.sendMessage(
        'cercami un volo',
        { weather: null, reminders: [] },
        { systemExtra: 'Sei Flight Agent.', fromBot: 'Flight Agent' },
      );
    });

    // systemExtra arriva nel body della edge function
    expect(invokeMock).toHaveBeenCalledWith(
      'nova-chat',
      expect.objectContaining({
        body: expect.objectContaining({ systemExtra: 'Sei Flight Agent.' }),
      }),
    );
    // risposta firmata col bot, azioni parsate, reply restituita
    const msgs = result.current.messages;
    expect(msgs[msgs.length - 1].fromBot).toBe('Flight Agent');
    expect(out!.reply).toBe('Risposta di prova.');
    expect(out!.actions).toEqual([{ type: 'add_reminder', payload: 'comprare il latte' }]);
  });

  it('sendMessage inoltra bridgeDevices nel contesto', async () => {
    const { result } = renderHook(() => useChat());
    await act(async () => {
      await result.current.sendMessage('accendi la tv', {
        weather: null,
        reminders: [],
        bridgeDevices: [{ id: 'tv', label: 'TV', type: 'tv', online: true, status: 'online' }],
      });
    });
    const body = invokeMock.mock.calls[0][1].body;
    expect(body.context.bridgeDevices).toEqual([
      { id: 'tv', label: 'TV', type: 'tv', online: true, status: 'online' },
    ]);
  });

  it('appendUser:false non duplica il messaggio utente (broadcast)', async () => {
    const { result } = renderHook(() => useChat());
    await act(async () => {
      result.current.pushUserMessage('domanda a tutti');
      await result.current.sendMessage('domanda a tutti', { weather: null, reminders: [] }, { appendUser: false, fromBot: 'Hotel Agent' });
      await result.current.sendMessage('domanda a tutti', { weather: null, reminders: [] }, { appendUser: false, fromBot: 'Flight Agent' });
    });
    const users = result.current.messages.filter((m) => m.role === 'user');
    expect(users).toHaveLength(1);
    const assistants = result.current.messages.filter((m) => m.role === 'assistant' && m.id !== 'welcome');
    expect(assistants.map((m) => m.fromBot)).toEqual(['Hotel Agent', 'Flight Agent']);
  });

  it('senza fromBot la risposta è di Thalia (default chief of staff)', async () => {
    const { result } = renderHook(() => useChat());
    await act(async () => {
      await result.current.sendMessage('ciao', { weather: null, reminders: [] });
    });
    const msgs = result.current.messages;
    expect(msgs[msgs.length - 1].fromBot).toBe('Thalia');
    expect(invokeMock.mock.calls[0][1].body.systemExtra).toBeUndefined();
  });

  it('pushAssistant firma Thalia di default', () => {
    const { result } = renderHook(() => useChat());
    act(() => {
      result.current.pushAssistant('Nota di servizio.');
    });
    const msgs = result.current.messages;
    expect(msgs[msgs.length - 1].fromBot).toBe('Thalia');
  });
});
