export interface Device {
  id: string;
  name: string;
  room: string;
  type: 'light' | 'ac' | 'plug' | 'fan';
  icon: string;
  on: boolean;
  value?: number; // brightness/intensity 0-100
  wattage: number;
}

export interface Reminder {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
  /** Scadenza ISO (timestamptz). null/assente = nessuna scadenza.
   *  Persiste su DB solo dopo la migration 20261130180000; prima vive in
   *  localStorage (fallback in src/lib/reminders.ts). */
  dueDate?: string | null;
  /** Quando il promemoria è stato completato (ISO). null/assente = mai
   *  completato (o completato prima di questa versione). Serve al diario
   *  giornaliero ("cosa hai completato oggi"). Persiste su DB solo dopo
   *  la migration 20261130180000; prima vive in localStorage (fallback
   *  in src/lib/reminders.ts). */
  completedAt?: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  /** Bot che ha risposto ('Thalia' per il chief of staff, 'Flight Agent', ...).
   *  Assente sui messaggi utente. */
  fromBot?: string;
}

export type TabId = 'dashboard' | 'chat' | 'home' | 'radio' | 'meteo' | 'reminders' | 'timer' | 'calendar' | 'ambiente' | 'news' | 'web' | 'spotify' | 'messages' | 'shopping' | 'traffic' | 'family' | 'settings';

export type ProfileName = 'Giuliano' | 'Simone' | 'Ilenia' | 'Admin';

export interface Profile {
  name: ProfileName;
  emoji: string;
}

export interface Note {
  id: string;
  text: string;
  timestamp: string;
}

export interface RadioStation {
  id: string;
  name: string;
  icon: string;
  streams: string[]; // fallback URLs
  color: string; // HSL accent
}

export interface WeatherData {
  temperature: number;
  description: string;
  icon: string;
  humidity: number;
  windSpeed: number;
  feelsLike: number;
  city: string;
  forecast: ForecastDay[];
}

export interface ForecastDay {
  day: string;
  icon: string;
  tempMax: number;
  tempMin: number;
}
