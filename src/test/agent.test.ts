// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// useChat importa il client Supabase, che a import-time chiama createClient
// con VITE_SUPABASE_URL undefined (niente .env qui): si stubba il modulo
// per testare la funzione pura senza rete (stesso pattern di homeSummary.test.ts).
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { renderHook, act } from '@testing-library/react';
import {
  AGENT_PLANS_KEY,
  AgentPlan,
  AgentStep,
  describeStep,
  loadPlans,
  parsePlanPayload,
  savePlans,
  stepNeedsConfirmation,
} from '@/lib/agent';
import { useAgentPlans } from '@/hooks/useAgentPlans';
import { parseToolActionLine } from '@/hooks/useChat';

const VALID_PLAN_JSON = JSON.stringify({
  id: 'plan-serata',
  title: 'Serata film',
  steps: [
    {
      kind: 'bridge',
      label: 'Accendere la TV',
      payload: { device: 'tv', action: 'power', params: {} },
    },
    { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
    { kind: 'timer', label: 'Timer 5 minuti', payload: { minutes: 5 } },
  ],
  profileName: 'Giuliano',
  createdAt: 1796000000000,
  status: 'active',
  currentIndex: 0,
});

function makePlan(overrides: Partial<AgentPlan> = {}): AgentPlan {
  return {
    id: 'p1',
    title: 'Serata film',
    steps: [
      {
        kind: 'bridge',
        label: 'Accendi la TV',
        payload: { device: 'tv', action: 'power', params: {} },
      },
      { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
    ],
    createdAt: 1796000000000,
    status: 'active',
    currentIndex: 0,
    profileName: 'Giuliano',
    botId: 'thalia',
    ...overrides,
  };
}

describe('parsePlanPayload', () => {
  it('parsa un piano valido', () => {
    const plan = parsePlanPayload(VALID_PLAN_JSON);
    expect(plan).not.toBeNull();
    expect(plan!.id).toBe('plan-serata');
    expect(plan!.title).toBe('Serata film');
    expect(plan!.steps).toHaveLength(3);
    expect(plan!.steps[0].kind).toBe('bridge');
    expect(plan!.status).toBe('active');
    expect(plan!.currentIndex).toBe(0);
    expect(plan!.profileName).toBe('Giuliano');
  });

  it('rifiuta JSON rotto', () => {
    expect(parsePlanPayload('{"id":')).toBeNull();
    expect(parsePlanPayload('non json')).toBeNull();
    expect(parsePlanPayload('')).toBeNull();
  });

  it('rifiuta steps vuoto o assente', () => {
    expect(parsePlanPayload(JSON.stringify({ id: 'x', title: 'T', steps: [] }))).toBeNull();
    expect(parsePlanPayload(JSON.stringify({ id: 'x', title: 'T' }))).toBeNull();
  });

  it('rifiuta kind sconosciuto', () => {
    expect(
      parsePlanPayload(
        JSON.stringify({
          id: 'x',
          title: 'T',
          steps: [{ kind: 'teletrasporto', label: 'Boh', payload: {} }],
        }),
      ),
    ).toBeNull();
  });

  it('rifiuta id o title mancanti', () => {
    expect(
      parsePlanPayload(
        JSON.stringify({ title: 'T', steps: [{ kind: 'scene', label: 'S', payload: 'x' }] }),
      ),
    ).toBeNull();
    expect(
      parsePlanPayload(
        JSON.stringify({ id: 'x', steps: [{ kind: 'scene', label: 'S', payload: 'x' }] }),
      ),
    ).toBeNull();
  });

  it('accetta payload stringa per i passi non-bridge', () => {
    const plan = parsePlanPayload(
      JSON.stringify({
        id: 'x',
        title: 'T',
        steps: [{ kind: 'speak', label: '', payload: 'Buonasera' }],
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.steps[0].payload).toBe('Buonasera');
  });
});

describe('describeStep', () => {
  it('bridge power: preferisce la label fornita', () => {
    expect(
      describeStep({
        kind: 'bridge',
        label: 'Accendere la TV',
        payload: { device: 'tv', action: 'power', params: {} },
      }),
    ).toBe('Accendere la TV');
  });

  it('bridge power senza label: power è un toggle', () => {
    expect(
      describeStep({
        kind: 'bridge',
        label: '',
        payload: { device: 'tv', action: 'power', params: {} },
      }),
    ).toBe('Accendo o spengo la TV');
  });

  it('bridge volume_up senza label', () => {
    expect(
      describeStep({
        kind: 'bridge',
        label: '',
        payload: { device: 'tv', action: 'volume_up', params: {} },
      }),
    ).toBe('Alzo il volume della TV');
  });

  it('bridge volume_set con livello', () => {
    expect(
      describeStep({
        kind: 'bridge',
        label: '',
        payload: { device: 'tv', action: 'volume_set', params: { level: 0.5 } },
      }),
    ).toBe('Imposto il volume della TV al 50%');
  });

  it('scene con nome', () => {
    expect(describeStep({ kind: 'scene', label: '', payload: 'cinema' })).toBe(
      'Attivo la scena "cinema"',
    );
  });

  it('timer di 5 minuti da payload oggetto', () => {
    expect(
      describeStep({ kind: 'timer', label: '', payload: { minutes: 5 } }),
    ).toBe('Avvio il timer di 5 minuti');
  });

  it('timer da payload stringa', () => {
    expect(describeStep({ kind: 'timer', label: '', payload: '10 minuti' })).toBe(
      'Avvio il timer di 10 minuti',
    );
  });

  it('speak riporta il testo', () => {
    expect(describeStep({ kind: 'speak', label: '', payload: 'Buonasera' })).toBe(
      'Dico: "Buonasera"',
    );
  });

  it('radio, ambient e navigate', () => {
    expect(describeStep({ kind: 'radio', label: '', payload: 'Radio 105' })).toBe(
      'Avvio la radio: Radio 105',
    );
    expect(describeStep({ kind: 'ambient', label: '', payload: 'pioggia' })).toBe(
      'Avvio il suono ambientale "pioggia"',
    );
    expect(describeStep({ kind: 'navigate', label: '', payload: 'casa' })).toBe(
      'Apro la pagina casa',
    );
  });

  it('delay in secondi', () => {
    expect(describeStep({ kind: 'delay', label: '', payload: { seconds: 30 } })).toBe(
      'Attendo 30 secondi',
    );
  });
});

describe('stepNeedsConfirmation', () => {
  const power: AgentStep = {
    kind: 'bridge',
    label: 'Accendi la TV',
    payload: { device: 'tv', action: 'power', params: {} },
  };
  it('true solo per bridge + power', () => {
    expect(stepNeedsConfirmation(power)).toBe(true);
  });

  it('false per volume, scene, timer e payload non-oggetto', () => {
    expect(
      stepNeedsConfirmation({
        kind: 'bridge',
        label: '',
        payload: { device: 'tv', action: 'volume_up', params: {} },
      }),
    ).toBe(false);
    expect(
      stepNeedsConfirmation({
        kind: 'bridge',
        label: '',
        payload: { device: 'tv', action: 'volume_set', params: { level: 0.5 } },
      }),
    ).toBe(false);
    expect(stepNeedsConfirmation({ kind: 'scene', label: '', payload: 'cinema' })).toBe(
      false,
    );
    expect(
      stepNeedsConfirmation({ kind: 'timer', label: '', payload: { minutes: 5 } }),
    ).toBe(false);
    expect(stepNeedsConfirmation({ kind: 'bridge', label: '', payload: 'power' })).toBe(
      false,
    );
  });
});

describe('loadPlans / savePlans', () => {
  beforeEach(() => localStorage.clear());

  it('round-trip: salva e ricarica lo stesso piano', () => {
    const plan = parsePlanPayload(VALID_PLAN_JSON)!;
    savePlans([plan]);
    const loaded = loadPlans();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(plan);
    expect(JSON.parse(localStorage.getItem(AGENT_PLANS_KEY)!)).toHaveLength(1);
  });

  it('chiave localStorage corretta', () => {
    expect(AGENT_PLANS_KEY).toBe('nova-agent-plans');
    expect(loadPlans()).toEqual([]);
  });

  it('JSON corrotto → []', () => {
    localStorage.setItem(AGENT_PLANS_KEY, '{rotto');
    expect(loadPlans()).toEqual([]);
  });

  it('valore non-array → []', () => {
    localStorage.setItem(AGENT_PLANS_KEY, '{"id":"x"}');
    expect(loadPlans()).toEqual([]);
  });

  it('piani malformati dentro la lista vengono scartati', () => {
    localStorage.setItem(
      AGENT_PLANS_KEY,
      JSON.stringify([
        JSON.parse(VALID_PLAN_JSON),
        { id: 'rotto', title: 'Senza passi', steps: [] },
      ]),
    );
    expect(loadPlans()).toHaveLength(1);
  });
});

describe('parseToolActionLine', () => {
  it('BRIDGE_ACTION: payload JSON originale intatto', () => {
    const json = '{"device":"tv","action":"power","params":{},"label":"Accendere la TV"}';
    expect(parseToolActionLine(`TOOL_ACTION:BRIDGE_ACTION:${json}`)).toEqual({
      type: 'bridge_action',
      payload: json,
    });
  });

  it('PLAN: payload JSON originale intatto', () => {
    expect(parseToolActionLine(`TOOL_ACTION:PLAN:${VALID_PLAN_JSON}`)).toEqual({
      type: 'plan',
      payload: VALID_PLAN_JSON,
    });
  });

  it('CREATE_BOT: payload JSON originale intatto', () => {
    const json = '{"name":"Meteo Bot","canDo":["Previsioni meteo"],"cantDo":["Prenotare viaggi"],"divisionId":"core","tools":[],"keywords":["meteo"]}';
    expect(parseToolActionLine(`TOOL_ACTION:CREATE_BOT:${json}`)).toEqual({
      type: 'create_bot',
      payload: json,
    });
  });

  it('kind esistenti: ADD_REMINDER e NAVIGATE', () => {
    expect(parseToolActionLine('TOOL_ACTION:ADD_REMINDER:comprare il latte')).toEqual({
      type: 'add_reminder',
      payload: 'comprare il latte',
    });
    expect(parseToolActionLine('TOOL_ACTION:NAVIGATE:casa')).toEqual({
      type: 'navigate',
      payload: 'casa',
    });
  });

  it('kind esistenti con payload multilinea (flag s)', () => {
    expect(
      parseToolActionLine('TOOL_ACTION:ADD_NOTE:riga uno\nriga due'),
    ).toEqual({ type: 'add_note', payload: 'riga uno\nriga due' });
  });

  it('riga non valida → null', () => {
    expect(parseToolActionLine('ciao')).toBeNull();
    expect(parseToolActionLine('')).toBeNull();
    expect(parseToolActionLine('TOOL_ACTION:ADD_REMINDER')).toBeNull();
    expect(parseToolActionLine('TOOL_ACTION:SCONOSCIUTO:xyz')).toBeNull();
    expect(parseToolActionLine('tool_action:navigate:casa')).toBeNull();
  });
});

describe('useAgentPlans', () => {
  beforeEach(() => localStorage.clear());

  function setup() {
    const executeStep = vi.fn(async (_step: AgentStep): Promise<{ ok: boolean; message?: string }> => ({ ok: true }));
    const onProgress = vi.fn();
    const hook = renderHook(() =>
      useAgentPlans({ executeStep, onProgress }),
    );
    return { ...hook, executeStep, onProgress };
  }

  it('startPlan esegue i passi in sequenza e completa il piano', async () => {
    const { result, executeStep, onProgress } = setup();
    const plan = makePlan({
      steps: [
        { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
        { kind: 'timer', label: '', payload: { minutes: 5 } },
      ],
    });
    await act(async () => {
      result.current.startPlan(plan);
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('done'),
    );
    expect(executeStep).toHaveBeenCalledTimes(2);
    expect(executeStep).toHaveBeenNthCalledWith(1, plan.steps[0]);
    expect(executeStep).toHaveBeenNthCalledWith(2, plan.steps[1]);
    expect(result.current.plans[0]?.currentIndex).toBe(2);
    expect(onProgress).toHaveBeenCalledWith(
      'Piano «Serata film»: passo 1/2 — Attivo la scena "cinema"',
    );
    expect(onProgress).toHaveBeenCalledWith(
      'Piano «Serata film»: passo 2/2 — Avvio il timer di 5 minuti',
    );
    expect(onProgress).toHaveBeenCalledWith('Piano «Serata film» completato.');
    expect(loadPlans()[0]?.status).toBe('done');
  });

  it('passo power: chiede conferma e procede solo con il sì', async () => {
    const { result, executeStep, onProgress } = setup();
    const plan = makePlan();
    await act(async () => {
      result.current.startPlan(plan);
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm).not.toBeNull(),
    );
    expect(result.current.pendingConfirm?.kind).toBe('bridge');
    expect(executeStep).not.toHaveBeenCalled();
    act(() => {
      result.current.answerConfirm(true);
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('done'),
    );
    expect(executeStep).toHaveBeenCalledTimes(2);
    expect(result.current.pendingConfirm).toBeNull();
    expect(onProgress).toHaveBeenCalledWith('Piano «Serata film» completato.');
  });

  it('passo power: con il no il piano viene annullato', async () => {
    const { result, executeStep, onProgress } = setup();
    await act(async () => {
      result.current.startPlan(makePlan());
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm).not.toBeNull(),
    );
    act(() => {
      result.current.answerConfirm(false);
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('cancelled'),
    );
    expect(executeStep).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalledWith('Piano «Serata film» annullato.');
  });

  it('passo fallito: segnala l’errore e continua col successivo', async () => {
    const { result, executeStep, onProgress } = setup();
    executeStep.mockResolvedValueOnce({ ok: false, message: 'TV offline.' });
    const plan = makePlan({
      steps: [
        { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
        { kind: 'timer', label: '', payload: { minutes: 5 } },
      ],
    });
    await act(async () => {
      result.current.startPlan(plan);
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('done'),
    );
    expect(executeStep).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenCalledWith('TV offline.');
    expect(onProgress).toHaveBeenCalledWith('Piano «Serata film» completato.');
  });

  it('rifiuta un secondo piano mentre uno è in corso', async () => {
    const { result, onProgress } = setup();
    await act(async () => {
      result.current.startPlan(makePlan());
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm).not.toBeNull(),
    );
    act(() => {
      result.current.startPlan(makePlan({ id: 'p2', title: 'Altro piano' }));
    });
    expect(onProgress).toHaveBeenCalledWith(
      "C'è già un piano in corso: «Serata film».",
    );
    expect(result.current.plans.find((p) => p.id === 'p2')).toBeUndefined();
    act(() => {
      result.current.answerConfirm(false);
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('cancelled'),
    );
  });

  it('al mount i piani active interrotti diventano paused, senza eseguire nulla', () => {
    const executeStep = vi.fn(async (_step: AgentStep): Promise<{ ok: boolean; message?: string }> => ({ ok: true }));
    const onProgress = vi.fn();
    savePlans([makePlan()]);
    const { result } = renderHook(() =>
      useAgentPlans({ executeStep, onProgress }),
    );
    expect(result.current.plans[0]?.status).toBe('paused');
    expect(result.current.activePlan).toBeNull();
    expect(executeStep).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('resumePlan riprende un piano paused da currentIndex', async () => {
    const executeStep = vi.fn(async (_step: AgentStep): Promise<{ ok: boolean; message?: string }> => ({ ok: true }));
    const plan = makePlan({
      status: 'paused',
      currentIndex: 1,
      steps: [
        { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
        { kind: 'timer', label: '', payload: { minutes: 5 } },
      ],
    });
    savePlans([plan]);
    const { result } = renderHook(() =>
      useAgentPlans({
        executeStep,
        onProgress: vi.fn(),
      }),
    );
    expect(result.current.plans[0]?.status).toBe('paused');
    await act(async () => {
      result.current.resumePlan('p1');
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('done'),
    );
    // Solo il secondo passo: il primo era già fatto.
    expect(executeStep).toHaveBeenCalledTimes(1);
    expect(executeStep).toHaveBeenCalledWith(plan.steps[1]);
  });

  it('cancelPlan marca cancelled', async () => {
    const { result } = setup();
    await act(async () => {
      result.current.startPlan(makePlan());
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm).not.toBeNull(),
    );
    act(() => {
      result.current.cancelPlan('p1');
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('cancelled'),
    );
    // Lo sblocco del loop in attesa di conferma azzera pendingConfirm.
    await vi.waitFor(() => expect(result.current.pendingConfirm).toBeNull());
  });
});
