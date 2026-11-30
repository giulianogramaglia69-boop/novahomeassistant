import type { ChatToolAction } from '@/hooks/useChat';
import type { BotCard } from '@/lib/agents/orgChart';

/** Mappa un'azione chat sul nome del tool dell'org chart (KNOWN_TOOLS).
 *  Ritorna null per le azioni interne/legacy che non sono tool dell'org:
 *  - 'refresh_devices': lettura interna, sempre consentita (mappata a
 *    'refresh_devices' qui sotto, non in KNOWN_TOOLS, ma innocua).
 *  - 'scene' | 'smart_toggle' | 'speak' | 'delay': azioni legacy interne,
 *    riservate a Thalia (chief of staff, accesso completo). */
export function actionToolName(action: ChatToolAction): string | null {
  switch (action.type) {
    case 'bridge_action': return 'bridge_action';
    case 'plan': return 'plan';
    case 'add_reminder': return 'add_reminder';
    case 'complete_reminder': return 'manage_reminder';
    case 'remove_reminder': return 'manage_reminder';
    case 'add_event': return 'add_event';
    case 'add_note': return 'add_note';
    case 'remember': return 'remember';
    case 'add_shopping': return 'add_shopping';
    case 'navigate': return 'navigate';
    case 'web_search': return 'web_search';
    case 'start_timer': return 'start_timer';
    case 'play_radio': return 'play_radio';
    case 'play_ambient': return 'play_ambient';
    case 'run_sequence': return 'run_sequence';
    case 'open_floating': return 'open_floating';
    case 'create_bot': return 'create_bot';
    case 'refresh_devices': return 'refresh_devices';
    case 'scene':
    case 'smart_toggle':
    case 'speak':
    case 'delay':
      return null;
    default: return null;
  }
}

/**
 * Azioni ponte di SOLA LETTURA (campo `action` del payload JSON di una
 * `bridge_action`): non modificano lo stato di nessun dispositivo.
 * Ogni altra azione ponte — power, volume_up/down, mute, launch_app,
 * source, key, play/pause, ... — è una SCRITTURA.
 */
export const READ_BRIDGE_ACTIONS: string[] = ['status'];

/**
 * Nome dell'azione ponte contenuta nel payload JSON di una `bridge_action`
 * (es. 'power', 'status'). Ritorna null se il payload manca, non è JSON o
 * non ha un campo `action` stringa.
 */
export function bridgeActionName(action: ChatToolAction): string | null {
  if (action.type !== 'bridge_action' || !action.payload) return null;
  try {
    const parsed: unknown = JSON.parse(action.payload);
    if (parsed && typeof parsed === 'object' && typeof (parsed as { action?: unknown }).action === 'string') {
      return (parsed as { action: string }).action;
    }
    return null;
  } catch {
    return null;
  }
}

const THALIA_ID = 'thalia';

/** Filtra le azioni emesse dall'LLM tenendo solo quelle che il bot può usare.
 *  Thalia (chief of staff) può tutto; i bot specialisti solo i tool della
 *  loro scheda. Le azioni interne di lettura ('refresh_devices') passano
 *  sempre. Le azioni fuori scheda vengono scartate (il system prompt del bot
 *  gli dice già di non usarle: il filtro è difesa in profondità).
 *
 *  Caso speciale `bridge_action`: il payload JSON dice COSA fa l'azione.
 *  - lettura (es. 'status'): consentita a chi ha 'bridge_action' OPPURE
 *    'bridge_read' (es. Casa Agent: solo lettura, mai scritture);
 *  - scrittura (power, volume, ...) o payload illeggibile: consentita
 *    SOLO a chi ha 'bridge_action' pieno. In dubbio si nega (fail closed). */
export function filterActionsForBot(actions: ChatToolAction[], bot: BotCard): ChatToolAction[] {
  if (bot.id === THALIA_ID) return actions;
  return actions.filter((a) => {
    const tool = actionToolName(a);
    if (tool === 'refresh_devices') return true;
    if (tool === null) return false;
    if (tool === 'bridge_action') {
      const name = bridgeActionName(a);
      if (name !== null && READ_BRIDGE_ACTIONS.includes(name)) {
        return bot.tools.includes('bridge_action') || bot.tools.includes('bridge_read');
      }
      return bot.tools.includes('bridge_action');
    }
    return bot.tools.includes(tool);
  });
}
