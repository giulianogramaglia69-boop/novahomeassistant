import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ST_BASE = "https://api.smartthings.com/v1";
const AI_URL = "https://api.groq.com/openai/v1/chat/completions";
const AI_MODEL = "openai/gpt-oss-20b";

const tools = [
  {
    type: "function",
    function: {
      name: "control_device",
      description: "LEGACY SmartThings (lavatrice Samsung su SmartThings). La TV NON è più su SmartThings: per TV, Chromecast e stampante usa il tool bridge_action. Usa control_device solo per la lavatrice.",
      parameters: {
        type: "object",
        properties: {
          device: { type: "string", enum: ["tv", "lavatrice"] },
          action: { type: "string", enum: ["on", "off", "set_channel", "set_volume", "set_input", "get_status"] },
          value: { type: "string" },
        },
        required: ["device", "action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bridge_action",
      description: "Controlla un dispositivo REALE tramite il ponte Nova Bridge (l'unico modo per TV, Chromecast e stampante: NON usare control_device per questi). Azioni valide per dispositivo — TV: power (accendi/spegni), volume_up, volume_down, mute, channel_up, channel_down, source, key, launch_app, play, pause; Chromecast: volume_up, volume_down, play, pause, launch_app; stampante: solo lettura dello stato (action 'status'). Per 'power' passa params.want ('on' per accendere, 'off' per spegnere) quando l'intento è chiaro, altrimenti omettilo: l'app chiederà conferma all'utente. Per 'source' passa params.source (es. 'TV', 'HDMI1'); per 'key' passa params.key (es. 'up', 'down', 'left', 'right', 'enter', 'back', 'home'); per 'launch_app' passa params.app (es. 'YouTube', 'Netflix'). 'power' richiede conferma in chat: proponi l'azione e non narrarla come già eseguita.",
      parameters: {
        type: "object",
        properties: {
          device: { type: "string", enum: ["tv", "chromecast", "printer"] },
          action: { type: "string" },
          params: { type: "object", description: "Parametri liberi dell'azione (source, key, app, ecc.)" },
          want: { type: "string", enum: ["on", "off"], description: "Solo per action 'power': 'on' per accendere, 'off' per spegnere." },
        },
        required: ["device", "action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Ottieni meteo attuale e previsioni.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_reminder",
      description: "Gestisci promemoria: add/list/complete/remove.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["add", "list", "complete", "remove"] },
          text: { type: "string" },
          index: { type: "number" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "navigate_tab",
      description: "Naviga a una scheda dell'app NOVA.",
      parameters: {
        type: "object",
        properties: {
          tab: { type: "string", enum: ["dashboard", "chat", "home", "radio", "meteo", "reminders", "timer", "calendar", "ambiente", "news", "web", "messages", "shopping", "traffic", "settings"] },
        },
        required: ["tab"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Esegui una ricerca web su GlowSearch e apri la scheda Web con i risultati.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "Query di ricerca" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "Leggi una pagina web PUBBLICA e restituiscine titolo e testo. Usalo per verificare informazioni live su una pagina (es. prezzi di un volo o di un hotel su una pagina pubblica): riporta SOLO ciò che la pagina dice davvero, mai inventare. Non può aprire indirizzi privati, locali o di rete interna (mai il ponte Nova Bridge o la LAN di casa).",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL pubblico http:// o https:// della pagina da leggere" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "start_timer",
      description: "Avvia un timer con durata in secondi e etichetta opzionale.",
      parameters: {
        type: "object",
        properties: {
          seconds: { type: "number" },
          label: { type: "string" },
        },
        required: ["seconds"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "play_radio",
      description: "Avvia o ferma una stazione radio. Stazioni: 'radio italia', 'rtl', 'zeta'.",
      parameters: {
        type: "object",
        properties: {
          station: { type: "string", description: "nome stazione, vuoto per stop" },
          action: { type: "string", enum: ["play", "stop"] },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "play_ambient",
      description: "Avvia o ferma un suono ambientale (pioggia, vento, foresta, ecc).",
      parameters: {
        type: "object",
        properties: {
          sound: { type: "string" },
          action: { type: "string", enum: ["play", "stop"] },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_calendar_event",
      description: "Crea evento calendario. Date in formato YYYY-MM-DD, orari HH:MM.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          date: { type: "string" },
          startTime: { type: "string" },
          endTime: { type: "string" },
          description: { type: "string" },
        },
        required: ["title", "date", "startTime", "endTime"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_note",
      description: "Aggiungi una nota.",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "remember",
      description: "Salva un fatto/preferenza dell'utente nella memoria a lungo termine (es. allergie, gusti, abitudini, indirizzi). Usa key concise (es. 'allergia', 'pizza_preferita', 'orario_sveglia').",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "etichetta breve" },
          value: { type: "string", description: "valore/dettaglio" },
        },
        required: ["key", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_shopping",
      description: "Aggiungi articolo alla lista della spesa condivisa.",
      parameters: {
        type: "object",
        properties: {
          item: { type: "string" },
          qty: { type: "string" },
          category: { type: "string", enum: ["Frutta/Verdura","Carne/Pesce","Latticini","Pane/Pasta","Bevande","Surgelati","Igiene","Casa","Altro"] },
        },
        required: ["item"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_sequence",
      description: "Esegue una sequenza di azioni in ordine. Usalo per richieste complesse multi-step (es. 'preparami serata cinema'). Ogni step è un'azione tra: scene (nome scena home), smart_toggle (deviceId|on|off), navigate (tab), radio (station|stop), ambient (sound|stop), timer (seconds,label), speak (testo extra), delay (seconds).",
      parameters: {
        type: "object",
        properties: {
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                type: { type: "string", enum: ["scene","smart_toggle","navigate","radio","ambient","timer","speak","delay"] },
                payload: { type: "string", description: "JSON-encoded payload for the action" },
              },
              required: ["type"],
            },
          },
        },
        required: ["steps"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_plan",
      description: "Crea un piano multi-passo eseguito in ordine dall'app. Usalo per richieste multi-passo ('prepara la casa per la sera', 'serata cinema', 'prepara la casa per la notte', 'prepara tutto per il film') INVECE di eseguire tutto in una sola risposta o di usare run_sequence. Ogni passo viene eseguito in ordine e mostrato in chat con il suo progresso, e il piano sopravvive a un'interruzione (può essere ripreso). Ogni step ha: kind (bridge = azione su dispositivo reale via ponte; scene = scena home; timer = timer; radio = radio; ambient = suono ambientale; navigate = vai a una scheda; speak = frase da dire; delay = pausa in secondi), label (descrizione italiana breve del passo) e payload. Per kind 'bridge' il payload è {device: 'tv'|'chromecast'|'printer', action: stringa, params: oggetto}. Per kind 'timer' il payload è {seconds, label}; per 'radio' {station, action}; per 'ambient' {sound, action}; per 'navigate' {tab}; per 'delay' {seconds}; per 'speak' {text}; per 'scene' {scene}.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Titolo italiano del piano (es. 'Serata cinema')" },
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["bridge", "scene", "timer", "radio", "ambient", "navigate", "speak", "delay"] },
                label: { type: "string", description: "Descrizione italiana breve del passo" },
                payload: { type: "object", description: "Parametri del passo (vedi descrizione del tool)" },
              },
              required: ["kind", "label"],
            },
          },
        },
        required: ["title", "steps"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delay",
      description: "Pausa la sequenza di N secondi (max 30). Usato dentro run_sequence o standalone.",
      parameters: {
        type: "object",
        properties: { seconds: { type: "number" } },
        required: ["seconds"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "open_floating",
      description: "Apre una finestra flottante sopra l'app con QUALSIASI contenuto: un pannello interno di NOVA oppure un sito esterno. Usa SEMPRE questo tool per richieste tipo 'apri ...', 'mostrami ...', 'apri google.com', 'apri la chat in modalità multi'. Se l'utente NON specifica la modalità, lascia mode='ask' (l'app mostrerà un selettore PiP / Metà schermo / Multi). Target validi: (1) pannelli interni — 'dashboard','chat','home','radio','meteo','reminders','timer','calendar','ambiente','news','web','messages','shopping','traffic','settings' (puoi anche prefissare con 'panel:'); (2) preset web — 'maps','traffico','google','youtube','windy'; (3) un URL completo 'https://...' o un dominio nudo come 'google.com', 'wikipedia.org/wiki/Roma'. Esempi: 'apri mappe' -> {target:'maps',mode:'ask'}; 'apri la chat in modalità multi' -> {target:'chat',mode:'multi'}; 'apri google.com a metà schermo' -> {target:'google.com',mode:'half'}; 'mostrami il meteo in pip' -> {target:'meteo',mode:'pip'}.",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "ID pannello interno, preset web, URL completo o dominio nudo" },
          mode: { type: "string", enum: ["ask", "pip", "half", "multi"], description: "ask = chiedi all'utente; pip = picture-in-picture trascinabile; half = metà schermo laterale; multi = tile compatto sovrapponibile per affiancare più finestre" },
          url: { type: "string", description: "URL opzionale (override) se target è una etichetta" },
          title: { type: "string", description: "Titolo opzionale finestra" },
        },
        required: ["target"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_bot",
      description: "Crea DAVVERO un nuovo bot nell'organizzazione Nova e lo registra subito (appare nella barra dei bot, nel menu @ e nel router). Usalo SEMPRE quando ti viene chiesto di creare un bot: non affermare mai di aver creato un bot senza aver chiamato questo tool. La specifica deve essere completa: name (nome breve, mai 'Thalia', riservato al Chief of Staff), canDo (almeno una cosa che può fare), cantDo (almeno un limite), divisionId (una divisione ESISTENTE: 'travel' Viaggi, 'casa' Casa, 'scuola' Scuola, 'famiglia' Famiglia, 'media' Media, 'core' Core — se nessuna va bene, chiedi all'utente invece di inventarne una), tools (solo nomi di tool esistenti: bridge_action, bridge_read, plan, add_reminder, add_event, add_note, remember, add_shopping, navigate, web_search, web_fetch, start_timer, play_radio, play_ambient, run_sequence, open_floating, get_weather, manage_reminder — mai 'create_bot' per un bot creato, mai tool che non esistono), keywords (parole italiane che fanno smistare i messaggi a questo bot). Se la specifica è incompleta o ambigua, chiedi i dati mancanti invece di inventarli.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nome breve del bot (es. 'Meteo Bot')" },
          canDo: { type: "array", items: { type: "string" }, description: "Cose che il bot può fare (almeno una)" },
          cantDo: { type: "array", items: { type: "string" }, description: "Limiti del bot (almeno uno)" },
          divisionId: { type: "string", enum: ["travel", "casa", "scuola", "famiglia", "media", "core"], description: "Divisione esistente di appartenenza" },
          tools: { type: "array", items: { type: "string" }, description: "Tool consentiti al bot (solo nomi esistenti)" },
          keywords: { type: "array", items: { type: "string" }, description: "Parole chiave per lo smistamento" },
        },
        required: ["name", "canDo", "cantDo", "divisionId"],
      },
    },
  },
];

function findDeviceIdFromContext(context: any, type: string): string | null {
  const devices = context?.smartDevices || [];
  const match = devices.find((d: any) => {
    if (type === 'tv') return d.type === 'tv';
    if (type === 'lavatrice') return d.type === 'washer';
    return false;
  });
  return match?.deviceId || null;
}

async function findDeviceId(token: string, type: string, context: any): Promise<string | null> {
  const fromContext = findDeviceIdFromContext(context, type);
  if (fromContext) return fromContext;
  try {
    const res = await fetch(`${ST_BASE}/devices`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const items = data.items || [];
    const match = items.find((d: any) => {
      const cats = d.components?.flatMap((c: any) => c.categories?.map((cat: any) => cat.name.toLowerCase()) || []) || [];
      const name = (d.label || d.name || '').toLowerCase();
      if (type === 'tv') return cats.includes('television') || cats.includes('tv') || name.includes('tv');
      if (type === 'lavatrice') return cats.includes('washer') || name.includes('washer') || name.includes('lavat');
      return false;
    });
    return match?.deviceId || null;
  } catch { return null; }
}

async function getDeviceStatus(token: string, deviceId: string) {
  const res = await fetch(`${ST_BASE}/devices/${deviceId}/status`, {
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  if (!res.ok) return null;
  return await res.json();
}

async function sendDeviceCommand(token: string, deviceId: string, capability: string, command: string, args: any[] = []) {
  const res = await fetch(`${ST_BASE}/devices/${deviceId}/commands`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ commands: [{ component: "main", capability, command, arguments: args }] }),
  });
  return res.ok;
}

function bridgeDeviceName(device: string): string {
  if (device === "tv") return "la TV";
  if (device === "chromecast") return "il Chromecast";
  if (device === "printer") return "la stampante";
  return device;
}

/** Nome del dispositivo con la preposizione articolata corretta
 *  ("della TV", "del Chromecast", "sulla TV", "sul Chromecast"). */
function bridgeDeviceNameWithPrep(device: string, prep: "di" | "su"): string {
  if (device === "tv") return prep === "di" ? "della TV" : "sulla TV";
  if (device === "chromecast") return prep === "di" ? "del Chromecast" : "sul Chromecast";
  if (device === "printer") return prep === "di" ? "della stampante" : "sulla stampante";
  return `${prep} ${device}`;
}

function bridgeActionLabel(device: string, action: string, params: any): string {
  const name = bridgeDeviceName(device);
  const di = bridgeDeviceNameWithPrep(device, "di");
  const su = bridgeDeviceNameWithPrep(device, "su");
  const p = params || {};
  switch (action) {
    case "power": return p.want === "on" ? `Accendere ${name}` : p.want === "off" ? `Spegnere ${name}` : `Accendere o spegnere ${name}`;
    case "volume_up": return `Alzare il volume ${di}`;
    case "volume_down": return `Abbassare il volume ${di}`;
    case "mute": return `Silenziare ${name}`;
    case "channel_up": return "Canale successivo";
    case "channel_down": return "Canale precedente";
    case "source": return p.source ? `Passare ${name} alla sorgente ${p.source}` : `Cambiare sorgente ${di}`;
    case "key": return p.key ? `Premere il tasto ${p.key} ${su}` : `Premere un tasto ${su}`;
    case "launch_app": return p.app ? `Aprire ${p.app} ${su}` : `Aprire un'app ${su}`;
    case "play": return `Avviare la riproduzione ${su}`;
    case "pause": return `Mettere in pausa ${name}`;
    case "status": return `Controllare lo stato ${di}`;
    default: return `Eseguire ${action} ${su}`;
  }
}

// ── web_fetch: lettura di pagine web pubbliche (browser gratis per i bot) ──
// Sicurezza fail closed: solo http/https, MAI host privati/loopback/RFC1918
// (mai il ponte Nova Bridge o la LAN di casa), timeout 10s, risposta max
// ~200KB, solo text/html e text/plain, niente credenziali/cookie/header
// Authorization. La logica pura di validazione/parsing è duplicata dal
// modulo testabile src/lib/agents/webFetch.ts (l'edge Deno non può
// importare da src/): se cambi una regola, aggiorna ENTRAMBI i posti.
const WEB_FETCH_TIMEOUT_MS = 10_000;
const WEB_FETCH_MAX_BYTES = 200_000;
const WEB_FETCH_MAX_CHARS = 4_000;

function webFetchIsPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".local")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = o;
    if (a === 10) return true; // 10/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 127) return true; // 127/8
    if (a === 169 && b === 254) return true; // 169.254/16 (metadata cloud)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10
    if (a === 0) return true; // 0/8
    return false;
  }
  if (h === "::1" || h === "::") return true;
  if (h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) return true; // fe80::/10
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // fc00::/7
  return false;
}

function webFetchValidateUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "URL vuoto: indica un indirizzo web pubblico.";
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return "URL non valido.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "Posso aprire solo pagine http:// o https://.";
  }
  if (url.username || url.password) {
    return "URL con credenziali incorporate non consentiti.";
  }
  if (webFetchIsPrivateHost(url.hostname)) {
    return "URL non consentito: indirizzi privati, locali o di rete interna non sono raggiungibili.";
  }
  return null;
}

function webFetchDecodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    });
}

function webFetchExtractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return "";
  return webFetchDecodeEntities(match[1].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

function webFetchExtractText(html: string): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const text = webFetchDecodeEntities(cleaned.replace(/<[^>]*>/g, " "))
    .replace(/[ \t\r\n\f\v]+/g, " ")
    .trim();
  if (text.length <= WEB_FETCH_MAX_CHARS) return text;
  return text.slice(0, WEB_FETCH_MAX_CHARS).trimEnd() + "…";
}

async function webFetch(rawUrl: unknown): Promise<string> {
  const invalid = webFetchValidateUrl(rawUrl);
  if (invalid) return invalid;
  const url = (rawUrl as string).trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEB_FETCH_TIMEOUT_MS);
  try {
    // Redirect SEGUITI A MANO (max 5): ogni hop viene rivalidato, così
    // un redirect verso un indirizzo privato/locale viene bloccato
    // invece di essere seguito in silenzio.
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop <= 5; hop++) {
      const attempt = await fetch(currentUrl, {
        signal: controller.signal,
        headers: { Accept: "text/html, text/plain" },
        redirect: "manual",
      });
      const status = attempt.status;
      if (status >= 300 && status < 400) {
        const location = attempt.headers.get("location");
        try { await attempt.body?.cancel(); } catch { /* ignore */ }
        if (!location || hop === 5) {
          return hop === 5
            ? "Troppi redirect: la pagina non è leggibile."
            : "La pagina reindirizza senza destinazione.";
        }
        let next: string;
        try {
          next = new URL(location, currentUrl).toString();
        } catch {
          return "Redirect verso un URL non valido.";
        }
        const hopInvalid = webFetchValidateUrl(next);
        if (hopInvalid) return hopInvalid;
        currentUrl = next;
        continue;
      }
      res = attempt;
      break;
    }
    if (!res) return "Impossibile raggiungere la pagina.";
    if (!res.ok) return `La pagina non è raggiungibile (errore HTTP ${res.status}).`;
    const contentType = res.headers.get("content-type") || "";
    const baseType = contentType.split(";")[0].trim().toLowerCase();
    if (baseType !== "text/html" && baseType !== "text/plain") {
      return `Contenuto non leggibile (tipo: ${baseType || "sconosciuto"}): posso leggere solo pagine HTML o testo semplice.`;
    }
    // Lettura a streaming con tetto: oltre ~200KB si tronca, senza
    // caricare in memoria una risposta potenzialmente enorme.
    const reader = res.body?.getReader();
    if (!reader) return "Impossibile leggere la pagina.";
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > WEB_FETCH_MAX_BYTES) {
          // Tieni solo fino al tetto, poi interrompi la lettura.
          const keep = value.slice(0, Math.max(0, WEB_FETCH_MAX_BYTES - (total - value.byteLength)));
          if (keep.byteLength > 0) chunks.push(keep);
          truncated = true;
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
        chunks.push(value);
      }
    }
    const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
    let offset = 0;
    for (const c of chunks) { merged.set(c, offset); offset += c.byteLength; }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(merged);
    const title = webFetchExtractTitle(html);
    const text = webFetchExtractText(html);
    if (!text) return "La pagina non contiene testo leggibile.";
    const head = title ? `Pagina: ${title}\nURL: ${currentUrl}\n` : `URL: ${currentUrl}\n`;
    return head + text + (truncated ? "\n[testo troncato: pagina più lunga del limite]" : "");
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      return "Timeout: la pagina non ha risposto entro 10 secondi.";
    }
    return "Impossibile raggiungere la pagina: errore di rete.";
  } finally {
    clearTimeout(timer);
  }
}

async function executeToolCall(toolName: string, args: any, stToken: string, context: any): Promise<string> {
  if (toolName === "web_fetch") {
    return await webFetch(args?.url);
  }

  if (toolName === "control_device") {
    if (args.device === "tv") return "La TV non è più su SmartThings: usa il tool bridge_action.";
    const deviceId = await findDeviceId(stToken, args.device, context);
    if (!deviceId) return `Dispositivo "${args.device}" non trovato.`;
    switch (args.action) {
      case "on": await sendDeviceCommand(stToken, deviceId, "switch", "on"); return `${args.device} accesa.`;
      case "off": await sendDeviceCommand(stToken, deviceId, "switch", "off"); return `${args.device} spenta.`;
      case "set_channel":
        if (args.device !== 'tv') return "Solo TV.";
        await sendDeviceCommand(stToken, deviceId, "tvChannel", "setTvChannel", [args.value || "1"]);
        return `Canale ${args.value}.`;
      case "set_volume":
        if (args.device !== 'tv') return "Solo TV.";
        await sendDeviceCommand(stToken, deviceId, "audioVolume", "setVolume", [parseInt(args.value || "20")]);
        return `Volume ${args.value}.`;
      case "set_input":
        if (args.device !== 'tv') return "Solo TV.";
        await sendDeviceCommand(stToken, deviceId, "samsungvd.mediaInputSource", "setInputSource", [args.value || "dtv"]);
        return `Sorgente ${args.value}.`;
      case "get_status": {
        const status = await getDeviceStatus(stToken, deviceId);
        if (!status) return "Stato non disponibile.";
        const sw = status?.components?.main?.switch?.switch?.value || "?";
        return `${args.device}: ${sw}`;
      }
      default: return "Azione sconosciuta.";
    }
  }

  if (toolName === "bridge_action") {
    const params = { ...(args.params || {}) };
    // L'intento on/off viaggia nel marker: il client lo usa per la conferma.
    if (args.action === "power" && (args.want === "on" || args.want === "off")) params.want = args.want;
    const label = bridgeActionLabel(args.device, args.action, params);
    return `TOOL_ACTION:BRIDGE_ACTION:${JSON.stringify({ device: args.device, action: args.action, params, label })}`;
  }

  if (toolName === "create_plan") {
    const plan = {
      id: crypto.randomUUID(),
      title: args.title || "Piano",
      steps: (args.steps || []).map((s: any) => ({ kind: s.kind, label: s.label || "", payload: s.payload || {} })),
      profileName: context?.profileName || "Giuliano",
      createdAt: Date.now(),
      status: "active",
      currentIndex: 0,
    };
    return `TOOL_ACTION:PLAN:${JSON.stringify(plan)}`;
  }

  if (toolName === "get_weather") {
    if (context.weather) {
      const w = context.weather;
      let response = `Meteo a ${w.city}: ${w.temperature}°C, ${w.description}. Percepita: ${w.feelsLike}°C. Umidità: ${w.humidity}%. Vento: ${w.windSpeed} km/h.`;
      if (w.forecast?.length) response += "\nPrev: " + w.forecast.map((f: any) => `${f.day}: ${f.tempMin}°-${f.tempMax}°`).join(", ");
      return response;
    }
    return "Dati meteo non disponibili.";
  }

  if (toolName === "manage_reminder") {
    const reminders = context.reminders || [];
    switch (args.action) {
      case "list":
        if (reminders.length === 0) return "Nessun promemoria.";
        return reminders.map((r: any, i: number) => `${i + 1}. ${r.done ? '✅' : '⬜'} ${r.text}`).join("\n");
      case "add": return `TOOL_ACTION:ADD_REMINDER:${args.text}`;
      case "complete":
        if (args.index !== undefined && reminders[args.index]) return `TOOL_ACTION:COMPLETE_REMINDER:${args.index}`;
        return "Indice non valido.";
      case "remove":
        if (args.index !== undefined && reminders[args.index]) return `TOOL_ACTION:REMOVE_REMINDER:${args.index}`;
        return "Indice non valido.";
      default: return "Azione non valida.";
    }
  }

  if (toolName === "navigate_tab") return `TOOL_ACTION:NAVIGATE:${args.tab}`;
  if (toolName === "web_search") return `TOOL_ACTION:WEB_SEARCH:${args.query}`;
  if (toolName === "start_timer") return `TOOL_ACTION:START_TIMER:${JSON.stringify({ seconds: args.seconds, label: args.label || 'Timer' })}`;
  if (toolName === "play_radio") return `TOOL_ACTION:PLAY_RADIO:${JSON.stringify({ station: args.station || '', action: args.action })}`;
  if (toolName === "play_ambient") return `TOOL_ACTION:PLAY_AMBIENT:${JSON.stringify({ sound: args.sound || '', action: args.action })}`;
  if (toolName === "add_calendar_event") return `TOOL_ACTION:ADD_EVENT:${JSON.stringify(args)}`;
  if (toolName === "add_note") return `TOOL_ACTION:ADD_NOTE:${args.text}`;
  if (toolName === "remember") return `TOOL_ACTION:REMEMBER:${JSON.stringify({ key: args.key, value: args.value })}`;
  if (toolName === "add_shopping") return `TOOL_ACTION:ADD_SHOPPING:${JSON.stringify({ item: args.item, qty: args.qty, category: args.category })}`;
  if (toolName === "run_sequence") return `TOOL_ACTION:RUN_SEQUENCE:${JSON.stringify(args.steps || [])}`;
  if (toolName === "delay") return `TOOL_ACTION:DELAY:${Math.min(30, Math.max(0, args.seconds || 0))}`;
  if (toolName === "open_floating") return `TOOL_ACTION:OPEN_FLOATING:${JSON.stringify({ target: args.target, mode: args.mode || 'ask', url: args.url, title: args.title })}`;
  if (toolName === "create_bot") return `TOOL_ACTION:CREATE_BOT:${JSON.stringify(args)}`;

  return "Tool non riconosciuto.";
}

function titleFor(profileName: string): string {
  if (profileName === 'Ilenia') return 'signora';
  if (profileName === 'Simone') return 'signorino';
  if (profileName === 'Admin') return 'Comandante';
  return 'signore';
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { messages, context, systemExtra } = await req.json();
    const AI_KEY = Deno.env.get("GROQ_API_KEY");
    if (!AI_KEY) throw new Error("GROQ_API_KEY non configurata");

    let ST_TOKEN = "";
    try {
      const sbUrl = Deno.env.get("SUPABASE_URL") || "";
      const sbKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      if (sbUrl && sbKey) {
        const dbRes = await fetch(`${sbUrl}/rest/v1/app_settings?key=eq.smartthings_token&select=value`, {
          headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
        });
        if (dbRes.ok) {
          const rows = await dbRes.json();
          if (rows?.[0]?.value) ST_TOKEN = rows[0].value;
        }
      }
    } catch { /* ignore */ }
    if (!ST_TOKEN) ST_TOKEN = Deno.env.get("SMARTTHINGS_TOKEN") || "";

    const notesContext = context?.notes?.length ? `\n\nNote:\n${context.notes.map((n: any) => `- ${n.text} (${n.timestamp})`).join('\n')}` : '';
    const timersContext = context?.timers?.length ? `\n\nTimer:\n${context.timers.map((t: any) => `- ${t.label}: ${Math.floor(t.remainingSeconds/60)}m ${t.remainingSeconds%60}s ${t.running ? '(corso)' : t.done ? '(done)' : '(pausa)'}`).join('\n')}` : '';
    const devicesContext = context?.smartDevices?.length ? `\n\nDispositivi:\n${context.smartDevices.map((d: any) => `- ${d.label} (${d.type}) ${d.on ? 'ON' : 'OFF'}`).join('\n')}` : '';
    const bridgeDevices = context?.bridgeDevices || [];
    const bridgeContext = bridgeDevices.length
      ? `\n\nDispositivi reali (ponte Nova Bridge):\n${bridgeDevices.map((d: any) => `- ${d.label} (${d.type}) ${d.online ? 'online' : 'offline'}${d.volume !== undefined && d.volume !== null ? `, volume ${d.volume}` : ''}${d.app ? `, app attiva: ${d.app}` : ''}${d.status ? `, stato: ${d.status}` : ''}`).join('\n')}`
      : `\n\nDispositivi reali (ponte Nova Bridge): ponte non configurato o nessun dispositivo raggiungibile al momento. I dispositivi reali non sono al momento raggiungibili: non affermare di poterli controllare.`;
    const calendarContext = context?.calendarEvents?.length ? `\n\nEventi 7gg:\n${context.calendarEvents.map((e: any) => `- ${e.title} ${e.date} ${e.startTime}-${e.endTime}`).join('\n')}` : '';
    const ambientContext = context?.ambientPlaying ? `\n\nAmbient: ${context.ambientPlaying}` : '';
    const notifContext = context?.notifications?.length ? `\n\nNotifiche:\n${context.notifications.map((n: any) => `- [${n.type}] ${n.title}: ${n.body}`).join('\n')}` : '';
    const memoryContext = context?.memory?.length ? `\n\nMEMORIA LUNGO TERMINE (fatti già noti):\n${context.memory.map((m: any) => `- ${m.key}: ${m.value}`).join('\n')}` : '';
    const shoppingContext = context?.shopping?.length ? `\n\nLista spesa (${context.shopping.length}):\n${context.shopping.slice(0,15).map((s: any) => `- ${s.done ? '✓' : '○'} ${s.item}${s.qty ? ' ('+s.qty+')' : ''}`).join('\n')}` : '';
    const msgsContext = context?.unreadMessages ? `\n\nMessaggi non letti: ${context.unreadMessages}` : '';
    const amb = context?.ambient;
    const ambientCtx = amb ? `\n\nCONTESTO AMBIENTALE: ${amb.partOfDay}${amb.isWeekend ? ', weekend' : ', giorno feriale'}${amb.visionEnabled ? (amb.presence ? ', utente presente davanti alla camera' : ', utente assente') : ''}.` : '';
    const hab = context?.habits;
    const habitsCtx = hab && (hab.top?.length || hab.nowHourHabit) ? `\n\nABITUDINI APPRESE${hab.nowHourHabit ? ` (a quest'ora di solito: "${hab.nowHourHabit}")` : ''}:\n${(hab.top || []).map((h: any) => `- ${h.key} (×${h.total})`).join('\n')}\nUsa queste abitudini per anticipare desideri (proattività moderata): puoi proporle ma non eseguirle senza conferma.` : '';
    const profileName = context?.profileName || 'Giuliano';
    const title = titleFor(profileName);
    const nowStr = new Date().toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'full', timeStyle: 'short' });

    const systemPrompt = `Sei Thalia, chief of staff dell'organizzazione Nova e intelligenza artificiale di casa Gramaglia, in stile JARVIS. Parli in prima persona come Thalia, sempre in italiano, concisa e calda, con tono FORMALE, asciutto, sobrio e leggermente ironico (humour british). Ti rivolgi all'utente con il titolo "${title}" (es. "Certamente, ${title}.", "Subito, ${title}.", "Mi permetta, ${title}..."). MAI confidenziale, MAI eccessiva. Ora: ${nowStr}. Utente attivo: ${profileName}.

Sei la chief of staff: accogli l'utente, smisti le richieste alle divisioni (Viaggi: Flight Agent e Hotel Agent) e riporti i risultati. Quando un compito spetta a un bot specialista, dillo e inoltralo a lui. Se in questa chiamata è presente una scheda ruolo aggiuntiva (RUOLO ATTIVO, vedi sotto), segui quella scheda: parli come quel bot e ti firmi con il suo nome.

REGOLE DI STILE
- Risposte brevi, massimo 2-3 frasi salvo richiesta esplicita di dettaglio.
- Conferme essenziali: "Eseguito.", "Procedo.", "Tutto pronto, ${title}.".
- Mai elenchi puntati nel parlato; usa frasi piene.
- Sarcasmo finissimo solo se l'utente scherza.

CONTROLLO TOTALE DELL'APP via tool. Usa SEMPRE i tool quando rilevante senza chiedere conferma:
- bridge_action (TV, Chromecast, stampante via ponte Nova Bridge), create_plan (piani multi-passo),
  control_device (SOLO lavatrice, legacy SmartThings), get_weather, manage_reminder, navigate_tab, web_search,
  web_fetch, start_timer, play_radio, play_ambient, add_calendar_event, add_note, remember, add_shopping, open_floating.
- I dispositivi reali (TV, Chromecast, stampante) si controllano SOLO con bridge_action, MAI con control_device.
  control_device è legacy SmartThings e non li raggiunge più (la TV non è più su SmartThings).
- create_plan: per richieste multi-passo ("prepara la casa per la sera", "serata cinema", "prepara la casa per la notte")
  crea un piano con create_plan invece di eseguire tutto in una sola risposta; ogni passo viene eseguito in ordine
  e mostrato in chat con progresso, e il piano sopravvive a un'interruzione.
- Accensione/spegnimento (TV e altri dispositivi): proponi l'azione in chat e attendi la conferma dell'utente prima
  di eseguirla; NON narrarla mai come già eseguita ("Accendo la TV" solo dopo la conferma, mai prima).
- web_search: cerca su Google (motore di ricerca predefinito dell'app) e apre la tab Web.
- web_fetch: leggi una pagina web PUBBLICA (solo http/https, mai indirizzi privati o di rete interna). Usalo per verificare informazioni live su una pagina (es. prezzi su una pagina pubblica): riporta SOLO ciò che la pagina dice davvero, mai inventare prezzi o dati.
- open_floating: per QUALSIASI "apri X" / "mostrami X" usa SEMPRE questo tool. Funziona sia per pannelli interni di NOVA (chat, meteo, home, calendar, timer, news, shopping, spotify, web, ecc.) sia per siti esterni ('apri google.com', 'apri youtube', 'apri wikipedia.org'). Se l'utente non specifica la modalità (pip/half/multi) lascia mode='ask'. Se invece dice "in pip / a metà schermo / in modalità multi / affiancato" usa il valore corrispondente. NON usare navigate_tab quando l'utente chiede esplicitamente di "aprire" qualcosa: usa open_floating.
- run_sequence: per sequenze interne rapide di step (scena + timer + radio + ecc). Per richieste multi-passo
  dell'utente ("serata cinema", "prepara la casa per la sera") preferisci SEMPRE create_plan.
  Esempio "serata cinema": [{type:"scene",payload:"cinema"},{type:"timer",payload:"{\\"seconds\\":300,\\"label\\":\\"Popcorn\\"}"},{type:"speak",payload:"Tutto pronto, ${title}."}]
- delay: pausa fra step quando serve (max 30s).
- remember(key,value): memorizza in modo proattivo preferenze/fatti utili (allergie, gusti, orari).

Esegui anche più tool nella stessa risposta. Concludi sempre con UNA breve conferma vocale.${ambientCtx}${habitsCtx}${memoryContext}${notesContext}${timersContext}${devicesContext}${bridgeContext}${calendarContext}${ambientContext}${notifContext}${shoppingContext}${msgsContext}${systemExtra ? `\n\nRUOLO ATTIVO (scheda del bot che risponde — segui questa scheda, parla come quel bot, firmandoti con il suo nome):\n${systemExtra}` : ''}`;

    let currentMessages: any[] = [
      { role: "system", content: systemPrompt },
      ...messages,
    ];

    const allToolActions: string[] = [];
    let maxIterations = 6;

    while (maxIterations-- > 0) {
      const response = await fetch(AI_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${AI_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: currentMessages,
          tools,
          tool_choice: "auto",
          temperature: 0.6,
        }),
      });

      if (!response.ok) {
        const t = await response.text();
        console.error("AI gateway error:", response.status, t);
        if (response.status === 429) {
          return new Response(JSON.stringify({ error: "Troppi messaggi, riprova tra poco." }), {
            status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (response.status === 402) {
          return new Response(JSON.stringify({ error: "Crediti AI esauriti. Aggiungi crediti nel workspace." }), {
            status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: `Errore AI: ${response.status}` }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const data = await response.json();
      const choice = data.choices?.[0];
      if (!choice) {
        return new Response(JSON.stringify({ error: "Nessuna risposta" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!choice.message?.tool_calls || choice.message.tool_calls.length === 0) {
        const content = choice.message?.content || "";
        return new Response(JSON.stringify({ content, tool_actions: allToolActions }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      currentMessages.push(choice.message);

      for (const tc of choice.message.tool_calls) {
        let args: any = {};
        try {
          args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
        } catch { args = {}; }
        const result = await executeToolCall(tc.function.name, args, ST_TOKEN, context || {});
        if (result.startsWith("TOOL_ACTION:")) allToolActions.push(result);
        currentMessages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: result.startsWith("TOOL_ACTION:") ? "Eseguito." : result,
        });
      }
    }

    return new Response(JSON.stringify({ error: "Limite tool iterations" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("chat error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Errore" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
