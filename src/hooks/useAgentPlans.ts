import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AgentPlan,
  AgentStep,
  DEFAULT_PLAN_BOT_ID,
  describeStep,
  loadPlans,
  savePlans,
  stepNeedsConfirmation,
} from '@/lib/agent';
import { addHandoff, type HandoffNote } from '@/lib/agents/sharedMemory';

export interface UseAgentPlansOpts {
  executeStep: (step: AgentStep) => Promise<{ ok: boolean; message?: string }>;
  onProgress: (message: string) => void;
  /** Chiamata UNA volta quando un piano si completa, con la nota di
   *  handoff appena scritta in memoria condivisa (Thalia la annuncia
   *  in chat). Mai chiamata per piani annullati o interrotti. */
  onPlanDone?: (plan: AgentPlan, note: HandoffNote) => void;
}

export interface UseAgentPlansResult {
  plans: AgentPlan[];
  activePlan: AgentPlan | null;
  /** Tutti i piani attivi (al massimo uno per bot). */
  activePlans: AgentPlan[];
  startPlan: (plan: AgentPlan) => void;
  resumePlan: (id: string) => void;
  cancelPlan: (id: string) => void;
  pendingConfirm: AgentStep | null;
  answerConfirm: (ok: boolean) => void;
}

/** Voce della coda di conferme power: una per piano in attesa. */
interface ConfirmEntry {
  planId: string;
  step: AgentStep;
  resolve: (ok: boolean) => void;
}

/** Slug del bot proprietario di un piano; i piani legacy senza botId
 *  appartengono a Thalia. */
function ownerBotId(plan: AgentPlan): string {
  return plan.botId?.trim() || DEFAULT_PLAN_BOT_ID;
}

/** Esegue i piani dell'agente in sequenza, un passo alla volta.
 *  Ogni bot ha la SUA coda: un piano di Flight Agent non blocca né si
 *  mescola con uno di Hotel Agent o di Thalia — al massimo un piano
 *  attivo per bot, in parallelo tra bot diversi. L'esecuzione parte solo
 *  da startPlan/resumePlan espliciti: mai in automatico al mount. */
export function useAgentPlans(opts: UseAgentPlansOpts): UseAgentPlansResult {
  const [plans, setPlans] = useState<AgentPlan[]>(() => loadPlans());
  const [pendingConfirm, setPendingConfirm] = useState<AgentStep | null>(null);

  const plansRef = useRef(plans);
  /** Piani in esecuzione, uno per bot: botId -> planId. */
  const runningRef = useRef(new Map<string, string>());
  /** Coda FIFO delle conferme power in attesa: ne viene mostrata una
   *  alla volta, in ordine di arrivo, anche se i piani sono paralleli. */
  const confirmQueueRef = useRef<ConfirmEntry[]>([]);
  // Ref per le callback: il loop async non deve mai vedere closure vecchie.
  const executeStepRef = useRef(opts.executeStep);
  const onProgressRef = useRef(opts.onProgress);
  const onPlanDoneRef = useRef(opts.onPlanDone);
  executeStepRef.current = opts.executeStep;
  onProgressRef.current = opts.onProgress;
  onPlanDoneRef.current = opts.onPlanDone;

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

  /** Mostra in UI la prima conferma in coda (o nessuna se la coda è vuota). */
  const showHeadConfirm = useCallback(() => {
    setPendingConfirm(confirmQueueRef.current[0]?.step ?? null);
  }, []);

  /** Mette in coda una conferma power e attende la risposta: i piani in
   *  parallelo non si rubano mai il resolver a vicenda. */
  const requestConfirm = useCallback((planId: string, step: AgentStep) => {
    return new Promise<boolean>((resolve) => {
      confirmQueueRef.current.push({ planId, step, resolve });
      if (confirmQueueRef.current.length === 1) setPendingConfirm(step);
    });
  }, []);

  const runPlan = useCallback(
    async (planId: string) => {
      const first = plansRef.current.find((p) => p.id === planId);
      if (!first) return;
      const botId = ownerBotId(first);
      // Guardia anti-doppio avvio (StrictMode / start rapidi): un solo
      // loop per piano e al massimo un piano in corso per bot.
      if (runningRef.current.get(botId) === planId) return;
      if (runningRef.current.has(botId)) return;
      runningRef.current.set(botId, planId);
      const failed: string[] = [];
      try {
        const total = first.steps.length;

        for (let i = first.currentIndex; i < total; i++) {
          const plan = plansRef.current.find((p) => p.id === planId);
          if (!plan || plan.status !== 'active') return;
          const step = plan.steps[i];

          onProgressRef.current(
            `Piano «${plan.title}»: passo ${i + 1}/${total} — ${describeStep(step)}`,
          );

          if (stepNeedsConfirmation(step)) {
            const ok = await requestConfirm(planId, step);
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
            failed.push(describeStep(step));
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
          // Handoff: il bot lascia in memoria condivisa cosa ha fatto e
          // cosa resta (passi falliti) — Thalia lo annuncia in chat e un
          // altro bot può riprendere da lì.
          const done = { ...final, status: 'done' as const };
          const note = addHandoff({
            fromBot: ownerBotId(final),
            task: final.title,
            result: `${final.steps.length - failed.length}/${final.steps.length} passi riusciti`,
            remaining: failed.length > 0 ? failed : undefined,
          });
          onPlanDoneRef.current?.(done, note);
        }
      } catch (e) {
        console.error('Errore durante il piano agente:', e);
      } finally {
        if (runningRef.current.get(botId) === planId) {
          runningRef.current.delete(botId);
        }
      }
    },
    [updatePlan, requestConfirm],
  );

  /** Piano in esecuzione per un bot, o null. */
  const runningPlanFor = useCallback((botId: string): AgentPlan | null => {
    const id = runningRef.current.get(botId);
    if (!id) return null;
    return plansRef.current.find((p) => p.id === id) ?? null;
  }, []);

  const startPlan = useCallback(
    (plan: AgentPlan) => {
      const botId = ownerBotId(plan);
      const running = runningPlanFor(botId);
      if (running) {
        onProgressRef.current(`C'è già un piano in corso: «${running.title}».`);
        return;
      }
      if (!plan.steps || plan.steps.length === 0) return;
      const fresh: AgentPlan = {
        ...plan,
        botId,
        status: 'active',
        currentIndex: 0,
      };
      commit([...plansRef.current.filter((p) => p.id !== fresh.id), fresh]);
      void runPlan(fresh.id);
    },
    [commit, runPlan, runningPlanFor],
  );

  const resumePlan = useCallback(
    (id: string) => {
      const plan = plansRef.current.find((p) => p.id === id);
      if (!plan || plan.status !== 'paused') return;
      const running = runningPlanFor(ownerBotId(plan));
      if (running) {
        onProgressRef.current(`C'è già un piano in corso: «${running.title}».`);
        return;
      }
      updatePlan(id, { status: 'active' });
      void runPlan(id);
    },
    [runPlan, runningPlanFor, updatePlan],
  );

  const cancelPlan = useCallback(
    (id: string) => {
      const plan = plansRef.current.find((p) => p.id === id);
      if (!plan || plan.status === 'done' || plan.status === 'cancelled') return;
      updatePlan(id, { status: 'cancelled' });
      // Se il piano era in attesa di conferma, toglie la sua voce dalla
      // coda e sblocca il loop: la risposta "no" lo marca annullato e
      // annuncia l'annullamento; le altre conferme in coda avanzano.
      const queue = confirmQueueRef.current;
      const idx = queue.findIndex((e) => e.planId === id);
      if (idx >= 0) {
        const [entry] = queue.splice(idx, 1);
        if (idx === 0) showHeadConfirm();
        entry.resolve(false);
      }
    },
    [updatePlan, showHeadConfirm],
  );

  const answerConfirm = useCallback(
    (ok: boolean) => {
      const head = confirmQueueRef.current[0];
      if (!head) return;
      confirmQueueRef.current.shift();
      showHeadConfirm();
      head.resolve(ok);
    },
    [showHeadConfirm],
  );

  const activePlans = plans.filter((p) => p.status === 'active');
  const activePlan = activePlans[0] ?? null;

  return {
    plans,
    activePlan,
    activePlans,
    startPlan,
    resumePlan,
    cancelPlan,
    pendingConfirm,
    answerConfirm,
  };
}
