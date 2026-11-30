// Hook routine automatiche (punto 5).
//
// Valuta le routine ogni 30 s (default) QUANDO L'APP È APERTA — setInterval,
// niente background execution: a app chiusa non scatta NULLA.
// A ogni scatto chiama onFire(routine, actions); L'ESECUZIONE delle azioni
// ponte NON avviene qui ma in Index (vedi SPEC di cablaggio nel report):
// lì si controlla lo stato live prima di inviare 'power' (toggle) e si
// scrive il messaggio in chat. Questo hook non tocca mai il ponte.
//
// Stato dispositivi: passato come parametro `devices` (dal hook
// useBridgeDevices di Index, che già fa auto-refresh ogni 30 s).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BridgeDevice } from '@/lib/bridge';
import {
  DEFAULT_ROUTINES,
  Routine,
  RoutineAction,
  RoutineDeviceState,
  isRoutineDue,
  loadLastFired,
  loadRoutines,
  saveLastFired,
  saveRoutines,
} from '@/lib/routines';

/** Stato ponte di un dispositivo, ai fini dei trigger: online solo se
 *  status 'online' e stato live non false; tutto il resto è 'offline'
 *  (incluso 'unknown'). */
function bridgeDeviceState(dev: BridgeDevice | undefined): RoutineDeviceState {
  if (!dev) return 'offline';
  if (dev.status !== 'online') return 'offline';
  if (dev.live && dev.live.online === false) return 'offline';
  return 'online';
}

export interface UseRoutinesOptions {
  /** Dispositivi del ponte (da useBridgeDevices). */
  devices: BridgeDevice[];
  /** Chiamata a ogni scatto di routine, con le azioni ponte da eseguire. */
  onFire: (routine: Routine, actions: RoutineAction[]) => void;
  /** Intervallo di valutazione in ms (default 30 s). */
  intervalMs?: number;
}

export function useRoutines({ devices, onFire, intervalMs = 30_000 }: UseRoutinesOptions) {
  const [routines, setRoutinesState] = useState<Routine[]>(() => loadRoutines());
  const routinesRef = useRef(routines);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const onFireRef = useRef(onFire);
  onFireRef.current = onFire;
  // Ultimo scatto per routine (persistito: un reload non fa riscattare
  // una routine oraria già scattata oggi). Caricato una sola volta al
  // mount (lazy, per non rileggere localStorage a ogni render).
  const lastFiredRef = useRef<Record<string, number>>({});
  const lastFiredLoadedRef = useRef(false);
  if (!lastFiredLoadedRef.current) {
    lastFiredLoadedRef.current = true;
    lastFiredRef.current = loadLastFired();
  }
  // Ultimo stato noto per i trigger device (solo in memoria: al primo
  // controllo dopo un reload lo stato precedente è sconosciuto e la
  // routine device NON scatta — serve un vero cambio osservato).
  const lastKnownRef = useRef<Record<string, RoutineDeviceState | null>>({});

  const setRoutines = useCallback((next: Routine[]) => {
    routinesRef.current = next;
    setRoutinesState(next);
    saveRoutines(next);
  }, []);

  /** Attiva/disattiva una routine. Attivare = APPROVARE la routine:
   *  approvedByUser diventa true e vale come consenso alle sue azioni
   *  (incluso spegnere la TV) senza ulteriori conferme allo scatto.
   *  Disattivare non revoca l'approvazione registrata. */
  const setEnabled = useCallback(
    (id: string, enabled: boolean) => {
      setRoutines(
        routinesRef.current.map((r) =>
          r.id === id ? { ...r, enabled, approvedByUser: enabled ? true : r.approvedByUser } : r,
        ),
      );
    },
    [setRoutines],
  );

  const evaluate = useCallback(() => {
    const now = new Date();
    const devs = devicesRef.current;
    for (const routine of routinesRef.current) {
      let deviceArg: { current: RoutineDeviceState; lastKnown: RoutineDeviceState | null } | undefined;
      let deviceTriggerId: string | null = null;
      const trigger = routine.trigger;
      if (trigger.kind === 'device') {
        deviceTriggerId = trigger.deviceId;
        const dev = devs.find((d) => d.id === deviceTriggerId);
        deviceArg = {
          current: bridgeDeviceState(dev),
          lastKnown: lastKnownRef.current[deviceTriggerId] ?? null,
        };
      }
      const lastFired = lastFiredRef.current[routine.id] ?? null;
      if (isRoutineDue(routine, now, lastFired, deviceArg)) {
        lastFiredRef.current[routine.id] = now.getTime();
        saveLastFired(lastFiredRef.current);
        onFireRef.current(routine, routine.actions);
      }
      // Aggiorna lo stato noto DOPO la valutazione, così il prossimo
      // controllo vede il cambio.
      if (deviceArg && deviceTriggerId) {
        lastKnownRef.current[deviceTriggerId] = deviceArg.current;
      }
    }
  }, []);

  // Valutazione immediata al mount + ogni intervalMs finché l'app è aperta.
  useEffect(() => {
    evaluate();
    const iv = window.setInterval(evaluate, intervalMs);
    return () => window.clearInterval(iv);
  }, [evaluate, intervalMs]);

  return { routines, setEnabled, evaluate };
}

// Re-export per comodità dei call site (evita un secondo import da lib).
export { DEFAULT_ROUTINES };
export type { Routine, RoutineAction };
