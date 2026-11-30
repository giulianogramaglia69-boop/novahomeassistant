// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  FETCH_TIMEOUT_MS,
  MAX_FETCH_BYTES,
  MAX_TEXT_CHARS,
  decodeHtmlEntities,
  extractReadableText,
  extractTitle,
  isAllowedContentType,
  isAllowedFetchUrl,
  isPrivateOrReservedHost,
  validateFetchUrl,
} from '@/lib/agents/webFetch';

describe('isAllowedFetchUrl / validateFetchUrl', () => {
  it('accetta URL pubblici http/https', () => {
    expect(isAllowedFetchUrl('https://example.com')).toBe(true);
    expect(isAllowedFetchUrl('http://example.com/pagina?q=1')).toBe(true);
    expect(isAllowedFetchUrl('https://www.google.com/flights')).toBe(true);
    expect(validateFetchUrl('https://example.com')).toBeNull();
  });

  it('blocca loopback e localhost', () => {
    expect(isAllowedFetchUrl('http://127.0.0.1/')).toBe(false);
    expect(isAllowedFetchUrl('http://127.0.0.1:8090/api/health')).toBe(false);
    expect(isAllowedFetchUrl('http://localhost:8090/')).toBe(false);
    expect(isAllowedFetchUrl('https://localhost/')).toBe(false);
    expect(isAllowedFetchUrl('http://[::1]/')).toBe(false);
  });

  it('blocca RFC1918 e rete locale (mai il ponte o la LAN di casa)', () => {
    expect(isAllowedFetchUrl('http://192.168.1.216/')).toBe(false);
    expect(isAllowedFetchUrl('http://192.168.11.231/')).toBe(false);
    expect(isAllowedFetchUrl('http://10.0.0.5/')).toBe(false);
    expect(isAllowedFetchUrl('http://172.16.0.1/')).toBe(false);
    expect(isAllowedFetchUrl('http://172.31.255.255/')).toBe(false);
    // URL del ponte: porta 8090 in LAN
    expect(isAllowedFetchUrl('http://192.168.11.163:8090/api/devices')).toBe(false);
  });

  it('blocca link-local, metadata cloud e CGNAT', () => {
    expect(isAllowedFetchUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isAllowedFetchUrl('http://100.64.0.1/')).toBe(false);
    expect(isAllowedFetchUrl('http://0.0.0.0/')).toBe(false);
  });

  it('blocca host .local e IPv6 privati', () => {
    expect(isAllowedFetchUrl('http://stampante.local/')).toBe(false);
    expect(isAllowedFetchUrl('http://[fe80::1]/')).toBe(false);
    expect(isAllowedFetchUrl('http://[fd00::1]/')).toBe(false);
    expect(isPrivateOrReservedHost('example.local')).toBe(true);
    expect(isPrivateOrReservedHost('example.com')).toBe(false);
  });

  it('blocca schemi non http/https', () => {
    expect(isAllowedFetchUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedFetchUrl('ftp://example.com/file')).toBe(false);
    expect(isAllowedFetchUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedFetchUrl('gopher://example.com/')).toBe(false);
  });

  it('blocca URL con credenziali incorporate e URL non validi/vuoti', () => {
    expect(isAllowedFetchUrl('https://user:pass@example.com/')).toBe(false);
    expect(isAllowedFetchUrl('https://user@example.com/')).toBe(false);
    expect(isAllowedFetchUrl('non un url')).toBe(false);
    expect(isAllowedFetchUrl('')).toBe(false);
    expect(validateFetchUrl('')).toMatch(/vuoto/);
  });

  it('il messaggio di rifiuto è in italiano e non rivela dettagli interni', () => {
    const msg = validateFetchUrl('http://192.168.1.1/');
    expect(msg).toMatch(/non consentito/i);
    expect(msg).not.toContain('192.168');
  });
});

describe('isAllowedContentType', () => {
  it('accetta text/html e text/plain con charset', () => {
    expect(isAllowedContentType('text/html; charset=utf-8')).toBe(true);
    expect(isAllowedContentType('text/plain')).toBe(true);
    expect(isAllowedContentType('TEXT/HTML')).toBe(true);
  });

  it('rifiuta binari, JSON e assenza di content-type', () => {
    expect(isAllowedContentType('application/pdf')).toBe(false);
    expect(isAllowedContentType('application/json')).toBe(false);
    expect(isAllowedContentType('image/png')).toBe(false);
    expect(isAllowedContentType(null)).toBe(false);
    expect(isAllowedContentType(undefined)).toBe(false);
    expect(isAllowedContentType('')).toBe(false);
  });
});

describe('extractReadableText', () => {
  it('toglie script, style, commenti e tag, collassa gli spazi', () => {
    const html = `<html><head><style>.a{color:red}</style><script>alert("x")</script></head>
      <body><!-- commento --><h1>  Titolo  </h1><p>Primo   paragrafo.</p><p>Secondo.</p></body></html>`;
    const text = extractReadableText(html);
    expect(text).toBe('Titolo Primo paragrafo. Secondo.');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
    expect(text).not.toContain('commento');
  });

  it('decodifica le entità HTML', () => {
    expect(decodeHtmlEntities('a &amp; b &lt;c&gt; &quot;q&quot; &#39;s&#39; &nbsp;fine')).toBe(
      "a & b <c> \"q\" 's'  fine",
    );
    expect(extractReadableText('<p>Prezzo &euro; 99 &amp; tasse</p>')).toContain('99 & tasse');
  });

  it('tronca oltre il limite con ellissi', () => {
    const long = 'x'.repeat(MAX_TEXT_CHARS + 500);
    const text = extractReadableText(`<p>${long}</p>`);
    expect(text.length).toBeLessThanOrEqual(MAX_TEXT_CHARS + 1);
    expect(text.endsWith('…')).toBe(true);
  });

  it('testo breve non viene troncato', () => {
    expect(extractReadableText('<p>ciao</p>')).toBe('ciao');
    expect(extractReadableText('  solo testo  ')).toBe('solo testo');
  });

  it('rispetta un maxChars personalizzato', () => {
    expect(extractReadableText('<p>abcdefghij</p>', 5)).toBe('abcde…');
  });
});

describe('extractTitle', () => {
  it('estrae e pulisce il <title>', () => {
    expect(extractTitle('<html><head><title>  Voli Roma &amp; Milano </title></head></html>')).toBe(
      'Voli Roma & Milano',
    );
  });

  it('stringa vuota se il title manca', () => {
    expect(extractTitle('<p>senza titolo</p>')).toBe('');
  });
});

describe('costanti di sicurezza', () => {
  it('timeout ~10s e tetto risposta ~200KB', () => {
    expect(FETCH_TIMEOUT_MS).toBe(10_000);
    expect(MAX_FETCH_BYTES).toBe(200_000);
    expect(MAX_TEXT_CHARS).toBe(4_000);
  });
});
