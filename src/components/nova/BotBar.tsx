// Barra orizzontale dei bot di Nova Home Hub.
//
// Mostra tutti i bot indirizzabili (Thalia + bot del chart, vedi
// addressableBots in orchestrator.ts) come avatar circolari con nome.
// Tap/click su un bot lo indirizza in chat (onSelect); la chip "Tutti"
// (se onSelectAll è fornita) lancia un broadcast a tutti i bot.
// Colori dei bot SOLO via style inline (niente classi Tailwind dinamiche).

import { Megaphone } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { BotCard } from '@/lib/agents/orgChart';
import { botIconComponent } from '@/lib/agents/icons';

export interface BotBarProps {
  /** Tutti i bot da mostrare, in ordine (Thalia per prima). */
  bots: BotCard[];
  /** Id del bot indirizzato / che sta rispondendo (stato attivo). */
  activeBotId?: string | null;
  /** Tap su un bot: lo indirizza in chat. */
  onSelect: (bot: BotCard) => void;
  /** Se fornita, mostra la chip "Tutti" (broadcast a tutti i bot). */
  onSelectAll?: () => void;
}

const FALLBACK_COLOR = '#64748B';

/** Barra dei bot: scroll orizzontale, niente overflow della pagina. */
export default function BotBar({
  bots,
  activeBotId,
  onSelect,
  onSelectAll,
}: BotBarProps) {
  return (
    <div
      data-testid="bot-bar"
      role="toolbar"
      aria-label="Bot"
      className="flex w-full max-w-full items-start gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border"
    >
      {onSelectAll && (
        <button
          type="button"
          aria-label="Tutti i bot"
          aria-pressed={activeBotId === 'all'}
          onClick={onSelectAll}
          className="flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center gap-1 rounded-xl px-1 py-1 transition-all hover:bg-accent active:scale-95 sm:flex-row sm:gap-2 sm:px-2"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-600 text-white">
            <Megaphone size={20} aria-hidden="true" />
          </span>
          <span className="max-w-[4.5rem] truncate text-center text-[11px] leading-tight text-muted-foreground sm:max-w-[6rem] sm:text-left">
            Tutti
          </span>
        </button>
      )}

      {bots.map((bot) => {
        const Icon = botIconComponent(bot.icon?.name);
        const color = bot.icon?.color ?? FALLBACK_COLOR;
        const active = activeBotId === bot.id;
        // Anello attivo nel colore del bot: --tw-ring-color via style
        // inline (il colore è dinamico, non può essere una classe Tailwind).
        const ringStyle: CSSProperties = active
          ? ({ '--tw-ring-color': color } as CSSProperties)
          : {};
        return (
          <button
            key={bot.id}
            type="button"
            aria-label={bot.name}
            aria-pressed={active}
            onClick={() => onSelect(bot)}
            className={`flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center gap-1 rounded-xl px-1 py-1 transition-all hover:bg-accent active:scale-95 sm:flex-row sm:gap-2 sm:px-2 ${
              active ? 'bg-accent' : ''
            }`}
          >
            <span
              aria-hidden="true"
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${
                active ? 'ring-2 ring-offset-2 ring-offset-background' : ''
              }`}
              style={{ backgroundColor: color, ...ringStyle }}
            >
              <Icon size={20} />
            </span>
            <span
              className={`max-w-[4.5rem] truncate text-center text-[11px] leading-tight sm:max-w-[6rem] sm:text-left ${
                active
                  ? 'font-bold text-foreground'
                  : 'font-medium text-muted-foreground'
              }`}
            >
              {bot.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
