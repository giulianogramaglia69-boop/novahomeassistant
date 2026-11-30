// Riepilogo mattutino puro in stile J.A.R.V.I.S. (formale, conciso,
// 2-3 frasi) per il messaggio in chat dopo lo sblocco. Nessun TTS qui:
// il testo viene solo aggiunto alla chat da Index.tsx.

export interface MorningSummaryWeather {
  description: string;
  temperature: number;
  city: string;
}

export interface MorningSummaryEvent {
  title: string;
  startTime: string;
}

export interface MorningSummaryInput {
  profileName: string;
  weather: MorningSummaryWeather | null;
  eventsToday: MorningSummaryEvent[];
  openReminders: string[];
  offlineDevices: string[];
  /** Ora locale (0-23), per il saluto corretto. */
  hour: number;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Buongiorno';
  if (hour < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

export function buildMorningSummary(input: MorningSummaryInput): string {
  const name = input.profileName?.trim() || 'Giuliano';
  const greeting = greetingForHour(input.hour);
  const w = input.weather;
  const weatherSentence = w
    ? `a ${w.city} il cielo è ${lowerFirst(w.description)} con ${w.temperature}°C.`
    : 'il meteo non è ancora disponibile.';

  const events = input.eventsToday ?? [];
  const reminders = input.openReminders ?? [];
  const agendaParts: string[] = [];
  if (events.length === 1) {
    agendaParts.push(`in agenda ha «${events[0].title}» alle ${events[0].startTime}`);
  } else if (events.length > 1) {
    agendaParts.push(
      `in agenda ha «${events[0].title}» alle ${events[0].startTime} e altri ${events.length - 1} impegni`,
    );
  }
  if (reminders.length === 1) {
    agendaParts.push('resta 1 promemoria aperto');
  } else if (reminders.length > 1) {
    agendaParts.push(`restano ${reminders.length} promemoria aperti`);
  }
  const agendaSentence =
    agendaParts.length > 0
      ? `Oggi ${agendaParts.join('; ')}.`
      : 'Oggi non ha impegni in agenda e non ci sono promemoria aperti.';

  const offline = input.offlineDevices ?? [];
  let offlineSentence = '';
  if (offline.length === 1) {
    offlineSentence = ` Segnalo che ${offline[0]} non risponde al momento.`;
  } else if (offline.length > 1) {
    const last = offline[offline.length - 1];
    const rest = offline.slice(0, -1).join(', ');
    offlineSentence = ` Segnalo che ${rest} e ${last} non rispondono al momento.`;
  }

  return `${greeting}, ${name}: ${weatherSentence} ${agendaSentence}${offlineSentence}`;
}
