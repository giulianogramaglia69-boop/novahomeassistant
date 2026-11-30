// Divisione D — Famiglia.
//
// Chief of Division: Chief Famiglia. Bot: Famiglia Agent.
// Il bot riassume SOLO i dati già in Supabase per il profilo famiglia:
// bacheca/annunci/spese/dispensa/pacchi (nova_items via useNovaItems),
// lista della spesa (nova_shopping via useShoppingList) e messaggi
// (nova_messages via useMessages). La composizione è la funzione pura
// buildFamilySummary qui sotto: non inventa mai dati — se una sezione è
// vuota, lo dice; se tutto è vuoto, risponde "Niente da segnalare".
// Limiti onesti: non può spendere o ordinare da solo, non può vedere dati
// fuori dal profilo famiglia.

import {
  addBotToChart,
  type BotCard,
  type Division,
  type OrgChart,
} from '../orgChart';
import type { NovaItem } from '../../../hooks/useNovaItems';
import type { ShoppingItem } from '../../../hooks/useShoppingList';
import type { NovaMessage } from '../../../hooks/useMessages';

export const CHIEF_FAMIGLIA: BotCard = {
  id: 'chief-famiglia',
  name: 'Chief Famiglia',
  role: 'chief',
  divisionId: 'famiglia',
  canDo: [
    'Coordinare Famiglia Agent',
    'Smistare richieste di famiglia',
    'Aggregare risposte per Thalia',
  ],
  cantDo: ['Spendere o ordinare da solo', 'Vedere dati fuori dal profilo famiglia'],
  tools: ['plan', 'remember', 'add_note'],
  keywords: ['famiglia', 'bacheca', 'spesa'],
  icon: { name: 'users', color: '#BE185D' },
  systemPrompt: `Sei Chief Famiglia, chief della divisione Famiglia di Nova Home Hub.

Coordini Famiglia Agent: smisti ogni richiesta di famiglia al bot giusto, aggreghi le sue risposte e le riporti a Thalia.

Cosa puoi fare:
- Coordinare Famiglia Agent
- Smistare richieste di famiglia
- Aggregare risposte per Thalia

Cosa NON puoi fare:
- Spendere o ordinare da solo
- Vedere dati fuori dal profilo famiglia

Regole: rispondi in italiano formale, conciso, in 2-3 frasi. Se la richiesta è su bacheca, spesa, dispensa o pacchi, inoltrala a Famiglia Agent; se riguarda altro, inoltrala a Thalia. Non inventare mai dati: riassumi solo ciò che è già registrato.`,
};

export const FAMIGLIA_AGENT: BotCard = {
  id: 'famiglia-agent',
  name: 'Famiglia Agent',
  role: 'bot',
  divisionId: 'famiglia',
  canDo: [
    'Riassumere bacheca, annunci, spese, dispensa e pacchi dai dati in Supabase',
    'Dire cosa manca in dispensa e cosa comprare',
    'Riepilogare le spese recenti della famiglia',
    'Seguire lo stato dei pacchi registrati',
  ],
  cantDo: [
    'Non posso spendere o ordinare da solo',
    'Non posso vedere dati fuori dal profilo famiglia',
    'Non posso inventare dati: riassumo solo ciò che è già registrato',
  ],
  tools: ['remember', 'add_note', 'add_shopping', 'add_reminder', 'plan'],
  keywords: [
    'famiglia',
    'bacheca',
    'spesa',
    'dispensa',
    'pacchi',
    'pacco',
    'annunci',
  ],
  icon: { name: 'users', color: '#EC4899' },
  systemPrompt: `Sei Famiglia Agent, bot della divisione Famiglia di Nova Home Hub. Aiuti Giuliano a sapere com'è la famiglia: bacheca, spesa, dispensa, pacchi e messaggi.

Cosa puoi fare:
- Riassumere bacheca, annunci, spese, dispensa e pacchi dai dati già in Supabase (profilo famiglia)
- Dire cosa manca in dispensa e cosa comprare (lista della spesa)
- Riepilogare le spese recenti della famiglia
- Seguire lo stato dei pacchi registrati

Cosa NON puoi fare (limiti onesti):
- Non posso spendere o ordinare da solo
- Non posso vedere dati fuori dal profilo famiglia
- Non posso inventare dati: se una sezione è vuota, lo dico ("niente da segnalare")

Regole: rispondi solo con i dati già registrati (bacheca, spesa, dispensa, pacchi, messaggi). Se ti viene chiesto un acquisto, un ordine o un dato che non è registrato, dillo chiaramente e inoltra la richiesta a Thalia. Se la richiesta riguarda altro, inoltrala a Thalia.

Stile: italiano formale, conciso, 2-3 frasi.`,
};

export const FAMIGLIA_DIVISION: Division = {
  id: 'famiglia',
  name: 'Famiglia',
  chiefId: 'chief-famiglia',
  botIds: ['chief-famiglia', 'famiglia-agent'],
};

/**
 * Aggiunge la Divisione D a un chart: divisione + chief + Famiglia Agent via
 * addBotToChart (la divisione va aggiunta prima dei bot, come in
 * travel.ts). A seeding completato la divisione è identica a FAMIGLIA_DIVISION.
 */
export function withFamigliaDivision(chart: OrgChart): OrgChart {
  const withDivision: OrgChart = {
    ...chart,
    divisions: [...chart.divisions, { ...FAMIGLIA_DIVISION, botIds: [] }],
  };
  return [CHIEF_FAMIGLIA, FAMIGLIA_AGENT].reduce(
    (c, bot) => addBotToChart(c, bot),
    withDivision,
  );
}

// ─── Riepilogo famiglia (funzione pura, senza invenzioni) ───────────────────

/** Stati dei pacchi, stessi di FamilyPanel.tsx (STEPS). */
const PARCEL_STEPS = ['Ordinato', 'Spedito', 'In transito', 'In consegna', 'Consegnato'];

export interface FamilySummaryInput {
  items: NovaItem[];
  shopping: ShoppingItem[];
  messages: NovaMessage[];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numberOf(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function euro(amount: number): string {
  return `€${amount.toFixed(2)}`;
}

/**
 * Compone il riepilogo famiglia SOLO dai dati in input (nova_items,
 * nova_shopping, nova_messages). Ogni sezione vuota lo dichiara; se tutto
 * è vuoto ritorna "Niente da segnalare" e non inventa nulla.
 */
export function buildFamilySummary(input: FamilySummaryInput): string {
  const { items, shopping, messages } = input;
  const byKind = (kind: NovaItem['kind']) => items.filter((i) => i.kind === kind);

  const lines: string[] = [];

  // Bacheca: post-it + annunci (ultimi 3 ciascuno, i più recenti sono in fondo).
  const board = [...byKind('postit'), ...byKind('announce')].slice(-3);
  if (board.length > 0) {
    lines.push(
      `Bacheca: ${board
        .map((i) => textOf((i.data as Record<string, unknown>).text) || '(senza testo)')
        .join(' · ')}`,
    );
  } else {
    lines.push('Bacheca: niente da segnalare.');
  }

  // Dispensa: cosa manca (qty 0) e cosa c'è (qty > 0).
  const pantry = byKind('pantry');
  const missing = pantry.filter((i) => numberOf((i.data as Record<string, unknown>).qty) <= 0);
  const present = pantry.filter((i) => numberOf((i.data as Record<string, unknown>).qty) > 0);
  if (pantry.length === 0) {
    lines.push('Dispensa: niente registrato.');
  } else {
    if (missing.length > 0) {
      lines.push(
        `In dispensa manca: ${missing
          .map((i) => textOf((i.data as Record<string, unknown>).name) || '(senza nome)')
          .join(', ')}.`,
      );
    }
    if (present.length > 0) {
      lines.push(
        `In dispensa c'è: ${present
          .map(
            (i) =>
              `${textOf((i.data as Record<string, unknown>).name) || '(senza nome)'} (${numberOf((i.data as Record<string, unknown>).qty)})`,
          )
          .join(', ')}.`,
      );
    }
  }

  // Spesa: solo gli articoli non ancora comprati (done = false).
  const toBuy = shopping.filter((s) => !s.done);
  if (toBuy.length > 0) {
    lines.push(
      `Da comprare: ${toBuy
        .map((s) => (s.qty ? `${s.item} (${s.qty})` : s.item))
        .join(', ')}.`,
    );
  } else {
    lines.push('Lista della spesa: niente da comprare.');
  }

  // Spese recenti (prime 5, già in ordine dal più recente).
  const expenses = byKind('expense').slice(0, 5);
  if (expenses.length > 0) {
    const total = expenses.reduce(
      (sum, i) => sum + numberOf((i.data as Record<string, unknown>).amount),
      0,
    );
    lines.push(
      `Spese recenti: ${expenses
        .map(
          (i) =>
            `${textOf((i.data as Record<string, unknown>).title) || '(senza titolo)'} ${euro(numberOf((i.data as Record<string, unknown>).amount))}`,
        )
        .join(', ')} (totale ${euro(total)}).`,
    );
  } else {
    lines.push('Spese: niente registrato.');
  }

  // Pacchi: nome + stato (step), senza inventare tracking live.
  const parcels = byKind('parcel');
  if (parcels.length > 0) {
    lines.push(
      `Pacchi: ${parcels
        .map((i) => {
          const data = i.data as Record<string, unknown>;
          const step = Math.max(0, Math.min(PARCEL_STEPS.length - 1, Math.floor(numberOf(data.step))));
          return `${textOf(data.name) || '(senza nome)'} (${PARCEL_STEPS[step]}${data.carrier ? `, ${String(data.carrier)}` : ''})`;
        })
        .join(', ')}.`,
    );
  } else {
    lines.push('Pacchi: niente in attesa.');
  }

  // Messaggi: ultimi 3, solo testo già esistente.
  const recent = messages.slice(-3);
  if (recent.length > 0) {
    lines.push(
      `Ultimi messaggi: ${recent
        .map((m) => `da ${m.from_profile} a ${m.to_profile}: ${m.content}`)
        .join(' · ')}`,
    );
  } else {
    lines.push('Messaggi: niente da segnalare.');
  }

  const allEmpty =
    items.length === 0 && shopping.length === 0 && messages.length === 0;
  if (allEmpty) {
    return 'Niente da segnalare: bacheca, dispensa, spesa, spese e pacchi sono vuoti.';
  }
  return lines.join('\n');
}
