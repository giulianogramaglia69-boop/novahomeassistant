import {
  Routine,
  describeRoutineAction,
  describeRoutineTrigger,
} from '@/lib/routines';

interface Props {
  /** Routine (da useRoutines). */
  routines: Routine[];
  /** Attiva/disattiva: attivare = APPROVARE la routine (vedi nota sotto). */
  onToggle: (id: string, enabled: boolean) => void;
}

/** Pannello routine automatiche sui dispositivi del ponte.
 *
 * REGOLE (mostrate anche in UI):
 * - Attivare una routine = approvarla: quando scatta, le sue azioni —
 *   incluso spegnere la TV — vengono eseguite SENZA chiedere di nuovo
 *   conferma. La conferma è l'attivazione stessa.
 * - Funzionano SOLO AD APP APERTA: a app chiusa non scatta nulla
 *   (niente esecuzione in background).
 * Non confondere con RoutinesSettings (routine di proattività Supabase:
 * briefing, pre-evento, ...): queste sono routine sui DISPOSITIVI. */
const RoutinesPanel = ({ routines, onToggle }: Props) => {
  return (
    <div className="bg-card/50 border border-border rounded-[18px] p-4 backdrop-blur-sm">
      <div className="font-syne text-[0.65rem] font-bold tracking-[0.2em] text-muted-foreground uppercase mb-3">
        Routine automatiche
      </div>

      <div className="text-[0.65rem] text-muted-foreground leading-snug mb-3">
        Funzionano solo ad app aperta — a app chiusa non scatta nulla.
        Attivare una routine significa approvarla: quando scatta, le sue
        azioni (incluso spegnere la TV) vengono eseguite senza chiedere di
        nuovo conferma.
      </div>

      {routines.length === 0 && (
        <div className="text-[0.65rem] text-muted-foreground text-center py-3">
          Nessuna routine.
        </div>
      )}

      <div className="space-y-2">
        {routines.map((r) => (
          <div key={r.id} className="bg-card border border-border rounded-2xl p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[0.75rem] font-bold text-foreground truncate">{r.name}</div>
                <div className="text-[0.6rem] text-muted-foreground">{r.description}</div>
                <div className="text-[0.6rem] text-muted-foreground mt-1">
                  {describeRoutineTrigger(r)}
                  {r.actions.length > 0
                    ? ` · ${r.actions.map(describeRoutineAction).join(', ')}`
                    : ' · Nessuna azione sui dispositivi — solo messaggio in chat'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={r.enabled}
                aria-label={`${r.enabled ? 'Disattiva' : 'Attiva'} routine ${r.name}`}
                onClick={() => onToggle(r.id, !r.enabled)}
                className={`w-10 h-[22px] rounded-full relative transition-colors shrink-0 ${r.enabled ? 'bg-accent' : 'bg-muted'}`}
              >
                <span
                  className={`absolute top-[3px] w-4 h-4 rounded-full bg-white shadow transition-transform ${r.enabled ? 'left-[22px]' : 'left-[3px]'}`}
                />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RoutinesPanel;
