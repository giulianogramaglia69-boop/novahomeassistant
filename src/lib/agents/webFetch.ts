// Browser gratis per i bot — logica PURA di validazione URL e pulizia testo.
//
// Queste funzioni sono pure e testabili con vitest. L'edge function
// Supabase (supabase/functions/nova-chat/index.ts, Deno) NON può
// importare da src/: implementa la STESSA validazione inline (copia
// coerente, con commento che rimanda a questo modulo) e fa il fetch
// reale. Se cambi una regola qui, aggiorna anche la copia nell'edge.

/** Timeout del fetch nell'edge (ms). */
export const FETCH_TIMEOUT_MS = 10_000;

/** Limite della risposta letta dall'edge (byte): oltre si tronca. */
export const MAX_FETCH_BYTES = 200_000;

/** Lunghezza massima del testo pulito restituito all'LLM (caratteri). */
export const MAX_TEXT_CHARS = 4_000;

/** Content-type accettati (senza parametri come charset). */
export const ALLOWED_CONTENT_TYPES = ['text/html', 'text/plain'] as const;

function isIPv4(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function ipv4Octets(host: string): number[] | null {
  if (!isIPv4(host)) return null;
  const parts = host.split('.').map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

/** true se l'host è un indirizzo IP privato, di loopback, link-local o
 *  riservato — mai fetchabile (SSRF fail closed). Copre IPv4 e IPv6. */
export function isPrivateOrReservedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');

  if (h === 'localhost' || h.endsWith('.local')) return true;

  const v4 = ipv4Octets(h);
  if (v4) {
    const [a, b] = v4;
    if (a === 10) return true; // 10/8 RFC1918
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168/16 RFC1918
    if (a === 127) return true; // 127/8 loopback
    if (a === 169 && b === 254) return true; // 169.254/16 link-local (metadata cloud)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
    if (a === 0) return true; // 0/8 "this network"
    return false;
  }

  // IPv6: loopback, unspecified, link-local, unique-local.
  if (h === '::1' || h === '::') return true;
  if (h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb')) return true; // fe80::/10
  if (h.startsWith('fc') || h.startsWith('fd')) return true; // fc00::/7
  return false;
}

/** Errore di validazione per un URL da fetchare (null = consentito).
 *  Messaggi in italiano, pronti da restituire all'LLM. */
export function validateFetchUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return 'URL vuoto: indica un indirizzo web pubblico.';
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return 'URL non valido.';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'Posso aprire solo pagine http:// o https://.';
  }
  if (url.username || url.password) {
    return 'URL con credenziali incorporate non consentiti.';
  }
  if (isPrivateOrReservedHost(url.hostname)) {
    return 'URL non consentito: indirizzi privati, locali o di rete interna non sono raggiungibili.';
  }
  return null;
}

/** true se l'URL può essere fetchato (schema pubblico, host non privato). */
export function isAllowedFetchUrl(rawUrl: string): boolean {
  return validateFetchUrl(rawUrl) === null;
}

/** true se il content-type (senza parametri) è tra quelli leggibili. */
export function isAllowedContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const base = contentType.split(';')[0].trim().toLowerCase();
  return (ALLOWED_CONTENT_TYPES as readonly string[]).includes(base);
}

/** Decodifica le entità HTML più comuni (senza DOM: funziona anche in Deno/Node). */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

/** Titolo della pagina (<title>), pulito; stringa vuota se assente. */
export function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return decodeHtmlEntities(match[1].replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Testo leggibile da HTML o testo semplice: via script/style/tag,
 *  entità decodificate, spazi collassati, troncato a maxChars. */
export function extractReadableText(html: string, maxChars: number = MAX_TEXT_CHARS): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const text = decodeHtmlEntities(withoutScripts.replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\r\n\f\v]+/g, ' ')
    .trim();
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars).trimEnd() + '…';
}
