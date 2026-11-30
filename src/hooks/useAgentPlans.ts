import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AgentPlan,
  AgentStep,
  describeStep,
  loadPlans,
  savePlans,
  stepNeedsConfirmation,
} from '@/lib/agent';

export interface UseAgentPlansOpts {
  executeStep: (step: AgentStep) => Promise<{ ok: boolean; message?: string }>;
  onProgress: (message: string) => void;
}

export interface UseAgentPlansResult {
  plans: AgentPlan[];
  activePlan: AgentPlan | null;
  startPlan: (plan: AgentPlan) => void;
  resumePlan: (id: string) => void;
  cancelPlan: (id: string) => void;
  pendingConfirm: AgentStep | null;
  answerConfirm: (ok: boolean) => void;
}

/** Esegue i piani dell'agente in sequenza, un passo alla volta.
 *  L'esecuzione parte solo da startPlan/resumePlan espliciti: mai in
 *  automatico al mount e mai due piani in parallelo. */
export function useAgentPlans(opts: UseAgentPlansOpts): UseAgentPlansResult {
  const [plans, setPlans] = useState<AgentPlan[]>(() => loadPlans());
  const [pendingConfirm, setPendingConfirm] = useState<AgentStep | null>(null);

  const plansRef = useRef(plans);
  /** Id del piano in esecuzione, o null. */
  const runningRef = useRef<string | null>(null);
  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);
  // Ref per le callback: il loop async non deve mai vedere closure vecchie.
  const executeStepRef = useRef(opts.executeStep);
  const onProgressRef = useRef(opts.onProgress);
  executeStepRef.current = opts.executeStep;
  onProgressRef.current = opts.onProgress;

  const commit = useCallback((next: AgentPlan[]) => {
    plansRef.current = next;
    savePlans(next);
    setPlans(next);
  }, []);

  const updatePlan = useCallback(
    (id: string, patch: Partial<AgentPlan>) => {
      commit(plansRef.current.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    },
    [commit],
  );

  // All'avvio i piani rimasti 'active' (interrotti da un reload) diventano
  // 'paused': non si esegue nulla e non si invia nessun messaggio.
  useEffect(() => {
    const loaded = loadPlans();
    if (loaded.some((p) => p.status === 'active')) {
      commit(
        loaded.map((p) =>
          p.status === 'active' ? { ...p, status: 'paused' as const } : p,
        ),
      );
    }
    // Solo al mount: la conversione è idempotente, quindi anche il doppio
    // invoke di StrictMode è innocuo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runPlan = useCallback(
    async (planId: string) => {
      runningRef.current = planId;
      try {
        const first = plansRef.current.find((p) => p.id === planId);
        if (!first) return;
        const total = first.steps.length;

        for (let i = first.currentIndex; i < total; i++) {
          const plan = plansRef.current.find((p) => p.id === planId);
          if (!plan || plan.status !== 'active') return;
          const step = plan.steps[i];

          onProgressRef.current(
            `Piano «${plan.title}»: passo ${i + 1}/${total} — ${describeStep(step)}`,
          );

          if (stepNeedsConfirmation(step)) {
            setPendingConfirm(step);
            const ok = await new Promise<boolean>((resolve) => {
              confirmResolverRef.current = resolve;
            });
            confirmResolverRef.current = null;
            setPendingConfirm(null);
            if (!ok) {
              updatePlan(planId, { status: 'cancelled' });
              onProgressRef.current(`Piano «${plan.title}» annullato.`);
              return;
            }
          }

          let result: { ok: boolean; message?: string };
          try {
            result = await executeStepRef.current(step);
          } catch (e) {
            result = {
              ok: false,
              message: e instanceof Error ? e.message : 'Errore durante il passo.',
            };
          }

          const after = plansRef.current.find((p) => p.id === planId);
          if (!after || after.status !== 'active') return;
          updatePlan(planId, { currentIndex: i + 1 });
          if (!result.ok) {
            onProgressRef.current(
              result.message ??
                `Passo ${i + 1} non riuscito: ${describeStep(step)}.`,
            );
          }
        }

        const final = plansRef.current.find((p) => p.id === planId);
        if (final && final.status === 'active') {
          updatePlan(planId, { status: 'done' });
          onProgressRef.current(`Piano «${final.title}» completato.`);
        }
      } catch (e) {
        console.error('Errore durante il piano agente:', e);
      } finally {
        if (runningRef.current === planId) runningRef.current = null;
      }
    },
    [updatePlan],
  );

  const runningPlan = useCallback((): AgentPlan | null => {
    if (!runningRef.current) return null;
    return plansRef.current.find((p) => p.id === runningRef.current) ?? null;
  }, []);

  const startPlan = useCallback(
    (plan: AgentPlan) => {
      const running = runningPlan();
      if (running) {
        onProgressRef.current(`C'è già un piano in corso: «${running.title}».`);
        return;
      }
      if (!plan.steps || plan.steps.length === 0) return;
      const fresh: AgentPlan = { ...plan, status: 'active', currentIndex: 0 };
      commit([...plansRef.current.filter((p) => p.id !== fresh.id), fresh]);
      void runPlan(fresh.id);
    },
    [commit, runPlan, runningPlan],
  );

  const resumePlan = useCallback(
    (id: string) => {
      const plan = plansRef.current.find((p) => p.id === id);
      if (!plan || plan.status !== 'paused') return;
      const running = runningPlan();
      if (running) {
        onProgressRef.current(`C'è già un piano in corso: «${running.title}».`);
        return;
      }
      updatePlan(id, { status: 'active' });
      void runPlan(id);
    },
    [runPlan, runningPlan, updatePlan],
  );

  const cancelPlan = useCallback(
    (id: string) => {
      const plan = plansRef.current.find((p) => p.id === id);
      if (!plan || plan.status === 'done' || plan.status === 'cancelled') return;
      updatePlan(id, { status: 'cancelled' });
      // Se il piano era in attesa di conferma, sblocca il loop: la risposta
      // "no" lo marca annullato e annuncia l'annullamento.
      if (runningRef.current === id && confirmResolverRef.current) {
        const resolve = confirmResolverRef.current;
        confirmResolverRef.current = null;
        resolve(false);
      }
    },
    [updatePlan],
  );

  const answerConfirm = useCallback((ok: boolean) => {
    const resolve = confirmResolverRef.current;
    if (!resolve) return;
    confirmResolverRef.current = null;
    setPendingConfirm(null);
    resolve(ok);
  }, []);

  const activePlan = plans.find((p) => p.status === 'active') ?? null;

  return {
    plans,
    activePlan,
    startPlan,
    resumePlan,
    cancelPlan,
    pendingConfirm,
    answerConfirm,
  };
}
