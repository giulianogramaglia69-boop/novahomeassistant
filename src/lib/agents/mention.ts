// Funzioni PURE per l'autocomplete live delle menzioni @ in chat.
//
// Diverse da parseMention() del router (router.ts): quella serve al ROUTING
// di un messaggio già inviato (trova la prima @Nome nel testo intero),
// queste servono all'EDITING col cursore (trovano la @ attiva sotto il
// cursore mentre l'utente sta scrivendo, filtrano i bot, inseriscono la
// menzione scelta). Nessuna di queste funzioni tocca stato o DOM.

import { normalizeText } from './router';
import type { BotCard } from './orgChart';

/** Una @ attiva sotto il cursore: query digitata e span da sostituire. */
export interface ActiveMention {
  /** Testo dopo la @ fino al cursore, spazi normalizzati (può essere ''). */
  query: string;
  /** Indice della '@' nel testo. */
  start: number;
  /** Posizione del cursore (= fine della query). */
  end: number;
}

/** Lettere (incluse accentate) e spazi: tutto ciò che può stare in una query. */
const QUERY_RE = /^[A-Za-zÀ-ÿ ]*$/;

/**
 * Trova la @ attiva alla posizione del cursore.
 *
 * Regole:
 * - la @ deve essere a inizio stringa o preceduta da spazio (così "a@b"
 *   o un'email non aprono il menu);
 * - la query è il testo dopo la @ fino al cursore: solo lettere/spazi,
 *   max 2 parole (come i nomi dei bot: "Flight Agent", "Chief Viaggi");
 * - se c'è più di una menzione conta solo quella sotto il cursore (l'ultima
 *   @ prima del cursore);
 * - "@" senza testo dopo è attiva con query '' (menu con tutti i bot);
 * - "@ " (solo spazi dopo la @) o "@Fl!" (punteggiatura) NON sono attive.
 *
 * Ritorna null se il cursore non è subito dopo una @/query valida.
 * Nota: una query di 2 parole con la seconda minuscola ("@Thalia ciao"
 * col cursore alla fine) resta attiva per questa funzione — è il padre
 * a decidere se chiudere il menu quando il filtro non trova nulla.
 */
export function findActiveMention(
  value: string,
  cursorPos: number,
): ActiveMention | null {
  const cursor = Math.max(0, Math.min(cursorPos, value.length));
  const before = value.slice(0, cursor);
  const atIndex = before.lastIndexOf('@');
  if (atIndex === -1) return null;
  // La @ deve aprire il testo o seguire uno spazio (o a capo/tab).
  if (atIndex > 0 && !/\s/.test(before[atIndex - 1])) return null;

  const rawQuery = before.slice(atIndex + 1);
  if (rawQuery === '') return { query: '', start: atIndex, end: cursor };
  if (!QUERY_RE.test(rawQuery)) return null;
  // Solo spazi dopo la @: non è una menzione in corso di digitazione.
  if (!/[A-Za-zÀ-ÿ]/.test(rawQuery)) return null;
  const query = rawQuery.replace(/\s+/g, ' ').trim();
  // Spazio finale in corso di digitazione ("@Flight "): la query resta la
  // parola già scritta, il menu resta aperto per la seconda parola.
  if (query.split(' ').length > 2) return null;
  return { query, start: atIndex, end: cursor };
}

/**
 * Filtra i bot per nome, id o etichetta di ruolo, case-insensitive e senza
 * accenti (via normalizeText del router). Query vuota = tutti i bot, nello
 * stesso ordine. 'tutti' NON è un filtro speciale qui: nessun bot si chiama
 * così, quindi una query "tutti" ritorna [] — la voce "Tutti i bot"
 * (broadcast @tutti) è separata e la mostra il componente MentionMenu
 * quando la query è vuota o matcha 'tutti' (vedi matchesAllRow).
 * L'etichetta di ruolo serve perché "chief" trovi anche Thalia (Chief of
 * Staff), non solo Chief Viaggi.
 */
export function filterMentionBots(bots: BotCard[], query: string): BotCard[] {
  const q = normalizeText(query);
  if (!q) return [...bots];
  return bots.filter(
    (bot) =>
      normalizeText(bot.name).includes(q) ||
      normalizeText(bot.id).includes(q) ||
      normalizeText(botRoleSearchText(bot)).includes(q),
  );
}

/** Testo di ruolo cercabile: Thalia è "chief of staff", i chief "chief", i bot "bot". */
function botRoleSearchText(bot: BotCard): string {
  if (bot.id === 'thalia') return 'chief of staff';
  return bot.role === 'chief' ? 'chief' : 'bot';
}

/** La voce speciale "Tutti i bot" va mostrata con questa query? */
export function matchesAllRow(query: string): boolean {
  const q = normalizeText(query);
  return q === '' || 'tutti'.includes(q);
}

/**
 * Sostituisce '@query' (span start..end) con '@Nome ' e mette il cursore
 * subito dopo lo spazio finale, così l'utente continua a scrivere.
 * Se subito dopo la menzione c'è già uno spazio ("@Fl cerca"), lo spazio
 * finale NON viene duplicato: il cursore si ferma prima di quello esistente.
 */
export function insertMention(
  value: string,
  mention: { start: number; end: number },
  name: string,
): { value: string; cursorPos: number } {
  const hasSpaceAfter = value[mention.end] === ' ';
  const inserted = `@${name}${hasSpaceAfter ? '' : ' '}`;
  const nextValue =
    value.slice(0, mention.start) + inserted + value.slice(mention.end);
  return { value: nextValue, cursorPos: mention.start + inserted.length };
}

/**
 * Sposta l'evidenziatura nel menu con wrap-around: da 0 con dir -1 si va
 * all'ultima riga, dall'ultima con dir +1 si torna a 0. count <= 0 -> 0.
 * current = -1 (nessuna riga evidenziata): +1 -> 0, -1 -> ultima riga.
 */
export function moveHighlight(
  current: number,
  dir: 1 | -1,
  count: number,
): number {
  if (count <= 0) return 0;
  if (current < 0) return dir === 1 ? 0 : count - 1;
  return (((current + dir) % count) + count) % count;
}

/** Riga del menu: indice 0 = voce "Tutti i bot" (se mostrata), poi i bot. */
export function allRowOffset(query: string): 0 | 1 {
  return matchesAllRow(query) ? 1 : 0;
}

/** Numero totale di righe selezionabili del menu per questa query. */
export function mentionMenuRowCount(bots: BotCard[], query: string): number {
  return filterMentionBots(bots, query).length + allRowOffset(query);
}

export interface MentionKeyDownArgs {
  /** e.key della tastiera. */
  key: string;
  /** Riga attualmente evidenziata (0-based, include la voce Tutti se c'è). */
  highlightedIndex: number;
  /** Righe totali del menu (vedi mentionMenuRowCount). */
  itemCount: number;
  /** Chiamata con il nuovo indice dopo ArrowUp/ArrowDown. */
  onMove: (next: number) => void;
  /** Chiamata con l'indice evidenziato dopo Enter/Tab. */
  onConfirm: (index: number) => void;
  /** Chiamata dopo Esc. */
  onClose: () => void;
}

/**
 * Helper per il padre (ChatPanel): gestisce i tasti del menu @.
 * Ritorna true se il tasto è stato consumato (il padre deve fare
 * preventDefault e NON eseguire la sua azione di default, es. l'invio
 * con Enter); false altrimenti (il padre procede normalmente).
 *
 * - ArrowDown / ArrowUp: sposta l'evidenziatura (wrap-around).
 * - Enter / Tab: conferma la riga evidenziata (se itemCount > 0 e
 *   highlightedIndex >= 0); se nessuna riga è evidenziata ritorna false
 *   così Enter invia il messaggio come al solito.
 * - Escape: chiude il menu.
 * - Altri tasti: false.
 */
export function handleMentionKeyDown(args: MentionKeyDownArgs): boolean {
  const { key, highlightedIndex, itemCount, onMove, onConfirm, onClose } =
    args;
  if (key === 'ArrowDown') {
    if (itemCount <= 0) return false;
    onMove(moveHighlight(highlightedIndex, 1, itemCount));
    return true;
  }
  if (key === 'ArrowUp') {
    if (itemCount <= 0) return false;
    onMove(moveHighlight(highlightedIndex, -1, itemCount));
    return true;
  }
  if (key === 'Enter' || key === 'Tab') {
    if (itemCount <= 0 || highlightedIndex < 0) return false;
    onConfirm(highlightedIndex);
    return true;
  }
  if (key === 'Escape') {
    onClose();
    return true;
  }
  return false;
}
