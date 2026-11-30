// Diario giornaliero puro in stile Thalia (italiano, conciso, 2-4 frasi
// + elenco puntato se serve) per il messaggio in chat delle 21:00 e per
// il comando "com'è andata oggi?" / "diario".
//
// Solo dati reali passati in input: se una sezione è vuota viene saltata
// o detta esplicitamente ("nessun promemoria completato oggi"); MAI
// attività inventate, MAI numeri a caso. Se tutto è vuoto, il testo lo
// dice ("Oggi non c'è niente da segnalare").
// Il diario NON scrive su Supabase: è solo testo in chat, come il
// riepilogo mattutino (src/lib/morningSummary.ts).

export interface DailyDiaryEvent {
  title: string;
  startTime: string;
}

export interface DailyDiaryCompletedPlan {
  botName: string;
  title: string;
}

export interface DailyDiaryInput {
  profileName: string;
  /** Ora locale (0-23), per il saluto serale. */
  hour: number;
  /** Testi dei promemoria completati oggi. */
  completedReminders: string[];
  /** Piani completati oggi (dalle note di handoff). */
  completedPlans: DailyDiaryCompletedPlan[];
  /** Testi dei promemoria aperti che scadono domani. */
  openRemindersDueTomorrow: string[];
  /** Eventi di domani. */
  eventsTomorrow: DailyDiaryEvent[];
  /** Nomi dei dispositivi offline al momento. */
  offlineDevices: string[];
  /** Viaggi in watchlist da riverificare o in alert (stringhe già
   *  pronte, es. "Palermo→Roma 11–12 dic — prezzo da riverificare"):
   *  MAI prezzi inventati, solo ciò che passa il chiamante. */
  watchedTripsDue: string[];
  /** Se domani è venerdì: ricorda la lezione Cambridge One del venerdì. */
  isFridayTomorrow: boolean;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Buongiorno';
  if (hour < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

/** "A, B e C" con la congiunzione solo tra gli ultimi due. */
function joinItalian(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  const last = items[items.length - 1];
  return `${items.slice(0, -1).join(', ')} e ${last}`;
}

export function buildDailyDiary(input: DailyDiaryInput): string {
  const name = input.profileName?.trim() || 'Giuliano';
  const greeting = greetingForHour(input.hour);
  const completedReminders = input.completedReminders ?? [];
  const completedPlans = input.completedPlans ?? [];
  const dueTomorrow = input.openRemindersDueTomorrow ?? [];
  const eventsTomorrow = input.eventsTomorrow ?? [];
  const offline = input.offlineDevices ?? [];
  const tripsDue = input.watchedTripsDue ?? [];

  const hasToday =
    completedReminders.length > 0 || completedPlans.length > 0;
  const hasTomorrow =
    dueTomorrow.length > 0 ||
    eventsTomorrow.length > 0 ||
    input.isFridayTomorrow;
  const hasAlerts = offline.length > 0 || tripsDue.length > 0;

  // ── Giorno completamente vuoto: testo onesto, niente sezioni. ──
  if (!hasToday && !hasTomorrow && !hasAlerts) {
    return `${greeting}, ${name}: oggi non c'è niente da segnalare.`;
  }

  const sentences: string[] = [];
  const bullets: string[] = [];

  // ── Oggi ──
  if (hasToday) {
    const todayParts: string[] = [];
    if (completedReminders.length === 1) {
      todayParts.push('hai completato 1 promemoria');
    } else if (completedReminders.length > 1) {
      todayParts.push(`hai completato ${completedReminders.length} promemoria`);
    }
    if (completedPlans.length === 1) {
      todayParts.push(
        `${completedPlans[0].botName} ha completato «${completedPlans[0].title}»`,
      );
    } else if (completedPlans.length > 1) {
      todayParts.push(
        `i bot hanno completato ${completedPlans.length} piani`,
      );
    }
    sentences.push(`Oggi ${todayParts.join(' e ')}.`);
    for (const text of completedReminders) bullets.push(`✓ ${text}`);
    for (const plan of completedPlans) {
      bullets.push(`✓ ${plan.botName}: «${plan.title}»`);
    }
  } else {
    sentences.push('Oggi nessun promemoria completato e nessun piano portato a termine.');
  }

  // ── Domani ──
  if (hasTomorrow) {
    const tomorrowParts: string[] = [];
    if (eventsTomorrow.length === 1) {
      tomorrowParts.push(
        `hai «${eventsTomorrow[0].title}» alle ${eventsTomorrow[0].startTime}`,
      );
    } else if (eventsTomorrow.length > 1) {
      tomorrowParts.push(
        `hai «${eventsTomorrow[0].title}» alle ${eventsTomorrow[0].startTime} e altri ${eventsTomorrow.length - 1} impegni`,
      );
    }
    if (dueTomorrow.length === 1) {
      tomorrowParts.push('scade 1 promemoria');
    } else if (dueTomorrow.length > 1) {
      tomorrowParts.push(`scadono ${dueTomorrow.length} promemoria`);
    }
    if (tomorrowParts.length > 0) {
      sentences.push(`Domani ${tomorrowParts.join(' e ')}.`);
    }
    for (const text of dueTomorrow) bullets.push(`→ Domani: ${text}`);
    if (input.isFridayTomorrow) {
      sentences.push('Domani è venerdì: ricorda la lezione Cambridge One.');
    }
  }

  // ── Avvisi: dispositivi offline e watchlist ──
  if (offline.length === 1) {
    sentences.push(`Segnalo che ${offline[0]} non risponde al momento.`);
  } else if (offline.length > 1) {
    sentences.push(
      `Segnalo che ${joinItalian(offline)} non rispondono al momento.`,
    );
  }
  if (tripsDue.length > 0) {
    sentences.push(
      tripsDue.length === 1
        ? 'C’è 1 viaggio in watchlist da riverificare.'
        : `Ci sono ${tripsDue.length} viaggi in watchlist da riverificare.`,
    );
    for (const trip of tripsDue) bullets.push(`✈ ${trip}`);
  }

  const intro = `${greeting}, ${name}: ecco com'è andata oggi.`;
  const body = sentences.join(' ');
  return bullets.length > 0
    ? `${intro} ${body}\n${bullets.join('\n')}`
    : `${intro} ${body}`;
}
