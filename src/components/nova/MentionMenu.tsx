// Menu di autocomplete per le menzioni @ in chat.
//
// SOLO PRESENTAZIONALE: mostra la lista filtrata e notifica la selezione.
// Non invia nulla, non legge il testo dell'input, non gestisce i tasti:
// tutta la logica di apertura/chiusura e tastiera vive nel padre (ChatPanel)
// usando le funzioni pure di ../lib/agents/mention.ts.
//
// ---------------------------------------------------------------------------
// COME CABLARE IL MENU NEL PADRE (ChatPanel) — vedi anche mention.ts
// ---------------------------------------------------------------------------
// Stato nel padre:
//   const [mention, setMention] = useState<ActiveMention | null>(null);
//   const [highlighted, setHighlighted] = useState(0);
//
// 1) onChange / onSelect della textarea (dopo setInput):
//      const m = findActiveMention(nextValue, textarea.selectionStart);
//      setMention(m);
//      if (m) setHighlighted(0);
//    Il menu si mostra solo quando `mention !== null`.
//    Il padre passa `bots={addressableBots(chart)}` (Thalia per prima).
//
// 2) onKeyDown della textarea, PRIMA della gestione Enter-invia:
//      if (mention) {
//        const handled = handleMentionKeyDown({
//          key: e.key,
//          highlightedIndex: highlighted,
//          itemCount: mentionMenuRowCount(bots, mention.query),
//          onMove: setHighlighted,
//          onConfirm: (index) => selectRow(index),
//          onClose: () => setMention(null),
//        });
//        if (handled) { e.preventDefault(); return; }
//      }
//    selectRow(index): se la voce Tutti è mostrata (matchesAllRow(query))
//    e index === 0 -> onSelectAll(); altrimenti il bot è
//    filtered[index - allRowOffset(query)] -> onSelect(bot).
//    onSelect(bot): const r = insertMention(input, mention, bot.name);
//    setInput(r.value); setMention(null); poi riposiziona il cursore
//    a r.cursorPos (textarea.setSelectionRange + focus).
//    onSelectAll(): come onSelect ma inserisce '@tutti ' (broadcast):
//    insertMention(input, mention, 'tutti') -> "@tutti ".
//
// 3) Posizionamento: il padre avvolge textarea + menu in un div
//    `relative`; questo menu è `absolute bottom-full` e sta sopra l'input.
// ---------------------------------------------------------------------------

import { Megaphone } from 'lucide-react';
import type { BotCard } from '@/lib/agents/orgChart';
import { botIconComponent } from '@/lib/agents/icons';
import {
  allRowOffset,
  filterMentionBots,
  matchesAllRow,
} from '@/lib/agents/mention';

export interface MentionMenuProps {
  /** Tutti i bot indirizzabili (addressableBots(chart): Thalia per prima). */
  bots: BotCard[];
  /** Query digitata dopo la @ ('' = menu appena aperto). */
  query: string;
  /** Riga evidenziata, 0-based: 0 = voce "Tutti i bot" se mostrata,
   *  poi i bot filtrati in ordine (spostata di allRowOffset(query)). */
  highlightedIndex: number;
  /** L'utente ha scelto un bot. */
  onSelect: (bot: BotCard) => void;
  /** L'utente ha scelto la voce "Tutti i bot" (broadcast @tutti). */
  onSelectAll: () => void;
  /** Chiudi il menu (Esc, blur, selezione avvenuta). */
  onClose: () => void;
  /** L'evidenziatura è cambiata (hover del mouse su una riga). */
  onHighlightChange?: (index: number) => void;
}

/** Etichetta di ruolo mostrata accanto al nome. */
export function mentionRoleLabel(bot: BotCard): string {
  if (bot.id === 'thalia') return 'Chief of Staff';
  return bot.role === 'chief' ? 'Chief' : 'Bot';
}

const FALLBACK_ICON_COLOR = '#6B7280'; // grigio, quando il bot non ha icona

export default function MentionMenu({
  bots,
  query,
  highlightedIndex,
  onSelect,
  onSelectAll,
  onClose,
  onHighlightChange,
}: MentionMenuProps) {
  const filtered = filterMentionBots(bots, query);
  const showAll = matchesAllRow(query);
  const offset = allRowOffset(query);

  // Niente da mostrare: né bot né voce Tutti. Il padre di solito nasconde
  // già il menu in questo caso; qui non si rende nulla (niente crash).
  if (filtered.length === 0 && !showAll) {
    return (
      <div
        role="listbox"
        aria-label="Menzioni"
        className="absolute bottom-full left-0 z-50 mb-2 w-[min(100%,320px)] max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-2 shadow-lg"
      >
        <div className="px-3 py-2 text-[0.8rem] text-muted-foreground">
          Nessun bot trovato per &ldquo;{query}&rdquo;
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-1 w-full rounded-lg px-3 py-1.5 text-left text-[0.8rem] text-muted-foreground hover:bg-accent"
        >
          Chiudi
        </button>
      </div>
    );
  }

  const rowClass = (index: number) =>
    `flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors ${
      index === highlightedIndex ? 'bg-accent' : 'hover:bg-accent/60'
    }`;

  return (
    <div
      role="listbox"
      aria-label="Menziona un bot"
      className="absolute bottom-full left-0 z-50 mb-2 w-[min(100%,320px)] max-h-64 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-lg"
    >
      {showAll && (
        <button
          type="button"
          role="option"
          aria-selected={highlightedIndex === 0}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => onHighlightChange?.(0)}
          onClick={onSelectAll}
          className={rowClass(0)}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: '#F59E0B' }}
          >
            <Megaphone size={16} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[0.85rem] font-semibold text-foreground">
              Tutti i bot
            </span>
            <span className="block truncate text-[0.7rem] text-muted-foreground">
              Invia a tutti i bot
            </span>
          </span>
        </button>
      )}

      {filtered.map((bot, i) => {
        const index = offset + i;
        const Icon = botIconComponent(bot.icon?.name);
        return (
          <button
            key={bot.id}
            type="button"
            role="option"
            aria-selected={highlightedIndex === index}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHighlightChange?.(index)}
            onClick={() => onSelect(bot)}
            className={rowClass(index)}
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
              style={{ backgroundColor: bot.icon?.color ?? FALLBACK_ICON_COLOR }}
            >
              <Icon size={16} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[0.85rem] font-semibold text-foreground">
                {bot.name}
              </span>
              <span className="block truncate text-[0.7rem] text-muted-foreground">
                {mentionRoleLabel(bot)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
