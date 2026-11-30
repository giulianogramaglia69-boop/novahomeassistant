import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { BridgeDevice, isBridgeTvOnline } from '@/lib/bridge';
import { BridgeDevicesHook } from '@/hooks/useBridgeDevices';
import {
  formatCountdown,
  SLEEP_TIMER_EVENT,
  SLEEP_TIMER_PRESETS,
  type SleepTimerRequest,
} from '@/lib/sleepTimer';

interface Props {
  /** La TV Samsung dal ponte (null se non scoperta). */
  tv: BridgeDevice | null;
  bridge: BridgeDevicesHook;
}

/** Telecomando virtuale della TV Samsung via ponte Nova Bridge.
 *  Se la TV è spenta o non raggiungibile i tasti sono disabilitati
 *  tranne l'accensione (che prova comunque e mostra l'errore del ponte). */
const TvRemote = ({ tv, bridge }: Props) => {
  const online = isBridgeTvOnline(tv);
  const busy = !!tv && bridge.busyAction === tv.id;
  const noTv = !tv;
  const noBridge = !bridge.configured;
  const disabled = !online || busy;

  const send = (action: string, params: Record<string, unknown> = {}) => {
    if (!tv) return;
    bridge.sendAction(tv.id, action, params).catch(() => {});
  };

  /* ── Sleep timer (punto 6) ───────────────────────────────────────────
   * Conto alla rovescia locale: allo scadere invia power off via ponte.
   * La conferma è l'impostazione stessa del timer (pulsante o voce).
   * Funziona SOLO ad app aperta e con la scheda Casa aperta: TvRemote
   * vive in HomePanel, che viene smontato cambiando scheda — lo smontaggio
   * ferma il timer e la TV non si spegne (vedi cleanup sotto). */
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);
  const [sleepError, setSleepError] = useState<string | null>(null);
  const sleepIntervalRef = useRef<number | null>(null);
  const sleepFiredRef = useRef(false);
  const tvRef = useRef(tv);
  tvRef.current = tv;
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  const stopSleepInterval = useCallback(() => {
    if (sleepIntervalRef.current) {
      window.clearInterval(sleepIntervalRef.current);
      sleepIntervalRef.current = null;
    }
  }, []);

  const startSleep = useCallback(
    (minutes: number) => {
      if (!tvRef.current) return;
      stopSleepInterval();
      setSleepError(null);
      sleepFiredRef.current = false;
      const endsAt = Date.now() + minutes * 60_000;
      setSleepRemaining(minutes * 60);
      sleepIntervalRef.current = window.setInterval(() => {
        setSleepRemaining(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
      }, 1000);
    },
    [stopSleepInterval],
  );

  const cancelSleep = useCallback(() => {
    stopSleepInterval();
    setSleepRemaining(null);
    setSleepError(null);
  }, [stopSleepInterval]);

  // Scadenza: spegne la TV via ponte con { want: 'off' }. GUARDIA
  // OBBLIGATORIA: il ponte (v1.2.1) IGNORA `want` — 'power' è un toggle
  // (KEY_POWER). Senza controllo, se la TV fosse già spenta lo scadere
  // del timer la RIACCENDEREBBE. Si controlla quindi lo stato live:
  // se la TV è già offline non si invia nulla (obiettivo già raggiunto).
  // Se è online ma il ponte risponde 503, l'errore viene mostrato
  // onestamente qui sotto (niente silent fail).
  useEffect(() => {
    if (sleepRemaining !== 0 || sleepFiredRef.current) return;
    sleepFiredRef.current = true;
    stopSleepInterval();
    setSleepRemaining(null);
    const currentTv = tvRef.current;
    if (!currentTv) return;
    if (!isBridgeTvOnline(currentTv)) return; // già spenta: niente da fare
    bridgeRef.current
      .sendAction(currentTv.id, 'power', { want: 'off' })
      .catch((e: unknown) => {
        setSleepError(e instanceof Error ? e.message : 'Spegnimento non riuscito — riprova.');
      });
  }, [sleepRemaining, stopSleepInterval]);

  // Richieste di sleep timer a voce: Index spedisce l'evento
  // 'nova-sleep-timer' (stesso pattern di 'nova-agent-action').
  useEffect(() => {
    const onSleepRequest = (e: Event) => {
      const detail = (e as CustomEvent<SleepTimerRequest>).detail;
      if (!detail || typeof detail.minutes !== 'number') return;
      startSleep(detail.minutes);
    };
    window.addEventListener(SLEEP_TIMER_EVENT, onSleepRequest);
    return () => window.removeEventListener(SLEEP_TIMER_EVENT, onSleepRequest);
  }, [startSleep]);

  // Smontaggio (cambio scheda / chiusura app): il timer si ferma.
  useEffect(() => () => stopSleepInterval(), [stopSleepInterval]);

  const btn = (
    label: string,
    ariaLabel: string,
    onClick: () => void,
    className = '',
    forceDisabled = false,
  ) => (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={`rounded-xl bg-card border border-border text-foreground text-[0.75rem] font-syne font-semibold
        transition-all active:scale-90 hover:border-primary/40 hover:bg-primary/5 disabled:opacity-30 min-h-[44px] ${className}`}
      disabled={forceDisabled || disabled}
    >
      {label}
    </button>
  );

  const powerDisabled = noTv || noBridge || busy;

  return (
    <div className="bg-card/50 border border-border rounded-[18px] p-4 backdrop-blur-sm">
      <div className="font-syne text-[0.65rem] font-bold tracking-[0.2em] text-muted-foreground uppercase mb-3">
        Telecomando TV
      </div>

      {noBridge && (
        <div className="text-[0.65rem] text-muted-foreground leading-snug mb-3">
          Ponte non configurato — inserisci URL e token nelle Impostazioni (profilo Admin).
        </div>
      )}
      {!noBridge && noTv && (
        <div className="text-[0.65rem] text-muted-foreground leading-snug mb-3">
          TV non trovata — accendila e premi Scansiona in Dispositivi reali.
        </div>
      )}
      {!noBridge && !noTv && !online && (
        <div className="text-[0.65rem] text-muted-foreground leading-snug mb-3">
          TV spenta o non raggiungibile — premi Accensione per svegliarla (Wake-on-LAN) o accendila per usare il telecomando.
        </div>
      )}

      {/* Power */}
      <div className="flex justify-center mb-3">
        <button
          type="button"
          aria-label="Accendi o spegni TV"
          onClick={() => send('power')}
          disabled={powerDisabled}
          className={`w-12 h-12 rounded-xl bg-card border text-[1.1rem] font-syne font-semibold transition-all active:scale-90 hover:border-primary/40 disabled:opacity-30 ${
            online
              ? 'border-accent text-accent shadow-[0_0_12px_hsl(var(--accent)/0.3)]'
              : 'border-destructive/50 text-destructive'
          }`}
        >
          ⏻
        </button>
      </div>

      {/* Volume · D-pad · Canali — su mobile impilati (il D-pad da 3×44px
          non entra in una colonna da ~93px), da sm in su a 3 colonne. */}
      <div className="flex flex-col gap-4 sm:grid sm:grid-cols-3 sm:gap-2 mb-3">
        {/* Volume */}
        <div className="flex flex-row sm:flex-col gap-1.5 items-center justify-center">
          <div className="text-[0.55rem] text-muted-foreground font-mono sm:mb-0.5 w-8 sm:w-auto text-center shrink-0">VOL</div>
          {btn('▲', 'Volume su', () => send('volume_up', { step: 0.05 }), 'w-11 h-11')}
          {btn('▼', 'Volume giù', () => send('volume_down', { step: 0.05 }), 'w-11 h-11')}
          {btn('🔇', 'Muto', () => send('mute'), 'w-11 h-11 text-[0.65rem]')}
        </div>

        {/* D-pad */}
        <div className="flex flex-col items-center">
          <div className="text-[0.55rem] text-muted-foreground font-mono mb-0.5">MENU</div>
          <div className="grid grid-cols-3 gap-1">
            <span />
            {btn('▲', 'Su', () => send('key', { key: 'KEY_UP' }), 'w-11 h-11')}
            <span />
            {btn('◀', 'Sinistra', () => send('key', { key: 'KEY_LEFT' }), 'w-11 h-11')}
            {btn('OK', 'OK', () => send('key', { key: 'KEY_ENTER' }), 'w-11 h-11 text-[0.6rem]')}
            {btn('▶', 'Destra', () => send('key', { key: 'KEY_RIGHT' }), 'w-11 h-11')}
            <span />
            {btn('▼', 'Giù', () => send('key', { key: 'KEY_DOWN' }), 'w-11 h-11')}
            <span />
          </div>
        </div>

        {/* Canali */}
        <div className="flex flex-row sm:flex-col gap-1.5 items-center justify-center">
          <div className="text-[0.55rem] text-muted-foreground font-mono sm:mb-0.5 w-8 sm:w-auto text-center shrink-0">CH</div>
          {btn('▲', 'Canale su', () => send('channel_up'), 'w-11 h-11')}
          {btn('▼', 'Canale giù', () => send('channel_down'), 'w-11 h-11')}
          {btn('⏸', 'Pausa', () => send('pause'), 'w-11 h-11 text-[0.65rem]')}
        </div>
      </div>

      {/* Indietro · Home · Play/Pausa */}
      <div className="grid grid-cols-3 gap-2 mb-3">
        {btn('↩ Indietro', 'Indietro', () => send('key', { key: 'KEY_RETURN' }), 'py-2 text-[0.65rem] min-w-0')}
        {btn('🏠 Home', 'Home', () => send('key', { key: 'KEY_HOME' }), 'py-2 text-[0.65rem] min-w-0')}
        {btn('▶ Play', 'Play', () => send('play'), 'py-2 text-[0.65rem] min-w-0')}
      </div>

      {/* Sorgente */}
      <div className="mb-3">
        <div className="text-[0.55rem] text-muted-foreground font-mono mb-1.5">SORGENTE</div>
        <div className="grid grid-cols-3 gap-2">
          {btn('📡 TV', 'Sorgente TV', () => send('source', { source: 'tv' }), 'py-2 text-[0.65rem]')}
          {btn('HDMI 1', 'Sorgente HDMI 1', () => send('source', { source: 'HDMI1' }), 'py-2 text-[0.65rem]')}
          {btn('HDMI 2', 'Sorgente HDMI 2', () => send('source', { source: 'HDMI2' }), 'py-2 text-[0.65rem]')}
        </div>
      </div>

      {/* App */}
      <div>
        <div className="text-[0.55rem] text-muted-foreground font-mono mb-1.5">APP</div>
        <div className="grid grid-cols-3 gap-2">
          {btn('YouTube', 'Apri YouTube', () => send('launch_app', { app_id: 'youtube' }), 'py-2 text-[0.65rem]')}
          {btn('Netflix', 'Apri Netflix', () => send('launch_app', { app_id: 'netflix' }), 'py-2 text-[0.65rem]')}
          {btn('Spotify', 'Apri Spotify', () => send('launch_app', { app_id: 'spotify' }), 'py-2 text-[0.65rem]')}
        </div>
      </div>

      {/* Sleep timer — spegne la TV allo scadere. Solo ad app aperta e con
          la scheda Casa aperta: cambiare scheda ferma il timer. */}
      <div className="mt-4 border-t border-border pt-3">
        <div className="text-[0.55rem] text-muted-foreground font-mono mb-1.5">SLEEP TIMER · SPEGNI TRA</div>
        <div className="grid grid-cols-4 gap-2">
          {SLEEP_TIMER_PRESETS.map((m) => (
            <Fragment key={m}>
              {btn(`${m} min`, `Spegni la TV tra ${m} minuti`, () => startSleep(m), 'py-2 text-[0.65rem]')}
            </Fragment>
          ))}
          <button
            type="button"
            aria-label="Annulla sleep timer"
            onClick={cancelSleep}
            disabled={sleepRemaining == null}
            className="rounded-xl bg-card border border-border text-foreground text-[0.65rem] font-syne font-semibold py-2 transition-all active:scale-90 hover:border-primary/40 hover:bg-primary/5 disabled:opacity-30 min-h-[44px]"
          >
            Annulla
          </button>
        </div>
        {sleepRemaining != null && (
          <div className="mt-2 text-center" aria-live="polite">
            <span className="font-mono text-[1rem] font-bold text-foreground">
              {formatCountdown(sleepRemaining)}
            </span>
            <span className="text-[0.6rem] text-muted-foreground"> allo spegnimento della TV</span>
          </div>
        )}
        {sleepError && (
          <div className="mt-2 text-[0.65rem] text-destructive">{sleepError}</div>
        )}
        <div className="mt-2 text-[0.6rem] text-muted-foreground leading-snug">
          Funziona solo ad app aperta, con la scheda Casa aperta: se chiudi
          l'app o cambi scheda, il timer si ferma e la TV non si spegne.
        </div>
      </div>

      {bridge.actionError && (
        <div className="mt-3 text-[0.65rem] text-destructive">{bridge.actionError}</div>
      )}
    </div>
  );
};

export default TvRemote;
