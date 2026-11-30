import { useState, useRef, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { ChatMessage } from '@/lib/types';
import { VoiceState } from '@/hooks/useVoiceWake';
import BotBar from '@/components/nova/BotBar';
import CreateBotModal from '@/components/nova/CreateBotModal';
import MentionMenu from '@/components/nova/MentionMenu';
import { type BotCard, type OrgChart } from '@/lib/agents/orgChart';
import { normalizeText, parseMention } from '@/lib/agents/router';
import { isCurrentDeviceIOSWithoutSpeechRecognition } from '@/hooks/useSpeechInput';
import {
  allRowOffset,
  filterMentionBots,
  findActiveMention,
  handleMentionKeyDown,
  insertMention,
  matchesAllRow,
  mentionMenuRowCount,
  type ActiveMention,
} from '@/lib/agents/mention';

interface Props {
  messages: ChatMessage[];
  isLoading: boolean;
  onSend: (msg: string) => void;
  voiceState: VoiceState;
  voiceStatusText: string;
  onVoiceStart: () => void;
  onVoiceStop: () => void;
  /** Tutti i bot indirizzabili (addressableBots(chart): Thalia per prima). */
  bots: BotCard[];
  /** Org chart corrente (serve al form "Crea bot": divisioni + validazione). */
  orgChart: OrgChart;
  /** Chart aggiornato dopo la creazione di un bot (risale a Index). */
  onBotCreated: (nextChart: OrgChart) => void;
  /** Id dei bot eliminabili (creati con Einstein) e callback di eliminazione confermata (risale a Index). */
  deletableBotIds?: ReadonlySet<string>;
  onDeleteBot?: (bot: BotCard) => void;
}

const ChatPanel = ({ messages, isLoading, onSend, voiceState, voiceStatusText, onVoiceStart, onVoiceStop, bots, orgChart, onBotCreated, deletableBotIds, onDeleteBot }: Props) => {
  const [input, setInput] = useState('');
  const [mention, setMention] = useState<ActiveMention | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [showCreateBot, setShowCreateBot] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Il menu @ si mostra solo se c'è una menzione attiva E almeno una riga
  // selezionabile (bot filtrati e/o voce "Tutti i bot").
  const showMenu = mention !== null && mentionMenuRowCount(bots, mention.query) > 0;

  // Chiudi il menu con un tap/click fuori dall'area input (il menu usa
  // onMouseDown + preventDefault, quindi i suoi click non arrivano qui).
  useEffect(() => {
    if (!mention) return;
    const onDown = (e: MouseEvent) => {
      if (inputWrapRef.current && !inputWrapRef.current.contains(e.target as Node)) {
        setMention(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [mention]);

  /** Bot attivo nella barra: quello indirizzato nell'input, altrimenti l'ultimo che ha risposto. */
  const activeBotId = useMemo(() => {
    // findBot del router vuole un OrgChart: qui la lista è già BotCard[].
    const findAddressable = (idOrName: string): BotCard | undefined => {
      const q = normalizeText(idOrName);
      return bots.find((b) => normalizeText(b.id) === q || normalizeText(b.name) === q);
    };
    const m = parseMention(input);
    if (m) {
      const n = normalizeText(m);
      if (n === 'thalia') return 'thalia';
      if (n === 'tutti' || n.startsWith('tutti ')) return 'all';
      const found = findAddressable(m);
      if (found) return found.id;
    }
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role === 'assistant' && msg.fromBot) {
        if (msg.fromBot === 'Thalia') return 'thalia';
        return findAddressable(msg.fromBot)?.id ?? null;
      }
    }
    return null;
  }, [input, messages, bots]);

  const applyInserted = (r: { value: string; cursorPos: number }) => {
    setInput(r.value);
    setMention(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(r.cursorPos, r.cursorPos);
    });
  };

  /** Conferma un bot dal menu @: inserisce "@Nome " al posto di "@query". */
  const confirmBot = (bot: BotCard) => {
    if (!mention) return;
    applyInserted(insertMention(input, mention, bot.name));
  };

  /** Conferma la voce "Tutti i bot": inserisce "@tutti " (broadcast). */
  const confirmAll = () => {
    if (!mention) return;
    applyInserted(insertMention(input, mention, 'tutti'));
  };

  /** Conferma la riga evidenziata del menu (indice globale, 0 = Tutti se presente). */
  const selectMentionRow = (index: number) => {
    if (!mention) return;
    if (matchesAllRow(mention.query) && index === 0) {
      confirmAll();
      return;
    }
    const filtered = filterMentionBots(bots, mention.query);
    const bot = filtered[index - allRowOffset(mention.query)];
    if (bot) confirmBot(bot);
  };

  /** Tap sulla barra dei bot: inserisce "@Nome " alla posizione del cursore. */
  const insertAddressing = (name: string) => {
    const ta = textareaRef.current;
    const cursor = ta?.selectionStart ?? input.length;
    const before = input.slice(0, cursor);
    const after = input.slice(cursor);
    const sep = before && !before.endsWith(' ') ? ' ' : '';
    const inserted = `${sep}@${name} `;
    const next = before + inserted + after;
    const nextCursor = cursor + inserted.length;
    setInput(next);
    setMention(null);
    requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setInput(next);
    const cursor = e.target.selectionStart ?? next.length;
    const m = findActiveMention(next, cursor);
    setMention(m);
    if (m) setHighlighted(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention) {
      const handled = handleMentionKeyDown({
        key: e.key,
        highlightedIndex: highlighted,
        itemCount: mentionMenuRowCount(bots, mention.query),
        onMove: setHighlighted,
        onConfirm: selectMentionRow,
        onClose: () => setMention(null),
      });
      if (handled) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setInput('');
    setMention(null);
  };

  const isActive = voiceState === 'listening' || voiceState === 'processing';

  // Safari iOS non ha SpeechRecognition: il microfono in-app non può
  // funzionare (prima mostrava solo un toast d'errore al tap). Su iPhone il
  // pulsante è disabilitato e sotto l'input compare il suggerimento di
  // dettare con il microfono della tastiera, che funziona: la dettatura
  // nativa inserisce testo via onChange come una digitazione.
  const iosNoVoice = useMemo(() => isCurrentDeviceIOSWithoutSpeechRecognition(), []);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 pt-3 pb-2 shrink-0">
        <span className="chip-hud">CHAT · LIVE</span>
        <span className="font-syne text-[0.55rem] tracking-[0.22em] uppercase text-muted-foreground">{messages.length} MSG</span>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 pt-2 flex flex-col gap-3.5 scrollbar-thin">
        {messages.map(msg => (
          <div key={msg.id} className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`} style={{ animation: 'msg-in 0.3s ease' }}>
            <div className={`w-[32px] h-[32px] rounded-full flex items-center justify-center shrink-0 text-[0.75rem] ${
              msg.role === 'assistant'
                ? 'bg-gradient-to-br from-primary to-accent glow-primary'
                : 'bg-secondary border border-primary/25'
            }`}>
              {msg.role === 'assistant' ? '🤖' : '👤'}
            </div>
            <div className="max-w-[78%] min-w-0">
              <div className={`px-3.5 py-2.5 text-[0.8rem] leading-relaxed break-words backdrop-blur-md ${
                msg.role === 'assistant'
                  ? 'hud-card rounded-[4px_16px_16px_16px]'
                  : 'bg-gradient-to-br from-primary/25 to-accent/15 border border-primary/30 rounded-[16px_4px_16px_16px] text-right shadow-[0_0_18px_-6px_hsl(var(--primary)/0.6)]'
              }`}>
                {msg.role === 'assistant' ? (
                  <div className="prose prose-invert prose-sm max-w-none [&_p]:m-0 [&_ul]:m-0 [&_ol]:m-0 [&_pre]:overflow-x-auto [&_pre]:max-w-full [&_code]:break-words [&_a]:break-words [&_img]:max-w-full">
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                ) : msg.content}
              </div>
              <div className={`text-[0.55rem] text-muted-foreground mt-1 px-1 ${msg.role === 'user' ? 'text-right' : ''}`}>
                {msg.role === 'assistant' && msg.fromBot ? `${msg.fromBot} · ` : ''}{msg.timestamp}
              </div>
            </div>
          </div>
        ))}
        {isLoading && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="flex gap-2.5">
            <div className="w-[32px] h-[32px] rounded-full bg-gradient-to-br from-primary to-accent glow-primary flex items-center justify-center shrink-0 text-[0.75rem]">🤖</div>
            <div className="flex gap-[5px] px-3.5 py-3 hud-card rounded-[4px_16px_16px_16px] w-fit">
              {[0, 1, 2].map(i => (
                <span
                  key={i}
                  className="w-[7px] h-[7px] rounded-full bg-primary shadow-[0_0_8px_hsl(var(--primary))]"
                  style={{ animation: `typing 1.2s ease-in-out infinite ${i * 0.2}s` }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Barra dei bot: tap = indirizza (@Nome nell'input). */}
      <div className="shrink-0 bg-background/70 px-1 pt-1 backdrop-blur-[20px]">
        <BotBar
          bots={bots}
          activeBotId={activeBotId}
          onSelect={(bot) => insertAddressing(bot.name)}
          onSelectAll={() => insertAddressing('tutti')}
          onCreateBot={() => setShowCreateBot(true)}
          deletableBotIds={deletableBotIds}
          onDeleteBot={onDeleteBot}
        />
      </div>

      {showCreateBot && (
        <CreateBotModal
          orgChart={orgChart}
          onClose={() => setShowCreateBot(false)}
          onCreated={onBotCreated}
        />
      )}

      <div className="relative p-3 px-3 sm:px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-primary/20 bg-background/70 backdrop-blur-[20px] flex gap-2 sm:gap-2.5 items-end shrink-0">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 h-px w-2/3 bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
        {/* Mic button — disabilitato su iOS: Safari non ha SpeechRecognition */}
        <button
          onClick={isActive ? onVoiceStop : onVoiceStart}
          disabled={iosNoVoice}
          aria-label={iosNoVoice ? 'Voce non supportata su iPhone' : 'Parla con Nova'}
          title={iosNoVoice ? 'Su iPhone usa il microfono della tastiera per dettare' : undefined}
          className={`w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
            iosNoVoice
              ? 'hud-card text-muted-foreground/40 cursor-not-allowed'
              : isActive
                ? 'bg-destructive/20 border-2 border-destructive text-destructive animate-pulse'
                : 'hud-card text-muted-foreground hover:text-primary'
          }`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
          </svg>
        </button>

        <div ref={inputWrapRef} className="relative min-w-0 flex-1">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Scrivi a Thalia... (@Nome per un bot, @tutti per tutti)"
            rows={1}
            className="w-full min-w-0 hud-card rounded-[16px] px-3.5 py-2.5 text-foreground font-mono text-base sm:text-[0.78rem] resize-none max-h-[120px] leading-relaxed outline-none transition-all focus:shadow-[0_0_24px_-6px_hsl(var(--primary)/0.6)] placeholder:text-muted-foreground"
          />
          {mention && showMenu && (
            <MentionMenu
              bots={bots}
              query={mention.query}
              highlightedIndex={highlighted}
              onSelect={confirmBot}
              onSelectAll={confirmAll}
              onClose={() => setMention(null)}
              onHighlightChange={setHighlighted}
            />
          )}
        </div>
        <button
          onClick={handleSend}
          disabled={!input.trim() || isLoading}
          className="w-[44px] h-[44px] rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center shrink-0 glow-primary transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 disabled:saturate-50"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="white"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
      </div>

      {/* Suggerimento dettatura su iPhone: Safari non ha SpeechRecognition. */}
      {iosNoVoice && (
        <div className="shrink-0 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] -mt-1 text-[0.62rem] text-muted-foreground leading-snug">
          🎤 Su iPhone la voce in-app non è supportata da Safari: usa il microfono della tastiera per dettare.
        </div>
      )}
    </div>
  );
};

export default ChatPanel;
