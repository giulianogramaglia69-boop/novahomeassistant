// Primitiva "chiedi a Thalia" generalizzata.
//
// Compone il messaggio con cui un bot (o un pannello dell'app) chiede a
// Thalia — chief of staff — di fare qualcosa fuori app (controllo live,
// verifica prezzi, ...). Il controllo vero lo fa Thalia col browser fuori
// app: questo testo chiede solo l'azione, non contiene mai dati inventati.

/** "Thalia, <topic>" + eventuale dettaglio. Spazi extra tollerati in input. */
export function buildAskThaliaMessage(topic: string, detail?: string): string {
  const t = topic.trim();
  const d = detail?.trim();
  if (!t) return 'Thalia';
  return d ? `Thalia, ${t} ${d}` : `Thalia, ${t}`;
}
