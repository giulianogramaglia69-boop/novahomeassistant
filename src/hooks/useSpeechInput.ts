import { useState, useCallback, useRef, useEffect } from 'react';

export interface UseSpeechInputResult {
  supported: boolean;
  listening: boolean;
  error: string | null;
  start: (onResult: (text: string) => void) => void;
  stop: () => void;
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Permesso microfono negato.',
  'no-speech': 'Non ho sentito niente, riprova.',
  'audio-capture': 'Nessun microfono trovato.',
};

// ─── Voce su iOS (funzioni pure, testabili) ─────────────────────────────────
// Safari iOS NON ha SpeechRecognition (né webkitSpeechRecognition): il
// microfono in-app non può funzionare lì, non è un bug da sistemare.
// VERIFICATO: prima di questo punto nel codice non esisteva alcun rilevamento
// iOS — il pulsante microfono in chat era attivo anche su iPhone e al tap
// mostrava solo il toast "Riconoscimento vocale non supportato." (via
// useVoiceWake). Ora il pulsante è disabilitato su iOS e la chat mostra il
// suggerimento di usare il microfono della tastiera per dettare.
// La dettatura nativa iOS inserisce testo con eventi di input normali:
// l'onChange della textarea la riceve come digitazione e Invio per inviare
// non scatta durante la dettatura (iOS non emette Enter dettando).

const IOS_RE = /\b(iPhone|iPad|iPod)\b/i;
const IPAD_OS13_RE = /\bMacintosh\b.*\bMobile\b/i; // iPadOS 13+ si finge Mac

export function isIOSDevice(userAgent: string): boolean {
  return IOS_RE.test(userAgent) || IPAD_OS13_RE.test(userAgent);
}

/** true = iPhone/iPad senza riconoscimento vocale web: va mostrato il
 *  suggerimento "usa il microfono della tastiera per dettare". */
export function isIOSWithoutSpeechRecognition(
  userAgent: string,
  speechRecognitionSupported: boolean,
): boolean {
  return isIOSDevice(userAgent) && !speechRecognitionSupported;
}

/** Rilevamento nel browser corrente (userAgent + presenza di SpeechRecognition). */
export function isCurrentDeviceIOSWithoutSpeechRecognition(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const sr = (window as unknown as Record<string, unknown>).SpeechRecognition
    ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  return isIOSWithoutSpeechRecognition(navigator.userAgent, Boolean(sr));
}

/**
 * Dettatura one-shot per i pulsanti microfono nei form (post-it, dispensa, spesa).
 * Un solo risultato finale, poi si ferma da sola. Non salva nulla: il testo
 * va solo nell'input e l'utente conferma con + / Invio.
 * Stesso pattern SpeechRecognition di useVoiceWake (lang it-IT).
 */
export function useSpeechInput(): UseSpeechInputResult {
  const [supported] = useState(
    () =>
      typeof window !== 'undefined' &&
      !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition),
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const onResultRef = useRef<(text: string) => void>(() => {});

  const stop = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        /* già fermo */
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }, []);

  const start = useCallback((onResult: (text: string) => void) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError('Riconoscimento vocale non supportato da questo browser.');
      return;
    }
    if (recognitionRef.current) return; // già in ascolto
    onResultRef.current = onResult;
    setError(null);

    const rec = new SR();
    rec.lang = 'it-IT';
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;

    rec.onresult = (event: any) => {
      const transcript: string = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) onResultRef.current(transcript);
    };
    rec.onerror = (event: any) => {
      setError(ERROR_MESSAGES[event.error] ?? `Errore: ${event.error}`);
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    try {
      rec.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => () => stop(), [stop]);

  return { supported, listening, error, start, stop };
}
