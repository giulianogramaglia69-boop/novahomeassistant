import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { TabId, Profile } from '@/lib/types';
import { useChat, ChatToolAction, ChatContext } from '@/hooks/useChat';
import { useDevices } from '@/hooks/useDevices';
import { useReminders } from '@/hooks/useReminders';
import { useNotes } from '@/hooks/useNotes';
import { useWeather } from '@/hooks/useWeather';
import { useSmartThings } from '@/hooks/useSmartThings';
import { useBridgeDevices } from '@/hooks/useBridgeDevices';
import { useVoiceWake } from '@/hooks/useVoiceWake';
import { useRadio } from '@/hooks/useRadio';
import { useTimers } from '@/hooks/useTimers';
import { useCalendar } from '@/hooks/useCalendar';
import { useAmbientSounds } from '@/hooks/useAmbientSounds';
import { useNews } from '@/hooks/useNews';
import { useTTS } from '@/hooks/useTTS';
import { useNotifications } from '@/hooks/useNotifications';
import { useAIMemory } from '@/hooks/useAIMemory';
import { useNightMode } from '@/hooks/useNightMode';
import { useMessages } from '@/hooks/useMessages';
import { useShoppingList } from '@/hooks/useShoppingList';
import { useTheme } from '@/hooks/useTheme';
import { useProactivity } from '@/hooks/useProactivity';
import { useMacros } from '@/hooks/useMacros';
import { useEnergyUsage } from '@/hooks/useEnergyUsage';
import { useVision } from '@/hooks/useVision';
import { useHabits, partOfDay } from '@/hooks/useHabits';
import NovaHeader from '@/components/nova/NovaHeader';
import TabNav from '@/components/nova/TabNav';
import DashboardPanel from '@/components/nova/DashboardPanel';
import ChatPanel from '@/components/nova/ChatPanel';
import HomePanel from '@/components/nova/HomePanel';
import RadioPanel from '@/components/nova/RadioPanel';
import MeteoPanel from '@/components/nova/MeteoPanel';
import NotesPanel from '@/components/nova/NotesPanel';
import RemindersPanel from '@/components/nova/RemindersPanel';
import TimerPanel from '@/components/nova/TimerPanel';
import CalendarPanel from '@/components/nova/CalendarPanel';
import AmbientePanel from '@/components/nova/AmbientePanel';
import NewsPanel from '@/components/nova/NewsPanel';
import WebPanel from '@/components/nova/WebPanel';
import SpotifyPanel from '@/components/nova/SpotifyPanel';
import { googleSearch } from '@/lib/webEmbed';
import MessagesPanel from '@/components/nova/MessagesPanel';
import ShoppingPanel from '@/components/nova/ShoppingPanel';
import TrafficPanel from '@/components/nova/TrafficPanel';
import FloatingHost from '@/components/nova/FloatingHost';
import SettingsPanel from '@/components/nova/SettingsPanel';
import PinLock from '@/components/nova/PinLock';
import FamilyLogin from '@/components/nova/FamilyLogin';
import { supabase } from '@/integrations/supabase/client';
import Screensaver from '@/components/nova/Screensaver';
import NightMode from '@/components/nova/NightMode';
import FamilyPanel from '@/components/nova/FamilyPanel';
import MirrorMode from '@/components/nova/MirrorMode';
import DesktopMode from '@/components/nova/DesktopMode';
import { useAnnouncements } from '@/hooks/useNovaItems';
import { usePresenceSim } from '@/hooks/usePresenceSim';
import { parseVoiceCommand, describeVoiceCommand, VoiceCommand } from '@/lib/voiceCommands';
import { parseRememberRequest } from '@/lib/profileMemory';
import { applyCreateBotAction, loadCustomBots, loadOrgChart, removeCustomBot } from '@/lib/agents/customBots';
import { parseMention, classify, route } from '@/lib/agents/router';
import { broadcast, addressableBots, CHIEF_OF_STAFF_CARD } from '@/lib/agents/orchestrator';
import { findBot, type BotCard, type OrgChart } from '@/lib/agents/orgChart';
import { filterActionsForBot } from '@/lib/agents/toolFilter';
import { findBridgeTv, isBridgeTvOnline, BridgeError, type BridgeDevice } from '@/lib/bridge';
import { parsePlanPayload, removePlansForBot, type AgentStep } from '@/lib/agent';
import { formatHandoffSummary, loadHandoffs } from '@/lib/agents/sharedMemory';
import { useAgentPlans } from '@/hooks/useAgentPlans';
import { buildMorningSummary } from '@/lib/morningSummary';
import { buildDailyDiary, type DailyDiaryInput } from '@/lib/diary';
import { getDueStatus } from '@/lib/reminders';
import { loadWatchlist, dueForCheck, isAlert, formatShortDate } from '@/lib/travel/watchlist';
import { useRoutines } from '@/hooks/useRoutines';
import RoutinesPanel from '@/components/nova/RoutinesPanel';
import { SLEEP_TIMER_EVENT, type SleepTimerRequest } from '@/lib/sleepTimer';
import { type Routine as DeviceRoutine, type RoutineAction } from '@/lib/routines';
import {
  detectOfflineTransitions,
  shouldAlertDevice,
  markAlerted,
  loadAlertStore,
  saveAlertStore,
  OFFLINE_ALERT_THROTTLE_MS,
} from '@/lib/deviceAlerts';

const IDLE_MS = 5 * 60 * 1000;

/** Chiave localStorage: data (YYYY-MM-DD) dell'ultimo riepilogo mattutino inviato. */
const MORNING_SUMMARY_KEY = 'nova-morning-summary';

/** Chiave localStorage: data (YYYY-MM-DD) dell'ultimo diario serale inviato. */
const DIARY_KEY = 'nova-diary-date';

/** Attesa per i passi 'delay' dei piani (max 30 s, come nelle sequenze). */
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Payload di uno step/azione: stringa JSON, oggetto o stringa semplice. */
function parseStepPayload(payload: unknown): any {
  if (typeof payload === 'string') {
    const t = payload.trim();
    if (t.startsWith('{') || t.startsWith('[')) {
      try { return JSON.parse(t); } catch { return payload; }
    }
    return payload;
  }
  return payload ?? null;
}

/** Nome logico ('tv'/'chromecast') o id/nome reale → id dispositivo del ponte. */
function resolveBridgeTargetId(device: string, devices: BridgeDevice[]): string | null {
  if (device === 'tv') return findBridgeTv(devices)?.id ?? null;
  if (device === 'chromecast') return devices.find((d) => d.type === 'chromecast')?.id ?? null;
  return devices.find((d) => d.id === device || d.name.toLowerCase() === device.toLowerCase())?.id ?? null;
}

/** 'on'/'off' da params.want, altrimenti dalla label (Accendere/Spegnere). */
function powerWantFrom(params: Record<string, unknown>, label: string): 'on' | 'off' {
  if (params.want === 'on' || params.want === 'off') return params.want;
  const l = label.toLowerCase();
  if (l.includes('spegnere') || l.includes('spegni')) return 'off';
  if (l.includes('accendere') || l.includes('accendi')) return 'on';
  return 'on';
}

/** Secondi da un payload timer/delay: {seconds|secondi}, {minutes|minuti},
 *  numero (secondi) o stringa numerica. Default `fallback` se assente. */
function payloadSeconds(p: any, fallback = 60): number {
  if (typeof p === 'number' && Number.isFinite(p) && p > 0) return p;
  if (typeof p === 'string') {
    const n = Number(p);
    if (Number.isFinite(n) && n > 0) return n;
    return fallback;
  }
  if (p && typeof p === 'object') {
    const s = p.seconds ?? p.secondi;
    if (typeof s === 'number' && s > 0) return s;
    const m = p.minutes ?? p.minuti;
    if (typeof m === 'number' && m > 0) return m * 60;
  }
  return fallback;
}

const Index = () => {
  const [unlocked, setUnlocked] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  // Accesso famiglia (Supabase Auth): finché non c'è sessione l'app resta
  // sulla schermata di login, PRIMA del PIN. La sessione persiste
  // (persistSession: true) e sopravvive ai reload.
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAuthed(!!data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthed(!!session);
    });
    return () => subscription.unsubscribe();
  }, []);
  const [tab, setTab] = useState<TabId>('dashboard');
  const chat = useChat();
  const devices = useDevices();
  const pName = profile?.name;
  const reminders = useReminders(pName);
  const notes = useNotes(pName);
  const weather = useWeather();
  const smart = useSmartThings();
  const bridge = useBridgeDevices();
  const radio = useRadio();
  const timers = useTimers();
  const calendar = useCalendar(pName);
  const ambient = useAmbientSounds();
  const news = useNews();
  const tts = useTTS();
  const notif = useNotifications(pName);
  const memory = useAIMemory(pName);
  const msgs = useMessages(pName);
  const shopping = useShoppingList(pName);
  useTheme();
  const nightMode = useNightMode();
  // Modalità notte: mette in pausa i suoni ambientali quando si attiva.
  // Alla chiusura non si riprendono da soli (l'utente li riavvia se vuole).
  useEffect(() => {
    if (nightMode.enabled) ambient.stop?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nightMode.enabled]);
  const macrosHook = useMacros(pName);
  const devicesOn = devices.devicesOn;
  const totalWattage = devices.totalWattage;
  const energy = useEnergyUsage(
    devices.devices.map(d => ({ id: d.id, label: d.name, room: d.room, wattage: d.wattage || 0, on: d.on }))
  );
  const habits = useHabits(pName);
  const proactive = useProactivity({
    profileName: pName,
    weather: weather.weather,
    events: calendar.events,
    totalKwh: energy.totalKwh,
    speak: (t: string) => tts.speak(t),
    addNotification: (n) => notif.addNotification({ type: n.type, title: n.title, body: n.body }),
    habitForHour: habits.habitForHour,
  });
  const vision = useVision({
    onPresenceChange: (p) => {
      if (p) window.dispatchEvent(new CustomEvent('nova-presence'));
    },
  });
  const prevMsgCount = useRef(chat.messages.length);
  // Comando vocale in attesa di conferma (solo accensione/spegnimento TV:
  // l'azione ponte 'power' è un toggle, quindi si conferma prima).
  const pendingVoiceCmd = useRef<VoiceCommand | null>(null);

  // ── Routine automatiche (punto 5) ───────────────────────────────────
  // Valutate ogni 30 s da useRoutines QUANDO L'APP È APERTA (niente
  // background): a app chiusa non scatta nulla. L'esecuzione vive qui:
  // 'power' è un toggle e il ponte ignora `want`, quindi si controlla lo
  // stato live prima di inviare (come executeStep) e si salta l'azione se
  // lo stato è già quello voluto. La conferma è l'approvazione della
  // routine stessa (toggle nel pannello), non una conferma allo scatto.
  const routines = useRoutines({
    devices: bridge.devices,
    onFire: async (routine: DeviceRoutine, actions: RoutineAction[]) => {
      for (const a of actions) {
        const targetId = bridge.devices.find((d) => d.id === a.deviceId)?.id;
        if (!targetId) {
          chat.pushAssistant(`Routine "${routine.name}": dispositivo ${a.deviceId} non trovato nel ponte.`);
          continue;
        }
        try {
          if (a.action === 'power') {
            const want = (a.params as { want?: string } | undefined)?.want;
            const online = isBridgeTvOnline(findBridgeTv(bridge.devices));
            if (want === 'on' && online) continue; // già accesa
            if (want === 'off' && !online) continue; // già spenta
          }
          await bridge.sendAction(targetId, a.action, a.params ?? {});
        } catch (e) {
          chat.pushAssistant(`Routine "${routine.name}": ${e instanceof BridgeError ? e.message : 'azione non riuscita.'}`);
        }
      }
      if (routine.id === 'buongiorno') {
        // Stesso riepilogo del mattino, ma scatenato dalla routine: la
        // chiave MORNING_SUMMARY_KEY (controllata prima) evita il doppio
        // invio con l'effetto mattutino.
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        try {
          if (localStorage.getItem(MORNING_SUMMARY_KEY) !== today) {
            localStorage.setItem(MORNING_SUMMARY_KEY, today);
            const eventsToday = calendar.getEventsForDate(today);
            const openReminders = reminders.reminders.filter((r) => !r.done).map((r) => r.text);
            const offlineDevices = bridge.devices
              .filter((d) => d.status === 'offline' || d.live?.online === false)
              .map((d) => d.name);
            chat.pushAssistant(buildMorningSummary({
              profileName: profile?.name || 'Giuliano',
              weather: weather.weather,
              eventsToday: eventsToday.map((e) => ({ title: e.title, startTime: e.startTime })),
              openReminders,
              offlineDevices,
              hour: now.getHours(),
            }));
          }
        } catch { /* ignore */ }
      }
      if (routine.id === 'cinema') devices.applyScene('cinema');
      chat.pushAssistant(`Routine "${routine.name}" eseguita.`);
    },
  });

  useEffect(() => {
    notif.checkTimers(timers.timers);
  }, [timers.timers, notif.checkTimers]);

  useEffect(() => {
    const iv = setInterval(() => notif.checkCalendar(calendar.events), 60_000);
    notif.checkCalendar(calendar.events);
    return () => clearInterval(iv);
  }, [calendar.events, notif.checkCalendar]);

  useEffect(() => {
    notif.checkWeather(weather.weather);
  }, [weather.weather, notif.checkWeather]);

  useEffect(() => {
    if (chat.messages.length > prevMsgCount.current) {
      const lastMsg = chat.messages[chat.messages.length - 1];
      if (lastMsg?.role === 'assistant' && lastMsg.id !== 'welcome') {
        tts.speak(lastMsg.content);
      }
    }
    prevMsgCount.current = chat.messages.length;
  }, [chat.messages, tts]);

  // ── Proattività dispositivi ──────────────────────────────────────
  // Avvisa una volta per dispositivo (throttle 6h) quando passa
  // online → offline o sparisce dall'elenco, e quando il ponte torna
  // raggiungibile dopo un errore. Il primo caricamento è la baseline:
  // nessun avviso all'avvio.
  const prevBridgeSnapshot = useRef<Array<{ id: string; label: string; status: string }> | null>(null);
  const prevBridgeError = useRef(false);
  useEffect(() => {
    const snapshot = bridge.devices.map((d) => ({ id: d.id, label: d.name, status: d.status }));
    const hadError = prevBridgeError.current;
    if (prevBridgeSnapshot.current === null) {
      prevBridgeSnapshot.current = snapshot;
      prevBridgeError.current = !!bridge.error;
      return;
    }
    const now = Date.now();
    let store = loadAlertStore();
    let changed = false;
    for (const t of detectOfflineTransitions(prevBridgeSnapshot.current, snapshot)) {
      if (shouldAlertDevice(t.id, now, store, OFFLINE_ALERT_THROTTLE_MS)) {
        store = markAlerted(t.id, now, store);
        changed = true;
        // 'device' non è (ancora) nel tipo NovaNotification: come già fa
        // useProactivity, si passa con cast.
        void notif.addNotification({ type: 'device', title: 'Dispositivo offline', body: `${t.label} non risponde più.` });
        chat.pushAssistant(`${t.label} non risponde più — controllo il ponte.`);
      }
    }
    if (bridge.error && !hadError) {
      // Il ponte è appena diventato irraggiungibile (una sola volta, 6h).
      if (shouldAlertDevice('bridge', now, store, OFFLINE_ALERT_THROTTLE_MS)) {
        store = markAlerted('bridge', now, store);
        changed = true;
        void notif.addNotification({ type: 'device', title: 'Ponte non raggiungibile', body: 'Il ponte Nova non risponde.' });
        chat.pushAssistant('Il ponte Nova non risponde — controllo la connessione.');
      }
    } else if (!bridge.error && hadError) {
      if (shouldAlertDevice('bridge', now, store, OFFLINE_ALERT_THROTTLE_MS)) {
        store = markAlerted('bridge', now, store);
        changed = true;
        chat.pushAssistant('Ponte di nuovo raggiungibile.');
      }
    }
    if (changed) saveAlertStore(store);
    prevBridgeSnapshot.current = snapshot;
    prevBridgeError.current = !!bridge.error;
  }, [bridge.devices, bridge.error, chat.pushAssistant, notif.addNotification]);

  // ── Riepilogo mattutino in chat ──────────────────────────────────
  // Una sola volta al giorno, tra le 7:00 e le 12:00, dopo lo sblocco:
  // meteo, eventi di oggi, promemoria aperti, dispositivi offline.
  // Solo messaggio in chat, niente TTS; le routine restano in useProactivity.
  useEffect(() => {
    if (!unlocked || !profile) return;
    const now = new Date();
    const hour = now.getHours();
    if (hour < 7 || hour >= 12) return;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    try {
      if (localStorage.getItem(MORNING_SUMMARY_KEY) === today) return;
    } catch { return; }
    // Aspetta che meteo e ponte abbiano finito il caricamento, così il
    // riepilogo non parte con dati vuoti (l'effetto si riattiva al cambio).
    if (weather.loading || bridge.loading) return;
    try { localStorage.setItem(MORNING_SUMMARY_KEY, today); } catch { /* ignore */ }
    const eventsToday = calendar.getEventsForDate(today);
    const openReminders = reminders.reminders.filter((r) => !r.done).map((r) => r.text);
    const offlineDevices = bridge.devices
      .filter((d) => d.status === 'offline' || d.live?.online === false)
      .map((d) => d.name);
    chat.pushAssistant(buildMorningSummary({
      profileName: profile.name,
      weather: weather.weather,
      eventsToday: eventsToday.map((e) => ({ title: e.title, startTime: e.startTime })),
      openReminders,
      offlineDevices,
      hour,
    }));
  }, [unlocked, profile, weather.weather, weather.loading, bridge.devices, bridge.loading, calendar.getEventsForDate, reminders.reminders, chat.pushAssistant]);

  // ── Diario giornaliero (punto 7) ────────────────────────────────────
  // Solo dati reali già disponibili (promemoria completati oggi — serve
  // Reminder.completedAt, vedi useReminders — piani completati dalle
  // handoff notes, promemoria in scadenza domani, eventi di domani,
  // dispositivi offline, watchlist da riverificare). Se non c'è niente
  // da dire, il builder lo dice: niente invenzioni. Definito PRIMA di
  // tryHandleLocalCommand (che lo usa): l'array delle dipendenze di
  // useCallback viene valutato subito, quindi una definizione dopo
  // sarebbe un ReferenceError (TDZ). I nomi dei bot si leggono dal chart
  // persistito (loadOrgChart), sempre aggiornato, senza dipendere dallo
  // state orgChart dichiarato più sotto.
  const collectDiaryInput = useCallback((): DailyDiaryInput | null => {
    if (!profile) return null;
    const now = new Date();
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowNoon = new Date(tomorrow);
    tomorrowNoon.setHours(12, 0, 0, 0);
    const chart = loadOrgChart();
    return {
      profileName: profile.name,
      hour: now.getHours(),
      completedReminders: reminders.reminders
        .filter((r) => r.done && r.completedAt && new Date(r.completedAt).getTime() >= startOfToday.getTime())
        .map((r) => r.text),
      completedPlans: loadHandoffs()
        .filter((h) => h.createdAt >= startOfToday.getTime())
        .map((h) => ({ botName: findBot(chart, h.fromBot)?.name ?? h.fromBot, title: h.task })),
      openRemindersDueTomorrow: reminders.reminders
        .filter((r) => !r.done && getDueStatus(r.dueDate, tomorrowNoon) === 'dueToday')
        .map((r) => r.text),
      eventsTomorrow: calendar.getEventsForDate(ymd(tomorrow)).map((e) => ({ title: e.title, startTime: e.startTime })),
      offlineDevices: bridge.devices
        .filter((d) => d.status === 'offline' || d.live?.online === false)
        .map((d) => d.name),
      watchedTripsDue: loadWatchlist()
        .filter((t) => dueForCheck(t, now) || isAlert(t))
        .map((t) => {
          const dates = t.returnDate
            ? `${formatShortDate(t.departDate)}–${formatShortDate(t.returnDate)}`
            : formatShortDate(t.departDate);
          return `${t.origin}→${t.destination} ${dates} — prezzo da riverificare`;
        }),
      isFridayTomorrow: tomorrow.getDay() === 5,
    };
  }, [profile, reminders.reminders, calendar.getEventsForDate, bridge.devices]);

  // ── Comandi locali (voce/testo) che agiscono davvero ──────────────
  // Intercettati PRIMA della chat AI: il controllo TV via SmartThings
  // dell'edge function è morto (TV non più su SmartThings), quello reale
  // passa dal ponte Nova Bridge. Solo accensione/spegnimento chiede
  // conferma in chat (l'azione ponte 'power' è un toggle); gli altri
  // comandi eseguono subito. "ricorda che..." salva nella memoria del
  // profilo attivo senza passare dall'AI (deterministico).
  const runVoiceCommand = useCallback(async (cmd: VoiceCommand) => {
    if (!bridge.configured) {
      chat.pushAssistant('Ponte non configurato — inserisci URL e token nelle Impostazioni (profilo Admin).');
      return;
    }
    const targetId = cmd.target === 'tv'
      ? findBridgeTv(bridge.devices)?.id ?? null
      : bridge.devices.find(d => d.type === 'chromecast')?.id ?? null;
    if (!targetId) {
      chat.pushAssistant(cmd.target === 'tv'
        ? 'TV non trovata — accendila e premi Scansiona in Casa.'
        : 'Chromecast non trovato — controlla che sia acceso e premi Scansiona in Casa.');
      return;
    }
    // Accensione/spegnimento: ricontrolla lo stato live al momento
    // dell'esecuzione (la TV può essere cambiata dal telecomando fisico
    // mentre si aspettava la conferma).
    if (cmd.kind === 'power') {
      const online = isBridgeTvOnline(findBridgeTv(bridge.devices));
      if (cmd.want === 'on' && online) { chat.pushAssistant('La TV è già accesa.'); return; }
      if (cmd.want === 'off' && !online) { chat.pushAssistant('La TV è già spenta.'); return; }
    }
    let action = cmd.kind;
    let params: Record<string, unknown> = {};
    if (cmd.kind === 'volume_up' || cmd.kind === 'volume_down') params = { step: 0.05 };
    else if (cmd.kind === 'launch_app') params = { app_id: cmd.app };
    else if (cmd.kind === 'source') params = { source: cmd.source };
    try {
      await bridge.sendAction(targetId, action, params);
      chat.pushAssistant(`${describeVoiceCommand(cmd)} — fatto.`);
    } catch (e) {
      chat.pushAssistant(`Non sono riuscito: ${e instanceof BridgeError ? e.message : 'azione non riuscita — riprova.'}`);
    }
  }, [bridge, chat]);

  const handleVoiceCommand = useCallback((cmd: VoiceCommand) => {
    if (cmd.kind === 'sleep_timer') {
      // Sleep timer TV (punto 6): l'impostazione stessa è la conferma
      // (niente pendingVoiceCmd, niente runVoiceCommand). Il timer vive
      // in TvRemote (scheda Casa): si va lì e si spedisce l'evento
      // 'nova-sleep-timer', stesso pattern di 'nova-agent-action'.
      // Solo ad app aperta e con la scheda Casa aperta: cambiando scheda
      // TvRemote si smonta e il timer si ferma.
      const tv = findBridgeTv(bridge.devices);
      if (!isBridgeTvOnline(tv)) { chat.pushAssistant('La TV è già spenta — niente da spegnere.'); return; }
      setTab('home');
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent<SleepTimerRequest>(SLEEP_TIMER_EVENT, { detail: { minutes: cmd.minutes, source: 'voice' } }));
      }, 50);
      chat.pushAssistant(`${describeVoiceCommand(cmd)} — la TV si spegnerà tra ${cmd.minutes} minuti (solo con l'app aperta, scheda Casa).`);
      return;
    }
    if (cmd.kind === 'power') {
      const tv = findBridgeTv(bridge.devices);
      const online = isBridgeTvOnline(tv);
      if (cmd.want === 'on' && online) { chat.pushAssistant('La TV è già accesa.'); return; }
      if (cmd.want === 'off' && !online) { chat.pushAssistant('La TV è già spenta.'); return; }
      pendingVoiceCmd.current = cmd;
      const desc = describeVoiceCommand(cmd);
      chat.pushAssistant(`Vuoi davvero ${desc.charAt(0).toLowerCase() + desc.slice(1)}? Rispondi sì per confermare o no per annullare.`);
      return;
    }
    void runVoiceCommand(cmd);
  }, [bridge.devices, chat, runVoiceCommand]);

  // Esecuzione di un passo di piano agente (useAgentPlans): ritorna solo
  // { ok, message } — nessun pushAssistant interno; i progressi passano
  // da onProgress. La conferma power la gestisce l'hook (pendingConfirm).
  const executeStep = useCallback(async (step: AgentStep): Promise<{ ok: boolean; message?: string }> => {
    try {
      const p = parseStepPayload(step.payload);
      switch (step.kind) {
        case 'bridge': {
          const device = typeof p?.device === 'string' ? p.device : typeof p?.deviceId === 'string' ? p.deviceId : 'tv';
          const action = typeof p?.action === 'string' ? p.action : 'power';
          const params = (p?.params && typeof p.params === 'object' ? p.params : {}) as Record<string, unknown>;
          const label = typeof p?.label === 'string' && p.label ? p.label : step.label;
          const targetId = resolveBridgeTargetId(device, bridge.devices);
          if (!targetId) return { ok: false, message: `Dispositivo "${device}" non trovato nel ponte.` };
          if (action === 'power') {
            const want = powerWantFrom(params, label);
            const online = isBridgeTvOnline(findBridgeTv(bridge.devices));
            if (want === 'on' && online) return { ok: true, message: 'TV già accesa' };
            if (want === 'off' && !online) return { ok: true, message: 'TV già spenta' };
            await bridge.sendAction(targetId, 'power', {});
            return { ok: true, message: want === 'on' ? 'TV accesa' : 'TV spenta' };
          }
          await bridge.sendAction(targetId, action, params);
          return { ok: true, message: `Fatto: ${label}.` };
        }
        case 'scene': {
          const sceneId = typeof p === 'string' ? p : String(p?.id ?? p?.scene ?? p?.name ?? p?.title ?? '');
          const scene = devices.applyScene(sceneId);
          if (!scene) return { ok: false, message: `Scena "${sceneId}" non trovata.` };
          return { ok: true, message: `Scena ${scene.label} applicata.` };
        }
        case 'timer': {
          // Il piano può dare secondi, minuti, o un numero (secondi).
          const seconds = payloadSeconds(p);
          const label = typeof p?.label === 'string' && p.label ? p.label : 'Timer';
          const id = timers.add(label, Math.max(1, Math.round(seconds / 60)));
          timers.start(id);
          return { ok: true, message: `Timer "${label}" avviato.` };
        }
        case 'radio': {
          if (p?.action === 'stop') { radio.stop(); return { ok: true, message: 'Radio spenta.' }; }
          const name = String(p?.station ?? p?.name ?? '').toLowerCase();
          const station = radio.stations.find(s =>
            s.name.toLowerCase().includes(name) || s.id.toLowerCase().includes(name)
          ) || radio.stations[0];
          if (!station) return { ok: false, message: 'Nessuna stazione radio disponibile.' };
          radio.toggle(station.id);
          return { ok: true, message: `Radio: ${station.name}.` };
        }
        case 'ambient': {
          if (p?.action === 'stop') { ambient.stop?.(); return { ok: true, message: 'Suoni ambientali spenti.' }; }
          const name = String(p?.sound ?? p?.name ?? '').toLowerCase();
          const s = ambient.sounds.find(x => x.name.toLowerCase().includes(name) || x.id.toLowerCase().includes(name));
          if (!s) return { ok: false, message: `Suono "${p?.sound ?? p?.name ?? ''}" non trovato.` };
          ambient.toggle(s.id);
          return { ok: true, message: `Suono ambientale: ${s.name}.` };
        }
        case 'navigate': {
          const tabId = typeof p === 'string' ? p : String(p?.tab ?? p?.page ?? p?.name ?? '');
          if (!tabId) return { ok: false, message: 'Destinazione non indicata.' };
          setTab(tabId as TabId);
          return { ok: true };
        }
        case 'speak': {
          const text = typeof p === 'string' ? p : String(p?.text ?? step.label ?? '');
          if (text) tts.speak(text);
          return { ok: true };
        }
        case 'delay': {
          const seconds = Math.min(30, payloadSeconds(p, 1));
          await sleep(seconds * 1000);
          return { ok: true };
        }
        default:
          return { ok: false, message: `Passo "${step.kind}" non supportato.` };
      }
    } catch (e) {
      return { ok: false, message: e instanceof BridgeError ? e.message : 'Passo non riuscito — riprova.' };
    }
  }, [bridge, devices, timers, radio, ambient, tts]);

  // Note di handoff già annunciate in chat: un piano completato viene
  // riepilogato da Thalia una sola volta, anche con re-render/StrictMode.
  const announcedHandoffs = useRef(new Set<string>());

  const agentPlans = useAgentPlans({
    executeStep,
    onProgress: (m: string) => chat.pushAssistant(m),
    onPlanDone: (_plan, note) => {
      if (announcedHandoffs.current.has(note.id)) return;
      announcedHandoffs.current.add(note.id);
      const botName = findBot(orgChart, note.fromBot)?.name ?? note.fromBot;
      chat.pushAssistant(formatHandoffSummary(note, botName), 'Thalia');
    },
  });

  const handleToolActions = useCallback((actions: ChatToolAction[], botId = 'thalia') => {
    for (const action of actions) {
      window.dispatchEvent(new CustomEvent('nova-agent-action', { detail: action }));
      switch (action.type) {
        case 'add_reminder':
          if (action.payload) reminders.add(action.payload);
          break;
        case 'complete_reminder':
          if (action.payload !== undefined) {
            const idx = parseInt(action.payload);
            const r = reminders.reminders[idx];
            if (r) reminders.toggleDone(r.id);
          }
          break;
        case 'remove_reminder':
          if (action.payload !== undefined) {
            const idx = parseInt(action.payload);
            const r = reminders.reminders[idx];
            if (r) reminders.remove(r.id);
          }
          break;
        case 'refresh_devices':
          smart.fetchDevices();
          bridge.refresh();
          break;
        case 'navigate':
          if (action.payload) setTab(action.payload as TabId);
          break;
        case 'web_search':
          if (action.payload) {
            const q = encodeURIComponent(action.payload);
            window.dispatchEvent(new CustomEvent('nova-web-go', { detail: googleSearch(action.payload) }));
            setTab('web');
          }
          break;
        case 'start_timer':
          try {
            const p = JSON.parse(action.payload || '{}');
            const minutes = Math.max(1, Math.round((p.seconds || 60) / 60));
            const id = timers.add(p.label || 'Timer AI', minutes);
            timers.start(id);
          } catch { /* ignore */ }
          break;
        case 'play_radio':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.action === 'stop') { radio.stop(); break; }
            const name = (p.station || '').toLowerCase();
            const station = radio.stations.find(s =>
              s.name.toLowerCase().includes(name) || s.id.toLowerCase().includes(name)
            ) || radio.stations[0];
            if (station) radio.toggle(station.id);
          } catch { /* ignore */ }
          break;
        case 'play_ambient':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.action === 'stop') { ambient.stop?.(); break; }
            const name = (p.sound || '').toLowerCase();
            const s = ambient.sounds.find(x => x.name.toLowerCase().includes(name) || x.id.toLowerCase().includes(name));
            if (s) ambient.toggle(s.id);
          } catch { /* ignore */ }
          break;
        case 'add_event':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.title && p.date && p.startTime && p.endTime) {
              calendar.addEvent({ title: p.title, date: p.date, startTime: p.startTime, endTime: p.endTime, description: p.description });
            }
          } catch { /* ignore */ }
          break;
         case 'add_note':
          if (action.payload) notes.add(action.payload);
          break;
        case 'remember':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.key && p.value) memory.remember(p.key, p.value);
          } catch { /* ignore */ }
          break;
        case 'add_shopping':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.item) shopping.add(p.item, p.qty, p.category);
          } catch { /* ignore */ }
          break;
        case 'run_sequence':
          try {
            const steps = JSON.parse(action.payload || '[]') as { type: string; payload?: string }[];
            (async () => {
              for (const s of steps) {
                try {
                  const pl = s.payload ? (s.payload.startsWith('{') || s.payload.startsWith('[') ? JSON.parse(s.payload) : s.payload) : null;
                  if (s.type === 'navigate' && typeof pl === 'string') setTab(pl as TabId);
                  else if (s.type === 'scene' && typeof pl === 'string') devices.applyScene(pl);
                  else if (s.type === 'smart_toggle' && typeof pl === 'string') smart.toggleDevice(pl);
                  else if (s.type === 'radio') { if (pl?.action === 'stop') radio.stop(); else { const st = radio.stations.find(x => x.name.toLowerCase().includes((pl?.station||'').toLowerCase())); if (st) radio.toggle(st.id); } }
                  else if (s.type === 'ambient') { if (pl?.action === 'stop') ambient.stop?.(); else { const sd = ambient.sounds.find(x => x.name.toLowerCase().includes((pl?.sound||'').toLowerCase())); if (sd) ambient.toggle(sd.id); } }
                  else if (s.type === 'timer') { const id = timers.add(pl?.label || 'Timer', Math.max(1, Math.round((pl?.seconds || 60) / 60))); timers.start(id); }
                  else if (s.type === 'speak' && typeof pl === 'string') tts.speak(pl);
                  else if (s.type === 'delay') await new Promise(r => setTimeout(r, Math.min(30000, (Number(pl)||1)*1000)));
                } catch { /* skip step */ }
                await new Promise(r => setTimeout(r, 200));
              }
            })();
          } catch { /* ignore */ }
          break;
        case 'delay':
          // Standalone delay — no-op (only meaningful inside sequences)
          break;
        case 'bridge_action': {
          // Azione ponte dall'AI: payload JSON
          // {"device":"tv","action":"power","params":{},"label":"Accendere la TV"}.
          // Power sulla TV passa dalla conferma in chat esistente
          // (handleVoiceCommand); tutto il resto esegue subito.
          try {
            const p = JSON.parse(action.payload || '{}');
            const device = typeof p.device === 'string' ? p.device : 'tv';
            const act = typeof p.action === 'string' ? p.action : '';
            const params = (p.params && typeof p.params === 'object' ? p.params : {}) as Record<string, unknown>;
            const label = typeof p.label === 'string' && p.label ? p.label : `${act} ${device}`;
            const tvId = findBridgeTv(bridge.devices)?.id;
            const isTv = device === 'tv' || (tvId !== undefined && device === tvId);
            if (act === 'power' && isTv) {
              handleVoiceCommand({ kind: 'power', target: 'tv', want: powerWantFrom(params, label) });
              break;
            }
            void (async () => {
              const targetId = resolveBridgeTargetId(device, bridge.devices);
              if (!targetId) {
                chat.pushAssistant(`Dispositivo "${device}" non trovato nel ponte — controlla che sia acceso e premi Scansiona in Casa.`);
                return;
              }
              try {
                await bridge.sendAction(targetId, act, params);
                await bridge.refresh({ silent: true });
                chat.pushAssistant(`Fatto: ${label}.`);
              } catch (e) {
                chat.pushAssistant(`Non sono riuscito: ${e instanceof BridgeError ? e.message : 'azione non riuscita — riprova.'}`);
              }
            })();
          } catch {
            chat.pushAssistant('Non sono riuscito a leggere l’azione per il dispositivo — riprova.');
          }
          break;
        }
        case 'plan': {
          const plan = parsePlanPayload(action.payload || '');
          // Il piano appartiene al bot che ha risposto: finisce nella SUA
          // coda, isolata da quelle degli altri bot.
          if (plan) agentPlans.startPlan({ ...plan, botId });
          else chat.pushAssistant('Non sono riuscito a leggere il piano — riprova.');
          break;
        }
        case 'open_floating':
          try {
            const p = JSON.parse(action.payload || '{}');
            if (p.target || p.url) {
              window.dispatchEvent(new CustomEvent('nova-open-floating', { detail: p }));
            }
          } catch { /* ignore */ }
          break;
        case 'create_bot': {
          // Tool di Einstein: la specifica arriva dall'LLM, la validazione
          // e il salvataggio avvengono qui (l'app è l'unica che può
          // scrivere in localStorage). Se la specifica è invalida, lo si
          // dice in chat invece di far credere che il bot esista.
          // NOTA: il chart si rilegge da loadOrgChart() invece di usare
          // lo state orgChart — lo state è dichiarato più sotto (riga 840)
          // e metterlo nelle dipendenze di questo useCallback darebbe un
          // ReferenceError TDZ al primo render (app bianca). Lo state è
          // sempre in sync con localStorage, quindi la rilettura è
          // equivalente.
          const r = applyCreateBotAction(action.payload, loadOrgChart());
          if (r.ok) {
            setOrgChart(r.chart);
          } else {
            chat.pushAssistant(
              `Non sono riuscito a creare il bot: ${r.errors.join(' ')}`,
              botId === 'einstein' ? 'Einstein' : 'Thalia',
            );
          }
          break;
        }
      }
    }
  }, [reminders, smart, bridge, timers, radio, ambient, calendar, notes, memory, shopping, devices, tts, chat, handleVoiceCommand, agentPlans]);

  /** true se l'input è stato gestito localmente (niente chiamata all'AI). */
  const tryHandleLocalCommand = useCallback(async (input: string): Promise<boolean> => {
    const trimmed = input.trim();
    // Conferma in sospeso di un piano agente: PRIMA di quella vocale.
    // L'hook annuncia da solo l'annullamento: qui non si duplica il messaggio.
    const pendingPlan = agentPlans.pendingConfirm;
    if (pendingPlan) {
      if (/^(sì|si|ok|okay|conferma|va bene|certo|fai pure|procedi|esegui)\b/i.test(trimmed)) {
        agentPlans.answerConfirm(true);
        return true;
      }
      if (/^(no|annulla|lascia|non farlo|fermo|basta)\b/i.test(trimmed)) {
        agentPlans.answerConfirm(false);
        return true;
      }
      // Altro testo: si cancella la conferma in sospeso e si continua.
      agentPlans.answerConfirm(false);
    }
    const pending = pendingVoiceCmd.current;
    if (pending) {
      if (/^(sì|si|ok|okay|conferma|va bene|certo|fai pure|procedi|esegui)\b/i.test(trimmed)) {
        pendingVoiceCmd.current = null;
        await runVoiceCommand(pending);
        return true;
      }
      if (/^(no|annulla|lascia|non farlo|fermo|basta)\b/i.test(trimmed)) {
        pendingVoiceCmd.current = null;
        chat.pushAssistant('Ok, annullato.');
        return true;
      }
      // Altro testo: si cancella la conferma in sospeso e si continua.
      pendingVoiceCmd.current = null;
    }
    if (/riprendi (il )?piano/i.test(trimmed)) {
      const paused = agentPlans.plans.find((pl) => pl.status === 'paused');
      if (paused) {
        agentPlans.resumePlan(paused.id);
        return true;
      }
    }
    // Diario giornaliero (punto 7): "com'è andata oggi?" / "diario" —
    // solo dati reali, mai inventati (vedi collectDiaryInput).
    if (/^(com['’]è andata oggi|come è andata la giornata|diario)\b/i.test(trimmed)) {
      const input = collectDiaryInput();
      if (input) chat.pushAssistant(buildDailyDiary(input), 'Thalia');
      return true;
    }
    const rem = parseRememberRequest(trimmed);
    if (rem) {
      await memory.remember(rem.key, rem.value);
      chat.pushAssistant(`Ricordato: ${rem.value}`);
      return true;
    }
    const cmd = parseVoiceCommand(trimmed);
    if (cmd) {
      handleVoiceCommand(cmd);
      return true;
    }
    return false;
  }, [chat, memory, runVoiceCommand, handleVoiceCommand, agentPlans, collectDiaryInput]);

  /** Org chart dell'organizzazione Nova (Thalia chief of staff + Divisione A
   *  Viaggi + Divisione B Casa + bot creati con Einstein, persistiti in
   *  localStorage). È uno state, non un useMemo: la creazione di un bot
   *  (CreateBotModal) lo aggiorna e la BotBar/menu @/router lo vedono subito. */
  const [orgChart, setOrgChart] = useState<OrgChart>(() => loadOrgChart());
  const handleBotCreated = useCallback((next: OrgChart) => setOrgChart(next), []);
  /** Id dei bot creati con Einstein (gli unici eliminabili dalla barra). */
  const customBotIds = useMemo(
    () => new Set(loadCustomBots().bots.map((b) => b.id)),
    [orgChart],
  );
  /** Eliminazione confermata di un bot creato: rimuove bot + piani e aggiorna il chart (BotBar/menu @/router lo vedono subito). */
  const handleBotDeleted = useCallback((bot: BotCard) => {
    removeCustomBot(bot.id);
    removePlansForBot(bot.id);
    setOrgChart(loadOrgChart());
  }, []);

  // Trigger serale: una sola volta al giorno, alle 21:00, ad app aperta
  // (stesso pattern del riepilogo mattutino; l'effetto si riattiva a ogni
  // refresh del ponte, quindi scatta entro ~30 s dalle 21:00). Solo testo
  // in chat, niente TTS.
  useEffect(() => {
    if (!unlocked || !profile) return;
    const now = new Date();
    if (now.getHours() !== 21) return;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    try {
      if (localStorage.getItem(DIARY_KEY) === today) return;
    } catch { return; }
    try { localStorage.setItem(DIARY_KEY, today); } catch { /* ignore */ }
    const input = collectDiaryInput();
    if (input) chat.pushAssistant(buildDailyDiary(input), 'Thalia');
  }, [unlocked, profile, bridge.devices, collectDiaryInput, chat.pushAssistant]);

  /** Contesto passato alla chat (e alla edge function nova-chat). */
  const buildChatContext = useCallback((): ChatContext => ({
    weather: weather.weather,
    reminders: reminders.reminders,
    notes: notes.notes,
    timers: timers.timers,
    smartDevices: smart.devices.map(d => ({ deviceId: d.deviceId, label: d.label, type: d.type, on: d.on })),
    bridgeDevices: bridge.devices.map(d => ({
      id: d.id,
      label: d.name,
      type: d.type,
      online: d.status === 'online' && d.live?.online !== false,
      status: d.status,
      volume: d.live?.volume_level ?? null,
      app: d.live?.app ?? null,
    })),
    calendarEvents: calendar.getUpcomingEvents(10),
    ambientPlaying: ambient.playing,
    profileName: profile?.name || 'Giuliano',
    notifications: notif.notifications.slice(0, 10),
    memory: memory.items.map(m => ({ key: m.key, value: m.value })),
    shopping: shopping.items.slice(0, 30).map(s => ({ item: s.item, qty: s.qty, category: s.category, done: s.done })),
    unreadMessages: msgs.unreadCount,
    ambient: {
      partOfDay: partOfDay(),
      isWeekend: [0, 6].includes(new Date().getDay()),
      presence: vision.present,
      visionEnabled: vision.enabled,
    },
    habits: {
      top: habits.topHabits(8).map(h => ({ key: h.key, total: h.total })),
      nowHourHabit: habits.habitForHour(new Date().getHours())?.key || null,
    },
  }), [weather.weather, reminders.reminders, notes.notes, timers.timers, smart.devices, bridge.devices, calendar, ambient.playing, profile, notif.notifications, memory.items, shopping.items, msgs.unreadCount, habits, vision.present, vision.enabled]);

  const sendWithContext = useCallback(async (input: string) => {
    if (await tryHandleLocalCommand(input)) return;
    habits.log(input);
    const context = buildChatContext();
    const trimmed = input.trim();

    // Broadcast a tutti i bot: Thalia distribuisce e ogni bot risponde con
    // la propria firma. Le risposte arrivano già in chat come messaggi
    // separati (con fromBot), quindi l'aggregate non viene ripubblicato.
    if (/^(@tutti|a tutti|broadcast)\b/i.test(trimmed)) {
      const text = trimmed.replace(/^(@tutti|a tutti|broadcast)\b[:\s]*/i, '').trim() || trimmed;
      chat.pushUserMessage(text);
      await broadcast(text, orgChart, async (bot) => {
        const { actions, reply } = await chat.sendMessage(text, context, {
          systemExtra: bot.id === 'thalia' ? undefined : bot.systemPrompt,
          fromBot: bot.name,
          appendUser: false,
        });
        handleToolActions(filterActionsForBot(actions, bot), bot.id);
        return reply;
      });
      return;
    }

    // Routing. Menzione a un bot specialista + compito di un altro bot:
    // il bot menzionato INOLTRA a quello giusto e lo dice in chat.
    // (La classificazione va fatta sul testo senza la menzione, altrimenti
    // la parola del nome — es. "Hotel" — falserebbe il punteggio.)
    const mention = parseMention(trimmed);
    const mentionedBot = mention ? findBot(orgChart, mention) : null;
    let target: BotCard = CHIEF_OF_STAFF_CARD;
    let forwardNote: string | null = null;
    if (mentionedBot) {
      let textForClassify = trimmed;
      const atIdx = trimmed.toLowerCase().indexOf(`@${mention.toLowerCase()}`);
      if (atIdx >= 0) {
        textForClassify = (trimmed.slice(0, atIdx) + trimmed.slice(atIdx + mention.length + 1)).trim();
      }
      const winner = classify(textForClassify, orgChart);
      if (winner && winner.id !== mentionedBot.id) {
        target = winner;
        forwardNote = `${mentionedBot.name} ha inoltrato a ${winner.name}.`;
      } else {
        target = mentionedBot;
      }
    } else {
      const r = route(trimmed, null, orgChart);
      target = r.botId === 'thalia' ? CHIEF_OF_STAFF_CARD : findBot(orgChart, r.botId) ?? CHIEF_OF_STAFF_CARD;
      if (r.forwardedFrom && r.trace.length > 0) forwardNote = r.trace[0];
    }

    chat.pushUserMessage(input);
    if (forwardNote) chat.pushAssistant(forwardNote, 'Thalia');
    const { actions } = await chat.sendMessage(input, context, {
      systemExtra: target.id === 'thalia' ? undefined : target.systemPrompt,
      fromBot: target.name,
      appendUser: false,
    });
    handleToolActions(filterActionsForBot(actions, target), target.id);
  }, [chat, buildChatContext, handleToolActions, habits, orgChart, tryHandleLocalCommand]);

  const [mirror, setMirror] = useState(false);
  const [desktop, setDesktop] = useState(false);

  const handleVoiceResult = useCallback((text: string) => {
    const t = text.toLowerCase();
    const d: any = document;
    const isFs = !!(d.fullscreenElement || d.webkitFullscreenElement);
    if (/esci.*schermo intero/.test(t)) { if (isFs) (d.exitFullscreen || d.webkitExitFullscreen)?.call(d); return; }
    if (/schermo intero/.test(t)) { const el: any = document.documentElement; if (!isFs) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el); return; }
    if (/(chiudi|esci).*specchio/.test(t)) { setMirror(false); return; }
    if (/specchio/.test(t)) { setMirror(true); return; }
    if (/(chiudi|esci).*desktop/.test(t)) { setDesktop(false); return; }
    if (/(modalit[aà]|apri) desktop/.test(t)) { setDesktop(true); return; }
    window.dispatchEvent(new CustomEvent('nova-agent-user', { detail: text }));
    if (!desktop) setTab('chat');
    sendWithContext(text);
  }, [sendWithContext, desktop]);

  const voice = useVoiceWake(handleVoiceResult);

  // Idle screensaver
  const [idle, setIdle] = useState(false);
  useAnnouncements(pName, tts.speak);
  const presence = usePresenceSim(smart.devices, smart.toggleDevice);
  const idleTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!unlocked) return;
    const reset = () => {
      setIdle(false);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    const events: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'];
    events.forEach(ev => window.addEventListener(ev, reset, { passive: true }));
    window.addEventListener('nova-presence', reset as EventListener);
    reset();
    return () => {
      events.forEach(ev => window.removeEventListener(ev, reset));
      window.removeEventListener('nova-presence', reset as EventListener);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
    };
  }, [unlocked]);

  const handleLogout = useCallback(() => {
    setUnlocked(false);
    setProfile(null);
    setTab('dashboard');
    tts.stop();
  }, [tts]);

  if (authed === null) {
    return (
      <div className="flex flex-col items-center justify-center h-dvh bg-background select-none">
        <p className="text-muted-foreground text-[0.65rem] tracking-[0.25em] uppercase">Caricamento…</p>
      </div>
    );
  }

  if (!authed) {
    return <FamilyLogin />;
  }

  if (!unlocked || !profile) {
    return <PinLock onUnlock={(p) => { setProfile(p); setUnlocked(true); }} />;
  }

  const renderTab = (t: TabId) => {
    switch (t) {
      case 'dashboard':
        return (
          <DashboardPanel
            messages={chat.messages}
            isLoading={chat.isLoading}
            onSend={sendWithContext}
            smartDevices={smart.devices}
            smartLoading={smart.loading}
            onSmartToggle={smart.toggleDevice}
            stations={radio.stations}
            playing={radio.playing}
            onRadioToggle={radio.toggle}
            notes={notes.notes}
            onAddNote={notes.add}
            onRemoveNote={notes.remove}
            onNavigate={setTab}
            timers={timers.timers}
            onTimerNavigate={() => setTab('timer')}
            onTimerStart={timers.start}
            onTimerPause={timers.pause}
            weather={weather.weather}
            upcomingEvents={calendar.getUpcomingEvents(3)}
            voiceState={voice.state}
            onVoiceStart={voice.startListening}
            onVoiceStop={voice.stopListening}
            newsItems={news.items}
            newsLoading={news.loading}
            profile={profile}
            ambientSounds={ambient.sounds}
            ambientPlaying={ambient.playing}
            onAmbientToggle={ambient.toggle}
            ttsSpeaking={tts.speaking}
            totalWattage={totalWattage}
            devicesOn={devicesOn}
          />
        );
      case 'chat':
        return (
          <ChatPanel
            messages={chat.messages}
            isLoading={chat.isLoading}
            onSend={sendWithContext}
            voiceState={voice.state}
            voiceStatusText={voice.statusText}
            onVoiceStart={voice.startListening}
            onVoiceStop={voice.stopListening}
            bots={addressableBots(orgChart)}
            orgChart={orgChart}
            onBotCreated={handleBotCreated}
            deletableBotIds={customBotIds}
            onDeleteBot={handleBotDeleted}
          />
        );
      case 'home':
        return (
          <>
            <HomePanel
              bridge={bridge}
              profileName={profile.name}
              reminders={reminders.reminders}
              shoppingItems={shopping.items}
              upcomingEvents={calendar.getUpcomingEvents(5)}
              onNavigate={setTab}
              onAskThalia={(message) => {
                sendWithContext(message);
                setTab('chat');
              }}
            />
            <RoutinesPanel routines={routines.routines} onToggle={routines.setEnabled} />
          </>
        );
      case 'radio':
        return (
          <RadioPanel
            stations={radio.stations}
            playing={radio.playing}
            loading={radio.loading}
            volume={radio.volume}
            onToggle={radio.toggle}
            onVolumeChange={radio.changeVolume}
          />
        );
      case 'meteo':
        return <MeteoPanel weather={weather.weather} loading={weather.loading} />;
      case 'reminders':
        return (
          <NotesPanel
            notes={notes.notes}
            onAdd={notes.add}
            onRemove={notes.remove}
            onEdit={notes.edit}
          />
        );
      case 'timer':
        return (
          <TimerPanel
            timers={timers.timers}
            onAdd={timers.add}
            onStart={timers.start}
            onPause={timers.pause}
            onReset={timers.reset}
            onRemove={timers.remove}
          />
        );
      case 'calendar':
        return (
          <CalendarPanel
            events={calendar.events}
            onAdd={calendar.addEvent}
            onUpdate={calendar.updateEvent}
            onRemove={calendar.removeEvent}
            getEventsForDate={calendar.getEventsForDate}
          />
        );
      case 'ambiente':
        return (
          <AmbientePanel
            sounds={ambient.sounds}
            playing={ambient.playing}
            volume={ambient.volume}
            onToggle={ambient.toggle}
            onVolumeChange={ambient.changeVolume}
          />
        );
      case 'news':
        return <NewsPanel items={news.items} loading={news.loading} error={news.error} onRefresh={news.refresh} />;
      case 'web':
        return <WebPanel />;
      case 'spotify':
        return <SpotifyPanel />;
      case 'messages':
        return <MessagesPanel profile={profile} messages={msgs.messages} onSend={msgs.send} onMarkRead={msgs.markRead} />;
      case 'shopping':
        return <ShoppingPanel items={shopping.items} onAdd={shopping.add} onToggle={shopping.toggle} onRemove={shopping.remove} onClearDone={shopping.clearDone} />;
      case 'traffic':
        return <TrafficPanel />;
      case 'settings':
        return (
          <SettingsPanel
            onClearChat={chat.clearChat}
            onDetectLocation={weather.detectLocation}
            profile={profile}
            onLogout={handleLogout}
            notifSettings={notif.settings}
            onNotifSettingChange={notif.updateSetting}
            ttsEnabled={tts.enabled}
            onTtsToggle={tts.toggle}
            memoryItems={memory.items}
            onForgetMemory={memory.forget}
            voiceAlwaysOn={voice.alwaysOn}
            onVoiceAlwaysOnToggle={() => voice.setAlwaysOn(!voice.alwaysOn)}
            routines={proactive.routines}
            onUpdateRoutine={proactive.updateRoutine}
            bridgeConfig={bridge.config}
            onSaveBridgeConfig={bridge.saveConfig}
            onTestBridge={() => bridge.refresh()}
            nightModeEnabled={nightMode.enabled}
            onNightModeToggle={nightMode.toggle}
            macros={macrosHook.macros}
            onAddMacro={macrosHook.add}
            onRemoveMacro={macrosHook.remove}
            vision={{
              enabled: vision.enabled,
              active: vision.active,
              present: vision.present,
              motionLevel: vision.motionLevel,
              toggle: vision.toggle,
              videoRef: vision.videoRef,
              profileName: profile.name,
            }}
          />
        );
      case 'family':
        return <FamilyPanel profileName={profile.name} onAddShopping={(i) => shopping.add(i)} presence={presence} deviceCount={smart.devices.length} />;
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col h-dvh w-full max-w-full min-w-0 relative z-[1]">
      <NovaHeader
        ttsEnabled={tts.enabled}
        ttsSpeaking={tts.speaking}
        onTtsToggle={tts.toggle}
        onTtsStop={tts.stop}
        profile={profile}
        notifications={notif.notifications}
        unreadCount={notif.unreadCount}
        onMarkRead={notif.markRead}
        onClearNotifications={notif.clearAll}
        voiceState={voice.state}
        voiceAlwaysOn={voice.alwaysOn}
        nightModeEnabled={nightMode.enabled}
        onNightModeToggle={nightMode.toggle}
        onMirror={() => setMirror(true)}
        onDesktop={() => setDesktop(true)}
      />
      <TabNav active={tab} onChange={setTab} />
      <main className="flex-1 overflow-hidden flex flex-col min-w-0">
        {renderTab(tab)}
      </main>

      {voice.statusText && (
        <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-0 right-0 z-50 px-4 pb-2 pointer-events-none">
          <div className={`rounded-xl px-4 py-2.5 text-xs font-mono text-center backdrop-blur-lg border transition-all ${
            voice.state === 'listening' ? 'bg-primary/15 border-primary/30 text-primary' :
            voice.state === 'processing' ? 'bg-accent/15 border-accent/30 text-accent' :
            voice.state === 'error' ? 'bg-destructive/15 border-destructive/30 text-destructive' :
            'bg-card/90 border-border text-muted-foreground'
          }`}>
            {voice.state === 'listening' && <span className="inline-block w-2 h-2 rounded-full bg-primary animate-pulse mr-2" />}
            {voice.statusText}
          </div>
        </div>
      )}

      {idle && !nightMode.enabled && (
        <Screensaver
          weather={weather.weather}
          events={calendar.getUpcomingEvents(5)}
          onDismiss={() => setIdle(false)}
        />
      )}

      {nightMode.enabled && (
        <NightMode
          weather={weather.weather}
          notifications={notif.notifications}
          unreadCount={notif.unreadCount}
          greeting={(() => {
            const h = new Date().getHours();
            if (h >= 22 || h < 6) return 'Buonanotte';
            if (h < 12) return 'Buongiorno';
            if (h < 18) return 'Buon pomeriggio';
            return 'Buonasera';
          })()}
          onClose={() => nightMode.setEnabled(false)}
        />
      )}

      {desktop && (
        <DesktopMode
          onExit={() => setDesktop(false)}
          renderPanel={renderTab}
          chat={
            <ChatPanel
              messages={chat.messages}
              isLoading={chat.isLoading}
              onSend={(m) => { window.dispatchEvent(new CustomEvent('nova-agent-user', { detail: m })); sendWithContext(m); }}
              voiceState={voice.state}
              voiceStatusText={voice.statusText}
              onVoiceStart={voice.startListening}
              onVoiceStop={voice.stopListening}
              bots={addressableBots(orgChart)}
              orgChart={orgChart}
              onBotCreated={handleBotCreated}
              deletableBotIds={customBotIds}
              onDeleteBot={handleBotDeleted}
            />
          }
        />
      )}

      {mirror && (
        <MirrorMode weather={weather.weather} events={calendar.getUpcomingEvents(3)} onClose={() => setMirror(false)} />
      )}

      {vision.active && (
        <div className="fixed top-2 right-2 z-[100] flex items-center gap-1.5 px-2 py-1 rounded-full bg-destructive/20 border border-destructive/40 backdrop-blur-md pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse" />
          <span className="text-[0.5rem] font-mono font-bold text-destructive tracking-wider uppercase">REC</span>
        </div>
      )}

      <FloatingHost renderPanel={renderTab} />
    </div>
  );
};

export default Index;
