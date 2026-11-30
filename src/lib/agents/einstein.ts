// Einstein — creatore di bot.
//
// Prende una specifica fissa (Name; What you can do; What you can't do),
// la valida e crea la scheda del bot: ruolo/system prompt, tool consentiti,
// limiti espliciti, divisione e registrazione nell'org chart.

import {
  KNOWN_TOOLS,
  addBotToChart,
  findDivision,
  slugify,
  type BotCard,
  type OrgChart,
} from './orgChart';

export interface BotSpec {
  name: string;
  canDo: string[];
  cantDo: string[];
  divisionId: string;
  tools: string[];
  keywords: string[];
}

// Stopword italiane e inglesi comuni: rimosse prima di confrontare le voci
// can-do / can't-do, così restano solo le parole con significato.
const STOPWORDS = new Set([
  // italiano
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
  // inglese
  'the', 'a', 'an', 'to', 'of', 'and', 'or', 'can', 'cannot', 'cant',
  'never', 'always', 'you', 'your', 'my', 'i', 'it', 'is', 'are', 'be',
  'do', 'does', 'with', 'for', 'in', 'on', 'at', 'from', 'by', 'not',
  'this', 'that', 'these', 'those', 'what', 'when', 'where', 'how',
]);

/** Normalizza una frase: minuscole, senza accenti, solo lettere/numeri/spazi. */
export function normalizePhrase(phrase: string): string {
  return phrase
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Parole significative di una frase: normalizzate, senza stopword, lunghe >= 4. */
export function significantWords(phrase: string): string[] {
  return normalizePhrase(phrase)
    .split(' ')
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

/**
 * Due voci si contraddicono se:
 * - condividono >= 2 parole significative, oppure
 * - una voce (normalizzata) è contenuta nell'altra.
 */
function contradicts(canDoEntry: string, cantDoEntry: string): boolean {
  const a = normalizePhrase(canDoEntry);
  const b = normalizePhrase(cantDoEntry);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const wordsA = new Set(significantWords(canDoEntry));
  const wordsB = significantWords(cantDoEntry);
  let shared = 0;
  for (const w of wordsB) {
    if (wordsA.has(w)) shared++;
  }
  return shared >= 2;
}

/**
 * Valida una specifica di bot. Ritorna la lista degli errori (vuota = valida).
 *
 * Regole:
 * - name non vuoto e unico nel chart (case-insensitive su name e su slug);
 * - canDo non vuoto (almeno 1 voce non vuota);
 * - cantDo non vuoto (almeno 1 voce: ogni bot dichiara almeno un limite);
 * - ogni tool deve stare in KNOWN_TOOLS;
 * - divisionId deve esistere nel chart;
 * - nessun can't-do può contraddire un can-do.
 */
export function validateSpec(spec: BotSpec, chart: OrgChart): string[] {
  const errors: string[] = [];

  const name = spec.name?.trim() ?? '';
  if (!name) {
    errors.push('Il nome del bot non può essere vuoto.');
  } else if (slugify(name) === 'thalia') {
    // 'Thalia' non è una card ma il Chief of Staff in persona: il router
    // la tratta in modo speciale (menzione diretta, fallback), quindi
    // nessun bot può chiamarsi così.
    errors.push('Il nome "Thalia" è riservato al Chief of Staff.');
  } else {
    const slug = slugify(name);
    const duplicate = chart.bots.find(
      (b) =>
        b.name.toLowerCase() === name.toLowerCase() || b.id === slug,
    );
    if (duplicate) {
      errors.push(
        `Esiste già un bot con nome "${name}" (id "${duplicate.id}").`,
      );
    }
  }

  const canDo = (spec.canDo ?? []).filter((v) => v?.trim());
  if (canDo.length === 0) {
    errors.push('Il bot deve dichiarare almeno una cosa che può fare (can-do).');
  }

  const cantDo = (spec.cantDo ?? []).filter((v) => v?.trim());
  if (cantDo.length === 0) {
    errors.push('Il bot deve dichiarare almeno un limite (can\'t-do).');
  }

  for (const tool of spec.tools ?? []) {
    if (!KNOWN_TOOLS.includes(tool)) {
      errors.push(`Tool sconosciuto: "${tool}".`);
    }
  }

  if (!findDivision(chart, spec.divisionId)) {
    errors.push(`Divisione inesistente: "${spec.divisionId}".`);
  }

  for (const no of cantDo) {
    for (const yes of canDo) {
      if (contradicts(yes, no)) {
        errors.push(
          `Contraddizione: can't-do "${no}" contraddice can-do "${yes}".`,
        );
      }
    }
  }

  return errors;
}

/** Template fisso del system prompt, italiano, stile J.A.R.V.I.S. formale. */
export function buildSystemPrompt(spec: BotSpec, divisionName: string): string {
  const canDoList = spec.canDo
    .filter((v) => v?.trim())
    .map((v) => `- ${v.trim()}`)
    .join('\n');
  const cantDoList = spec.cantDo
    .filter((v) => v?.trim())
    .map((v) => `- Non posso ${v.trim().replace(/^[A-Z]/, (c) => c.toLowerCase())}`)
    .join('\n');

  return [
    `Sei ${spec.name}, bot della divisione ${divisionName} di Nova Home Hub.`,
    '',
    'Cosa puoi fare:',
    canDoList,
    '',
    'Cosa NON puoi fare:',
    cantDoList,
    '',
    'Regole: rispondi in modo preciso e conciso. Se ti viene chiesto qualcosa fuori dal tuo ambito, non improvvisare: inoltra la richiesta al bot giusto della tua divisione oppure al Chief of Staff (Thalia). Non eseguire mai azioni fuori dalle tue capacità dichiarate.',
  ].join('\n');
}

/**
 * Crea un bot dalla specifica: valida, costruisce la card (id = slug del nome,
 * role 'bot', system prompt dal template) e ritorna il nuovo chart.
 * Se la specifica non è valida, ritorna solo gli errori.
 */
export function createBot(
  spec: BotSpec,
  chart: OrgChart,
): { bot: BotCard; chart: OrgChart } | { errors: string[] } {
  const errors = validateSpec(spec, chart);
  if (errors.length > 0) return { errors };

  const division = findDivision(chart, spec.divisionId)!;
  const bot: BotCard = {
    id: slugify(spec.name.trim()),
    name: spec.name.trim(),
    role: 'bot',
    divisionId: spec.divisionId,
    canDo: spec.canDo.filter((v) => v?.trim()).map((v) => v.trim()),
    cantDo: spec.cantDo.filter((v) => v?.trim()).map((v) => v.trim()),
    tools: [...spec.tools],
    keywords: spec.keywords.map((k) => k.trim()).filter(Boolean),
    icon: { name: 'bot', color: '#64748B' },
    systemPrompt: buildSystemPrompt(spec, division.name),
  };

  return { bot, chart: addBotToChart(chart, bot) };
}
