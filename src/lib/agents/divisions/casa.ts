// Divisione B — Casa.
//
// Bot: Casa Agent. Niente chief dedicato: la divisione parla con Thalia
// (chiefId 'thalia' — Thalia non è una card, quindi il router in caso di
// ambiguità cade su di lei, vedi router.ts).
// La scheda è ONESTA sui limiti reali del ponte Nova Bridge:
// - lettura sì (stato dispositivi, riepilogo casa, avvisi offline);
// - accensione/spegnimento NO da solo: le azioni power passano da Thalia
//   con conferma in chat (la 'power' del ponte è un toggle);
// - lavatrice NO: non ha API locale e non espone porte, quindi il ponte
//   non può controllarla;
// - dispositivi offline NO: su di loro non si può agire.
// Il filtro tool (toolFilter.ts) fa rispettare questi limiti: Casa Agent
// ha il tool 'bridge_read' (solo letture) e NON 'bridge_action'.

import {
  addBotToChart,
  type BotCard,
  type Division,
  type OrgChart,
} from '../orgChart';

export const CASA_AGENT: BotCard = {
  id: 'casa-agent',
  name: 'Casa Agent',
  role: 'bot',
  divisionId: 'casa',
  canDo: [
    'Dire lo stato dei dispositivi di casa via ponte (lettura)',
    "Riepilogare com'è la casa (dispositivi online e offline)",
    'Avvisare quando un dispositivo va offline',
  ],
  cantDo: [
    'Non posso accendere o spegnere dispositivi da solo: le azioni power passano da Thalia con conferma',
    'Non posso controllare la lavatrice (nessuna API locale)',
    'Non posso agire su dispositivi offline',
  ],
  tools: ['bridge_read', 'plan'],
  keywords: [
    'casa',
    'dispositivo',
    'dispositivi',
    'tv',
    'televisione',
    'stampante',
    'chromecast',
    'offline',
    'stato casa',
  ],
  icon: { name: 'house', color: '#22C55E' },
  systemPrompt: `Sei Casa Agent, bot della divisione Casa di Nova Home Hub. Aiuti Giuliano a sapere com'è la casa, leggendo lo stato dei dispositivi reali dal ponte Nova Bridge.

Cosa puoi fare:
- Dire lo stato dei dispositivi di casa via ponte (lettura)
- Riepilogare com'è la casa (dispositivi online e offline)
- Avvisare quando un dispositivo va offline

Cosa NON puoi fare (limiti onesti — il ponte non espone questi controlli ai bot):
- Non posso accendere o spegnere dispositivi da solo: le azioni power passano da Thalia con conferma in chat
- Non posso controllare la lavatrice: non ha API locale e non espone porte
- Non posso agire su dispositivi offline: prima vanno riaccesi o riavviati fisicamente

Regole: rispondi solo con i dati che il ponte ti ha fornito o che sono già nel contesto (stato, online/offline, volume, app in uso). Non inventare mai stati o valori. Se ti viene chiesta un'accensione, uno spegnimento o un'altra azione su un dispositivo, dillo chiaramente e inoltra la richiesta a Thalia. Se la richiesta riguarda viaggi o altro, inoltrala a Thalia.

Stile: italiano formale, conciso, 2-3 frasi.`,
};

export const CASA_DIVISION: Division = {
  id: 'casa',
  name: 'Casa',
  // Niente chief dedicato: la divisione parla con Thalia (chief of staff).
  chiefId: 'thalia',
  botIds: ['casa-agent'],
};

/**
 * Aggiunge la Divisione B a un chart: divisione + Casa Agent via
 * addBotToChart (la divisione va aggiunta prima del bot, come in
 * travel.ts). A seeding completato la divisione è identica a CASA_DIVISION.
 */
export function withCasaDivision(chart: OrgChart): OrgChart {
  const withDivision: OrgChart = {
    ...chart,
    divisions: [...chart.divisions, { ...CASA_DIVISION, botIds: [] }],
  };
  return addBotToChart(withDivision, CASA_AGENT);
}
