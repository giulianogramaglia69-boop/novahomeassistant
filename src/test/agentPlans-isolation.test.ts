// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  AGENT_PLANS_KEY,
  AgentPlan,
  AgentStep,
  DEFAULT_PLAN_BOT_ID,
  loadPlans,
  parsePlanPayload,
  plansForBot,
  savePlans,
} from '@/lib/agent';
import { useAgentPlans } from '@/hooks/useAgentPlans';
import {
  listHandoffs,
  formatHandoffSummary,
  type HandoffNote,
} from '@/lib/agents/sharedMemory';

function makePlan(overrides: Partial<AgentPlan> = {}): AgentPlan {
  return {
    id: 'p1',
    title: 'Piano di prova',
    steps: [
      { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
      { kind: 'timer', label: '', payload: { minutes: 5 } },
    ],
    createdAt: 1796000000000,
    status: 'active',
    currentIndex: 0,
    profileName: 'Giuliano',
    botId: 'thalia',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('botId sul piano + migrazione legacy', () => {
  beforeEach(() => localStorage.clear());

  it('DEFAULT_PLAN_BOT_ID è thalia', () => {
    expect(DEFAULT_PLAN_BOT_ID).toBe('thalia');
  });

  it('parsePlanPayload conserva botId quando presente', () => {
    const plan = parsePlanPayload(
      JSON.stringify({
        id: 'x',
        title: 'T',
        steps: [{ kind: 'scene', label: 'S', payload: 'cinema' }],
        botId: 'flight-agent',
      }),
    );
    expect(plan?.botId).toBe('flight-agent');
  });

  it('parsePlanPayload: piano legacy senza botId → thalia', () => {
    const plan = parsePlanPayload(
      JSON.stringify({
        id: 'x',
        title: 'T',
        steps: [{ kind: 'scene', label: 'S', payload: 'cinema' }],
      }),
    );
    expect(plan?.botId).toBe('thalia');
  });

  it('loadPlans migra i piani legacy salvati senza botId', () => {
    localStorage.setItem(
      AGENT_PLANS_KEY,
      JSON.stringify([
        {
          id: 'legacy',
          title: 'Vecchio piano',
          steps: [{ kind: 'scene', label: 'S', payload: 'cinema' }],
          status: 'paused',
          currentIndex: 0,
          profileName: 'Giuliano',
          createdAt: 1,
        },
      ]),
    );
    const loaded = loadPlans();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].botId).toBe('thalia');
  });

  it('plansForBot isola le code', () => {
    const plans = [
      makePlan({ id: 'a', botId: 'flight-agent' }),
      makePlan({ id: 'b', botId: 'hotel-agent' }),
      makePlan({ id: 'c', botId: 'flight-agent' }),
    ];
    expect(plansForBot(plans, 'flight-agent').map((p) => p.id)).toEqual(['a', 'c']);
    expect(plansForBot(plans, 'hotel-agent').map((p) => p.id)).toEqual(['b']);
    expect(plansForBot(plans, 'thalia')).toEqual([]);
  });
});

describe('useAgentPlans — code isolate per bot', () => {
  beforeEach(() => localStorage.clear());

  function setup() {
    const executeStep = vi.fn(
      async (_step: AgentStep): Promise<{ ok: boolean; message?: string }> => ({
        ok: true,
      }),
    );
    const onProgress = vi.fn();
    const onPlanDone = vi.fn((_plan: AgentPlan, _note: HandoffNote) => {});
    const hook = renderHook(() =>
      useAgentPlans({ executeStep, onProgress, onPlanDone }),
    );
    return { ...hook, executeStep, onProgress, onPlanDone };
  }

  it('due bot con piani paralleli non interferiscono', async () => {
    const { result, executeStep, onPlanDone } = setup();
    // Il primo passo di Flight resta appeso a un gate: il piano non avanza.
    const gate = deferred<{ ok: boolean; message?: string }>();
    executeStep.mockImplementation(async (step: AgentStep) => {
      if (step.label === 'Passo volo 1') return gate.promise;
      return { ok: true };
    });

    const planFlight = makePlan({
      id: 'pf',
      title: 'Voli Roma',
      botId: 'flight-agent',
      steps: [
        { kind: 'scene', label: 'Passo volo 1', payload: 'a' },
        { kind: 'scene', label: 'Passo volo 2', payload: 'b' },
      ],
    });
    const planHotel = makePlan({
      id: 'ph',
      title: 'Hotel Roma',
      botId: 'hotel-agent',
      steps: [
        { kind: 'scene', label: 'Passo hotel 1', payload: 'c' },
        { kind: 'scene', label: 'Passo hotel 2', payload: 'd' },
      ],
    });

    await act(async () => {
      result.current.startPlan(planFlight);
    });
    expect(executeStep).toHaveBeenCalledTimes(1);

    // Hotel parte comunque, mentre Flight è fermo al gate.
    await act(async () => {
      result.current.startPlan(planHotel);
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'ph')?.status).toBe('done'),
    );
    // Flight è ancora attivo al passo 0, intatto.
    const flight = result.current.plans.find((p) => p.id === 'pf');
    expect(flight?.status).toBe('active');
    expect(flight?.currentIndex).toBe(0);
    expect(result.current.activePlans).toHaveLength(1);
    expect(result.current.activePlans[0].id).toBe('pf');

    // Sblocco Flight: completa anche lui.
    act(() => {
      gate.resolve({ ok: true });
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'pf')?.status).toBe('done'),
    );
    expect(onPlanDone).toHaveBeenCalledTimes(2);
    const notes = listHandoffs();
    expect(notes).toHaveLength(2);
    expect(notes.map((n) => n.fromBot).sort()).toEqual([
      'flight-agent',
      'hotel-agent',
    ]);
    expect(notes.find((n) => n.fromBot === 'flight-agent')?.task).toBe('Voli Roma');
    expect(notes.find((n) => n.fromBot === 'hotel-agent')?.task).toBe('Hotel Roma');
  });

  it('stesso bot: un secondo piano resta rifiutato mentre uno è in corso', async () => {
    const { result, onProgress } = setup();
    // Il piano è fermo al passo power in attesa di conferma.
    const planA = makePlan({
      id: 'pa',
      title: 'Piano A',
      botId: 'thalia',
      steps: [
        { kind: 'bridge', label: 'Accendi la TV', payload: { device: 'tv', action: 'power', params: {} } },
        { kind: 'scene', label: 'Scena cinema', payload: 'cinema' },
      ],
    });
    await act(async () => {
      result.current.startPlan(planA);
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm).not.toBeNull(),
    );
    act(() => {
      result.current.startPlan(makePlan({ id: 'pb', title: 'Piano B', botId: 'thalia' }));
    });
    expect(onProgress).toHaveBeenCalledWith("C'è già un piano in corso: «Piano A».");
    expect(result.current.plans.find((p) => p.id === 'pb')).toBeUndefined();
    act(() => {
      result.current.answerConfirm(false);
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'pa')?.status).toBe('cancelled'),
    );
  });

  it('conferme power in parallelo: coda FIFO, una alla volta', async () => {
    const { result, onPlanDone } = setup();
    const powerStep = (label: string): AgentStep => ({
      kind: 'bridge',
      label,
      payload: { device: 'tv', action: 'power', params: {} },
    });
    const planFlight = makePlan({
      id: 'pf',
      title: 'Voli Roma',
      botId: 'flight-agent',
      steps: [powerStep('Accendi la TV (volo)'), { kind: 'scene', label: 'S1', payload: 'a' }],
    });
    const planHotel = makePlan({
      id: 'ph',
      title: 'Hotel Roma',
      botId: 'hotel-agent',
      steps: [powerStep('Accendi la TV (hotel)'), { kind: 'scene', label: 'S2', payload: 'b' }],
    });
    await act(async () => {
      result.current.startPlan(planFlight);
      result.current.startPlan(planHotel);
    });
    // Prima la conferma di Flight, quella di Hotel resta in coda.
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm?.label).toBe('Accendi la TV (volo)'),
    );
    act(() => {
      result.current.answerConfirm(true);
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'pf')?.status).toBe('done'),
    );
    // Ora tocca a Hotel.
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm?.label).toBe('Accendi la TV (hotel)'),
    );
    act(() => {
      result.current.answerConfirm(true);
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'ph')?.status).toBe('done'),
    );
    expect(result.current.pendingConfirm).toBeNull();
    expect(onPlanDone).toHaveBeenCalledTimes(2);
  });

  it('cancelPlan di un piano in coda di conferma non blocca gli altri', async () => {
    const { result, onPlanDone } = setup();
    const powerStep = (label: string): AgentStep => ({
      kind: 'bridge',
      label,
      payload: { device: 'tv', action: 'power', params: {} },
    });
    await act(async () => {
      result.current.startPlan(
        makePlan({
          id: 'pf',
          title: 'Voli Roma',
          botId: 'flight-agent',
          steps: [powerStep('Accendi la TV (volo)')],
        }),
      );
      result.current.startPlan(
        makePlan({
          id: 'ph',
          title: 'Hotel Roma',
          botId: 'hotel-agent',
          steps: [powerStep('Accendi la TV (hotel)')],
        }),
      );
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm?.label).toBe('Accendi la TV (volo)'),
    );
    // Annullo Flight mentre è in testa alla coda: Hotel avanza.
    act(() => {
      result.current.cancelPlan('pf');
    });
    await vi.waitFor(() =>
      expect(result.current.pendingConfirm?.label).toBe('Accendi la TV (hotel)'),
    );
    expect(result.current.plans.find((p) => p.id === 'pf')?.status).toBe('cancelled');
    act(() => {
      result.current.answerConfirm(true);
    });
    await vi.waitFor(() =>
      expect(result.current.plans.find((p) => p.id === 'ph')?.status).toBe('done'),
    );
    expect(onPlanDone).toHaveBeenCalledTimes(1);
    expect(listHandoffs()).toHaveLength(1);
    expect(listHandoffs()[0].fromBot).toBe('hotel-agent');
  });

  it('handoff: passo fallito finisce in remaining, onPlanDone una sola volta', async () => {
    const { result, executeStep, onPlanDone } = setup();
    executeStep.mockResolvedValueOnce({ ok: false, message: 'TV offline.' });
    await act(async () => {
      result.current.startPlan(makePlan({ id: 'p1', title: 'Serata film', botId: 'thalia' }));
    });
    await vi.waitFor(() =>
      expect(result.current.plans[0]?.status).toBe('done'),
    );
    expect(onPlanDone).toHaveBeenCalledTimes(1);
    const notes = listHandoffs();
    expect(notes).toHaveLength(1);
    expect(notes[0].fromBot).toBe('thalia');
    expect(notes[0].task).toBe('Serata film');
    expect(notes[0].result).toBe('1/2 passi riusciti');
    expect(notes[0].remaining).toEqual(['Attivo la scena "cinema"']);
    expect(formatHandoffSummary(notes[0], 'Thalia')).toContain('Resta:');
    // Niente secondo annuncio in seguito: il piano done non riparte.
    await new Promise((r) => setTimeout(r, 50));
    expect(onPlanDone).toHaveBeenCalledTimes(1);
    act(() => {
      result.current.resumePlan('p1');
    });
    expect(onPlanDone).toHaveBeenCalledTimes(1);
  });

  it('resumePlan di un piano legacy paused: coda Thalia + handoff thalia', async () => {
    const { result, onPlanDone } = setup();
    savePlans([
      {
        id: 'legacy',
        title: 'Vecchio piano',
        steps: [{ kind: 'scene', label: 'S', payload: 'cinema' }],
        status: 'paused',
        currentIndex: 0,
        profileName: 'Giuliano',
        createdAt: 1,
        botId: 'thalia',
      } as AgentPlan,
    ]);
    // Ricarica l'hook con il piano legacy già salvato.
    const { result: result2 } = renderHook(() =>
      useAgentPlans({
        executeStep: vi.fn(async () => ({ ok: true as const })),
        onProgress: vi.fn(),
        onPlanDone,
      }),
    );
    void result;
    expect(result2.current.plans[0]?.botId).toBe('thalia');
    await act(async () => {
      result2.current.resumePlan('legacy');
    });
    await vi.waitFor(() =>
      expect(result2.current.plans[0]?.status).toBe('done'),
    );
    expect(onPlanDone).toHaveBeenCalledTimes(1);
    expect(listHandoffs()[0].fromBot).toBe('thalia');
  });
});
