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
    case 'refresh_devices': return 'refresh_devices';
    case 'scene':
    case 'smart_toggle':
    case 'speak':
    case 'delay':
      return null;
    default: return null;
  }
}

const THALIA_ID = 'thalia';

/** Filtra le azioni emesse dall'LLM tenendo solo quelle che il bot può usare.
 *  Thalia (chief of staff) può tutto; i bot specialisti solo i tool della
 *  loro scheda. Le azioni interne di lettura ('refresh_devices') passano
 *  sempre. Le azioni fuori scheda vengono scartate (il system prompt del bot
 *  gli dice già di non usarle: il filtro è difesa in profondità). */
export function filterActionsForBot(actions: ChatToolAction[], bot: BotCard): ChatToolAction[] {
  if (bot.id === THALIA_ID) return actions;
  return actions.filter((a) => {
    const tool = actionToolName(a);
    if (tool === 'refresh_devices') return true;
    if (tool === null) return false;
    return bot.tools.includes(tool);
  });
}
