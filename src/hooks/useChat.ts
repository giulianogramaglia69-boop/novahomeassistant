import { useState, useCallback, useRef } from 'react';
import { ChatMessage, WeatherData, Reminder, Note } from '@/lib/types';
import { Timer } from '@/hooks/useTimers';
import { supabase } from '@/integrations/supabase/client';

export interface ChatContext {
  weather: WeatherData | null;
  reminders: Reminder[];
  notes?: Note[];
  timers?: Timer[];
  smartDevices?: { deviceId: string; label: string; type: string; on: boolean }[];
  /** Dispositivi reali del ponte Nova Bridge (letta dall'app, mai dal server). */
  bridgeDevices?: { id: string; label: string; type: string; online: boolean; volume?: number | null; app?: string | null; status?: string | null }[];
  calendarEvents?: any[];
  ambientPlaying?: string | null;
  profileName?: string;
  notifications?: any[];
  memory?: { key: string; value: string }[];
  shopping?: { item: string; qty: string | null; category: string | null; done: boolean }[];
  unreadMessages?: number;
  ambient?: { partOfDay: string; isWeekend: boolean; presence: boolean; visionEnabled: boolean };
  habits?: { top: { key: string; total: number }[]; nowHourHabit: string | null };
}


export interface ChatToolAction {
  type: 'add_reminder' | 'complete_reminder' | 'remove_reminder' | 'refresh_devices'
    | 'navigate' | 'web_search' | 'start_timer' | 'play_radio' | 'play_ambient'
    | 'add_event' | 'add_note' | 'remember' | 'add_shopping'
    | 'run_sequence' | 'delay' | 'scene' | 'smart_toggle' | 'speak'
    | 'open_floating' | 'bridge_action' | 'plan' | 'create_bot';
  payload?: string;
}

export interface SendMessageOptions {
  /** Scheda ruolo del bot che risponde: viene appesa al system prompt della
   *  edge function (nova-chat) come `systemExtra`. Undefined = Thalia. */
  systemExtra?: string;
  /** Nome del bot che firma la risposta in chat ('Thalia' di default). */
  fromBot?: string;
  /** Se false, il messaggio utente NON viene aggiunto (il chiamante lo ha
   *  già aggiunto con pushUserMessage — serve al broadcast a tutti i bot). */
  appendUser?: boolean;
}

export interface SendMessageResult {
  actions: ChatToolAction[];
  /** Testo della risposta dell'assistente (o messaggio d'errore). */
  reply: string;
}

/** Parsa una riga `TOOL_ACTION:KIND:payload` in arrivo dall'edge function.
 *  Ritorna null se la riga non matcha o il kind è sconosciuto.
 *  Per BRIDGE_ACTION e PLAN il payload è la stringa JSON originale. */
export function parseToolActionLine(line: string): ChatToolAction | null {
  const m = line.match(/^TOOL_ACTION:([A-Z_]+):(.*)$/s);
  if (!m) return null;
  const [, kind, payload] = m;
  switch (kind) {
    case 'ADD_REMINDER': return { type: 'add_reminder', payload };
    case 'COMPLETE_REMINDER': return { type: 'complete_reminder', payload };
    case 'REMOVE_REMINDER': return { type: 'remove_reminder', payload };
    case 'NAVIGATE': return { type: 'navigate', payload };
    case 'WEB_SEARCH': return { type: 'web_search', payload };
    case 'START_TIMER': return { type: 'start_timer', payload };
    case 'PLAY_RADIO': return { type: 'play_radio', payload };
    case 'PLAY_AMBIENT': return { type: 'play_ambient', payload };
    case 'ADD_EVENT': return { type: 'add_event', payload };
    case 'ADD_NOTE': return { type: 'add_note', payload };
    case 'REMEMBER': return { type: 'remember', payload };
    case 'ADD_SHOPPING': return { type: 'add_shopping', payload };
    case 'RUN_SEQUENCE': return { type: 'run_sequence', payload };
    case 'DELAY': return { type: 'delay', payload };
    case 'OPEN_FLOATING': return { type: 'open_floating', payload };
    case 'SCENE': return { type: 'scene', payload };
    case 'SMART_TOGGLE': return { type: 'smart_toggle', payload };
    case 'SPEAK': return { type: 'speak', payload };
    case 'BRIDGE_ACTION': return { type: 'bridge_action', payload };
    case 'PLAN': return { type: 'plan', payload };
    case 'CREATE_BOT': return { type: 'create_bot', payload };
    default: return null;
  }
}

function timeNow(): string {
  return new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

function welcomeMessage(content: string): ChatMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    content,
    timestamp: timeNow(),
    fromBot: 'Thalia',
  };
}

const WELCOME_TEXT = 'Ciao! Sono Thalia, la tua chief of staff. Accolgo le tue richieste e le smisto ai bot di Nova: posso controllare la TV, darti info sul meteo, gestire i tuoi promemoria e rispondere a qualsiasi domanda.\n\nPuoi scrivermi direttamente, usare @Nome per parlare con un bot (es. @Flight Agent), o @tutti per chiedere a tutti i bot insieme.\n\nDì **"Ehi Nova"** per attivarmi con la voce! 🎤';

export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [welcomeMessage(WELCOME_TEXT)]);
  const [isLoading, setIsLoading] = useState(false);

  // Specchio sincrono di `messages`: le chiamate concorrenti (broadcast a
  // tutti i bot) devono vedere i messaggi già accodati, non la closure
  // dello stato al momento della creazione della callback.
  const messagesRef = useRef<ChatMessage[]>([welcomeMessage(WELCOME_TEXT)]);

  const appendMessage = useCallback((m: ChatMessage) => {
    messagesRef.current = [...messagesRef.current, m];
    setMessages(messagesRef.current);
  }, []);

  /** Aggiunge il messaggio utente senza chiamare l'AI (broadcast). */
  const pushUserMessage = useCallback((content: string): ChatMessage => {
    const msg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content, timestamp: timeNow() };
    appendMessage(msg);
    return msg;
  }, [appendMessage]);

  const sendMessage = useCallback(async (input: string, context?: ChatContext, opts?: SendMessageOptions): Promise<SendMessageResult> => {
    const fromBot = opts?.fromBot ?? 'Thalia';
    const appendUser = opts?.appendUser !== false;
    let userMsg: ChatMessage | null = null;
    if (appendUser) {
      userMsg = {
        id: crypto.randomUUID(),
        role: 'user',
        content: input,
        timestamp: timeNow(),
      };
      appendMessage(userMsg);
    }
    setIsLoading(true);

    const actions: ChatToolAction[] = [];
    let reply = '';

    try {
      const apiMessages = messagesRef.current
        .filter(m => m.id !== 'welcome')
        .map(m => ({ role: m.role, content: m.content }));

      const { data, error } = await supabase.functions.invoke('nova-chat', {
        body: {
          messages: apiMessages,
          context: {
            weather: context?.weather || null,
            reminders: context?.reminders || [],
            notes: context?.notes || [],
            timers: context?.timers || [],
            smartDevices: context?.smartDevices || [],
            bridgeDevices: context?.bridgeDevices || [],
            calendarEvents: context?.calendarEvents || [],
            ambientPlaying: context?.ambientPlaying || null,
            profileName: context?.profileName || 'Giuliano',
            notifications: context?.notifications || [],
            memory: context?.memory || [],
            shopping: context?.shopping || [],
            unreadMessages: context?.unreadMessages || 0,
            ambient: context?.ambient || null,
            habits: context?.habits || null,
          },
          ...(opts?.systemExtra ? { systemExtra: opts.systemExtra } : {}),
        },
      });

      if (error) throw new Error(error.message);

      const content = data?.content || '⚠️ Nessuna risposta ricevuta.';
      reply = content;
      const toolActions: string[] = data?.tool_actions || [];

      // Process tool actions
      for (const ta of toolActions) {
        const action = parseToolActionLine(ta);
        if (action) actions.push(action);
      }

      // If the AI controlled a device, also refresh
      if (content.toLowerCase().includes('accesa') || content.toLowerCase().includes('spenta') || 
          content.toLowerCase().includes('canale') || content.toLowerCase().includes('volume')) {
        actions.push({ type: 'refresh_devices' });
      }

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content,
        timestamp: timeNow(),
        fromBot,
      };
      appendMessage(assistantMsg);
    } catch (e) {
      console.error('Chat error:', e);
      reply = '⚠️ Errore nella comunicazione con l\'AI. Riprova più tardi.';
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: reply,
        timestamp: timeNow(),
        fromBot,
      };
      appendMessage(errorMsg);
    } finally {
      setIsLoading(false);
    }

    return { actions, reply };
  }, [appendMessage]);

  const clearChat = useCallback(() => {
    const welcome = welcomeMessage('Chat svuotata. Come posso aiutarti?');
    messagesRef.current = [welcome];
    setMessages([welcome]);
  }, []);

  /** Aggiunge un messaggio dell'assistente senza chiamare l'AI: usato per
   *  conferme ed errori dei comandi locali (voce, "ricorda che...").
   *  `fromBot` di default è 'Thalia' (la chief of staff parla in chat). */
  const pushAssistant = useCallback((content: string, fromBot = 'Thalia') => {
    appendMessage({
      id: crypto.randomUUID(),
      role: 'assistant',
      content,
      timestamp: timeNow(),
      fromBot,
    });
  }, [appendMessage]);

  return { messages, isLoading, sendMessage, clearChat, pushAssistant, pushUserMessage };
}
