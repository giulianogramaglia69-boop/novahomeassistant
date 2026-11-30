// Router di Nova Home Hub.
//
// Smista un messaggio al bot giusto: menzione esplicita (@Nome), altrimenti
// classificazione per keyword/can-do, altrimenti fallback al chief.
// Thalia è il chief of staff in persona: le trace di fallback la nominano
// come soggetto ("Thalia ha preso in carico la richiesta").

import {
  findBot,
  findDivision,
  type BotCard,
  type OrgChart,
} from './orgChart';

// Stopword italiane e inglesi: escluse dal punteggio can-do.
const STOPWORDS = new Set([
  'il', 'lo', 'la', 'i', 'gli', 'le', 'di', 'a', 'da', 'in', 'con', 'su',
  'per', 'tra', 'fra', 'che', 'non', 'mai', 'sempre', 'anche', 'come',
  'piu', 'meno', 'ogni', 'tutti', 'tutte', 'tutto', 'questo', 'questa',
  'questi', 'queste', 'quello', 'quella', 'quelli', 'quelle', 'essere',
  'fare', 'puo', 'posso', 'puoi', 'potere', 'della', 'dello', 'delle',
  'degli', 'dei', 'del', 'al', 'alla', 'ai', 'agli', 'alle', 'nel',
  'nella', 'nei', 'negli', 'nelle', 'dal', 'dalla', 'dai', 'dagli',
  'dalle', 'sul', 'sulla', 'sui', 'sugli', 'sulle', 'col', 'coi',
  'mio', 'mia', 'miei', 'mie', 'tuo', 'tua', 'tuoi', 'tue', 'suo',
  'sua', 'suoi', 'sue', 'nostro', 'nostra', 'vostro', 'vostra',
  'sono', 'sei', 'sia', 'ho', 'hai', 'ha', 'noi', 'voi', 'loro',
  'the', 'a', 'an', 'to', 'of', 'and', 'or', 'can', 'cannot', 'cant',
  'never', 'always', 'you', 'your', 'my', 'i', 'it', 'is', 'are', 'be',
  'do', 'does', 'with', 'for', 'on', 'at', 'from', 'by', 'not',
  'this', 'that', 'these', 'those', 'what', 'when', 'where', 'how',
]);

/** Normalizza: minuscole, senza accenti, solo lettere/numeri/spazi. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Parole significative di una frase: normalizzate, senza stopword, lunghe >= 4. */
function significantWords(phrase: string): string[] {
  return normalizeText(phrase)
    .split(' ')
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

/**
 * Trova `@Nome` nel testo (all'inizio o in mezzo). Accetta nomi multi-parola
 * fino a 2 parole — tutti i nomi dei bot dell'organizzazione sono di 1-2
 * parole ("Flight Agent", "Thalia", "Chief Viaggi"). Ritorna il nome senza
 * '@', normalizzato (trim, spazi singoli); null se assente.
 */
export function parseMention(text: string): string | null {
  const match =
    /@([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*(?:[ \t]+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*)?)/.exec(text);
  if (!match) return null;
  let words = match[1].replace(/\s+/g, ' ').trim().split(' ');
  // Se il nome inizia maiuscolo e la seconda parola è minuscola, la seconda
  // parola è testo del messaggio, non parte del nome ("@Thalia ciao" -> "Thalia";
  // "@Flight Agent cerca" -> "Flight Agent"; "@hotel agent" resta intero).
  if (
    words.length === 2 &&
    /^[A-ZÀ-Þ]/.test(words[0]) &&
    /^[a-zà-ÿ]/.test(words[1])
  ) {
    words = [words[0]];
  }
  const name = words.join(' ').trim();
  return name || null;
}

/**
 * Punteggio per bot: +2 per ogni keyword del bot presente come parola intera
 * (o come frase, per keyword multi-parola come "crea bot") nel testo
 * normalizzato; +1 per ogni parola significativa di canDo presente.
 * Ritorna il bot col punteggio più alto, o null se il punteggio massimo è 0.
 *
 * Pareggio: le keyword dei chief di divisione si sovrappongono di proposito
 * a quelle dei loro bot (il chief è un coordinatore), quindi un pareggio
 * secco renderebbe ambigui anche i casi chiari ("cercami un volo": chief 2,
 * flight 2). Per questo, a parità di punteggio vince il bot con ruolo 'bot'
 * se è l'unico tra i pari merito; in ogni altro pareggio (due o più bot,
 * due o più chief) ritorna null = ambiguo.
 * Tutti i bot del chart partecipano, Einstein incluso; il chief of staff
 * (Thalia) non è una card e non partecipa.
 *
 * I nomi dei bot (e "Thalia") NON contano nel punteggio canDo: sono
 * indirizzi, non argomenti. Senza questa esclusione un saluto a Thalia
 * ("Ciao Thalia, sei online?") darebbe +1 a ogni bot che la cita nella
 * scheda ("passa da Thalia") e finirebbe al bot sbagliato (bug live del
 * 30 nov 2026: risposta firmata Flight Agent).
 */
export function classify(text: string, chart: OrgChart): BotCard | null {
  const normalized = normalizeText(text);
  if (!normalized) return null;
  const tokens = new Set(normalized.split(' '));

  const nameTokens = new Set<string>();
  for (const bot of chart.bots) {
    for (const t of normalizeText(bot.name).split(' ')) nameTokens.add(t);
  }
  nameTokens.add('thalia');

  let bestScore = 0;
  let best: BotCard[] = [];
  for (const bot of chart.bots) {
    let score = 0;
    for (const keyword of bot.keywords) {
      const kw = normalizeText(keyword);
      if (!kw) continue;
      if (kw.includes(' ')) {
        // Frase multi-parola: match se TUTTI i token sono presenti, anche
        // non adiacenti ("crea un nuovo bot" matcha "crea bot"). A
        // sottostringa, "crea un nuovo bot per la musica" non matchava
        // "crea bot" e finiva a Musica Agent invece che a Einstein.
        const kwTokens = kw.split(' ');
        if (kwTokens.every((t) => tokens.has(t))) score += 2;
      } else if (tokens.has(kw)) {
        score += 2;
      }
    }
    const canDoWords = new Set<string>();
    for (const entry of bot.canDo) {
      for (const w of significantWords(entry)) canDoWords.add(w);
    }
    for (const w of canDoWords) {
      if (nameTokens.has(w)) continue;
      if (tokens.has(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = [bot];
    } else if (score === bestScore && score > 0) {
      best.push(bot);
    }
  }

  if (bestScore === 0 || best.length === 0) return null;
  if (best.length === 1) return best[0];
  const bots = best.filter((b) => b.role === 'bot');
  if (bots.length === 1) return bots[0];
  return null;
}

export interface RouteResult {
  botId: string;
  via: 'mention' | 'keyword' | 'chief';
  forwardedFrom?: string;
  trace: string[];
}

/** Risolve una menzione: nome intero, poi solo la prima parola. */
function resolveMention(chart: OrgChart, mention: string): BotCard | null {
  return (
    findBot(chart, mention) ??
    findBot(chart, mention.split(' ')[0]) ??
    null
  );
}

/**
 * Smista un messaggio.
 * (a) Menzione @Nome esistente -> quel bot (via 'mention'). Menzione a bot
 *     inesistente -> Thalia, con trace che lo dice.
 * (b) fromBotId settato (il messaggio è arrivato a un bot specifico):
 *     classifica; vincitore = fromBot -> resta lì; vincitore diverso ->
 *     inoltro a lui (forwardedFrom + trace "X ha inoltrato a Y"); ambiguo
 *     -> chief della divisione di fromBot se esiste, altrimenti Thalia.
 * (c) fromBotId null (ingresso libero): vincitore o Thalia.
 * Il fallback al chief of staff è rappresentato con botId 'thalia' (speciale,
 * non una card) e la trace nomina Thalia come soggetto.
 */
export function route(
  text: string,
  fromBotId: string | null,
  chart: OrgChart,
): RouteResult {
  const mention = parseMention(text);
  if (mention) {
    // Thalia non è una card dell'org chart: la menzione diretta va a lei.
    if (normalizeText(mention) === 'thalia') {
      return { botId: 'thalia', via: 'mention', trace: ['Indirizzato a Thalia'] };
    }
    const target = resolveMention(chart, mention);
    if (target) {
      return {
        botId: target.id,
        via: 'mention',
        trace: [`Indirizzato a ${target.name}`],
      };
    }
    return {
      botId: 'thalia',
      via: 'chief',
      trace: [
        `Thalia ha preso in carico la richiesta (menzione @${mention} non riconosciuta)`,
      ],
    };
  }

  const winner = classify(text, chart);

  if (fromBotId) {
    const from = findBot(chart, fromBotId);
    if (winner) {
      if (winner.id === fromBotId) {
        return { botId: fromBotId, via: 'keyword', trace: [] };
      }
      return {
        botId: winner.id,
        via: 'keyword',
        forwardedFrom: fromBotId,
        trace: [`${from?.name ?? fromBotId} ha inoltrato a ${winner.name}`],
      };
    }
    // Ambiguo: chief della divisione di fromBot, se esiste.
    if (from) {
      const division = findDivision(chart, from.divisionId);
      const chief = division ? findBot(chart, division.chiefId) : null;
      if (chief && chief.id !== fromBotId) {
        return {
          botId: chief.id,
          via: 'chief',
          forwardedFrom: fromBotId,
          trace: [`${from.name} ha inoltrato a ${chief.name}`],
        };
      }
      if (chief && chief.id === fromBotId) {
        // fromBot è già il chief di divisione: la richiesta resta a lui.
        return { botId: fromBotId, via: 'chief', trace: [] };
      }
    }
    return {
      botId: 'thalia',
      via: 'chief',
      forwardedFrom: fromBotId,
      trace: ['Thalia ha preso in carico la richiesta'],
    };
  }

  if (winner) {
    return { botId: winner.id, via: 'keyword', trace: [] };
  }
  return {
    botId: 'thalia',
    via: 'chief',
    trace: ['Thalia ha preso in carico la richiesta'],
  };
}

/** Tutti i bot del chart (inclusi chief di divisione ed Einstein). */
export function broadcastTargets(chart: OrgChart): BotCard[] {
  return [...chart.bots];
}
