// Barra orizzontale dei bot di Nova Home Hub.
//
// Mostra tutti i bot indirizzabili (Thalia + bot del chart, vedi
// addressableBots in orchestrator.ts) come avatar circolari con nome.
// Tap/click su un bot lo indirizza in chat (onSelect); la chip "Tutti"
// (se onSelectAll è fornita) lancia un broadcast a tutti i bot.
// Colori dei bot SOLO via style inline (niente classi Tailwind dinamiche).

import { Megaphone, Plus, X } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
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
  /** Se fornita, mostra la chip "＋ Crea bot" (apre il form di Einstein). */
  onCreateBot?: () => void;
  /** Id dei bot eliminabili (solo quelli creati con Einstein): mostrano una ×. */
  deletableBotIds?: ReadonlySet<string>;
  /** Eliminazione confermata di un bot creato (il padre rimuove bot + piani e aggiorna il chart). */
  onDeleteBot?: (bot: BotCard) => void;
}

const FALLBACK_COLOR = '#64748B';

/** Barra dei bot: scroll orizzontale, niente overflow della pagina. */
export default function BotBar({
  bots,
  activeBotId,
  onSelect,
  onSelectAll,
  onCreateBot,
  deletableBotIds,
  onDeleteBot,
}: BotBarProps) {
  // Eliminazione in due tap (niente window.confirm: su mobile è brutto e
  // blocca): primo tap sulla × arma la conferma su quel bot, secondo tap
  // elimina. Un tap su un bot (indirizzamento) disarma la conferma.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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
        const deletable = !!onDeleteBot && !!deletableBotIds?.has(bot.id);
        const confirming = confirmDeleteId === bot.id;
        return (
          <div key={bot.id} className="relative shrink-0">
            <button
              type="button"
              aria-label={bot.name}
              aria-pressed={active}
              onClick={() => {
                setConfirmDeleteId(null);
                onSelect(bot);
              }}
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
            {deletable && (
              <button
                type="button"
                aria-label={
                  confirming
                    ? `Conferma eliminazione di ${bot.name}`
                    : `Elimina bot ${bot.name}`
                }
                title={
                  confirming
                    ? `Tocca di nuovo per eliminare ${bot.name}`
                    : `Elimina ${bot.name}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirming) {
                    setConfirmDeleteId(null);
                    onDeleteBot(bot);
                  } else {
                    setConfirmDeleteId(bot.id);
                  }
                }}
                // 24px visivi: eccezione al target 44px (è un'azione
                // secondaria e distruttiva, dietro conferma in due tap).
                className={`absolute -right-0.5 -top-0.5 flex h-6 items-center justify-center rounded-full border shadow-sm transition-all active:scale-95 ${
                  confirming
                    ? 'min-w-[4.5rem] border-destructive bg-destructive px-2 text-[11px] font-bold text-destructive-foreground'
                    : 'w-6 border-border bg-secondary text-muted-foreground hover:text-foreground'
                }`}
              >
                {confirming ? 'Elimina' : <X size={13} aria-hidden="true" />}
              </button>
            )}
          </div>
        );
      })}

      {onCreateBot && (
        <button
          type="button"
          aria-label="Crea bot"
          onClick={onCreateBot}
          className="flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center gap-1 rounded-xl px-1 py-1 transition-all hover:bg-accent active:scale-95 sm:flex-row sm:gap-2 sm:px-2"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-primary/50 text-primary">
            <Plus size={20} aria-hidden="true" />
          </span>
          <span className="max-w-[4.5rem] truncate text-center text-[11px] font-medium leading-tight text-muted-foreground sm:max-w-[6rem] sm:text-left">
            Crea bot
          </span>
        </button>
      )}
    </div>
  );
}
