// Watchlist viaggi — "Viaggi da tenere d'occhio" (Home).
//
// REGOLA D'ORO: mai inventare prezzi live. Qui non compare MAI un prezzo
// che non sia stato verificato da Thalia e registrato con prezzo + data +
// fonte. Finché un viaggio non ha un prezzo verificato, la UI dice
// "mai verificato" — mai un numero. Il controllo live passa da Thalia:
// il pulsante "Chiedi a Thalia" manda in chat il messaggio pronto
// (buildCheckRequestMessage) e Thalia verifica col browser fuori app.

import { useEffect, useState } from 'react';
import { BedDouble, Bell, Plane, Plus, Send, Trash2 } from 'lucide-react';
import {
  buildCheckRequestMessage,
  createWatchedTrip,
  dueForCheck,
  formatShortDate,
  isAlert,
  loadWatchlist,
  recordVerifiedPrice,
  removeWatchedTrip,
  saveWatchlist,
  validateVerifiedPrice,
  type NewWatchedTrip,
  type WatchedKind,
  type WatchedTrip,
} from '@/lib/travel/watchlist';

interface Props {
  /** Chiamata con il messaggio pronto da mandare in chat a Thalia.
   *  Se assente, il messaggio viene solo copiato negli appunti. */
  onAskThalia?: (message: string) => void;
}

const eur = (n: number) =>
  n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

const WatchlistPanel = ({ onAskThalia }: Props) => {
  const [trips, setTrips] = useState<WatchedTrip[]>(() => loadWatchlist());
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [kind, setKind] = useState<WatchedKind>('flight');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [departDate, setDepartDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [notes, setNotes] = useState('');
  /** Id del viaggio per cui è aperto il modulo "Registra prezzo verificato". */
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [copiedFor, setCopiedFor] = useState<string | null>(null);

  useEffect(() => {
    saveWatchlist(trips);
  }, [trips]);

  const resetForm = () => {
    setOrigin('');
    setDestination('');
    setDepartDate('');
    setReturnDate('');
    setTargetPrice('');
    setNotes('');
    setFormError(null);
    setShowForm(false);
  };

  const handleAdd = () => {
    const input: NewWatchedTrip = {
      kind,
      origin,
      destination,
      departDate,
      ...(returnDate ? { returnDate } : {}),
      ...(targetPrice.trim() ? { targetPrice: Number(targetPrice) } : {}),
      ...(notes.trim() ? { notes } : {}),
    };
    try {
      const trip = createWatchedTrip(input);
      setTrips((prev) => [...prev, trip]);
      resetForm();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Dati non validi.');
    }
  };

  const handleAskThalia = async (trip: WatchedTrip) => {
    const message = buildCheckRequestMessage(trip);
    try {
      await navigator.clipboard?.writeText(message);
    } catch {
      // Appunti non disponibili: il messaggio parte comunque in chat se cablato.
    }
    if (onAskThalia) {
      onAskThalia(message);
    } else {
      setCopiedFor(trip.id);
      window.setTimeout(() => setCopiedFor((id) => (id === trip.id ? null : id)), 3000);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="font-syne text-[0.65rem] font-bold tracking-[0.2em] text-muted-foreground uppercase min-w-0 flex-1">
          Viaggi da tenere d'occhio
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-secondary text-[0.6rem] font-semibold text-foreground hover:border-primary/40 active:scale-95 transition-all flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          {showForm ? 'Chiudi' : 'Aggiungi viaggio'}
        </button>
      </div>

      {showForm && (
        <div className="bg-card border border-border rounded-[14px] p-3.5 mb-2.5 space-y-2">
          <div className="flex gap-1.5">
            <button
              onClick={() => setKind('flight')}
              className={`flex-1 min-h-[44px] rounded-lg border text-[0.65rem] font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                kind === 'flight' ? 'border-primary/50 bg-primary/15 text-foreground' : 'border-border bg-secondary text-muted-foreground'
              }`}
            >
              <Plane className="w-3.5 h-3.5" /> Volo
            </button>
            <button
              onClick={() => setKind('hotel')}
              className={`flex-1 min-h-[44px] rounded-lg border text-[0.65rem] font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-all ${
                kind === 'hotel' ? 'border-primary/50 bg-primary/15 text-foreground' : 'border-border bg-secondary text-muted-foreground'
              }`}
            >
              <BedDouble className="w-3.5 h-3.5" /> Hotel
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              placeholder={kind === 'flight' ? 'Da (es. Palermo)' : 'Città di partenza'}
              className="min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
            />
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="A (es. Roma)"
              className="min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
            />
            <label className="text-[0.6rem] text-muted-foreground">
              Partenza
              <input
                type="date"
                value={departDate}
                onChange={(e) => setDepartDate(e.target.value)}
                className="mt-1 w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground outline-none focus:border-primary/50"
              />
            </label>
            <label className="text-[0.6rem] text-muted-foreground">
              {kind === 'flight' ? 'Ritorno' : 'Check-out'}
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="mt-1 w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground outline-none focus:border-primary/50"
              />
            </label>
          </div>
          <input
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value.replace(/[^0-9]/g, ''))}
            inputMode="numeric"
            placeholder="Soglia di avviso in € (facoltativa)"
            className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note (facoltative)"
            className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
          />
          {formError && <div className="text-[0.65rem] text-destructive">{formError}</div>}
          <button
            onClick={handleAdd}
            className="w-full min-h-[44px] rounded-lg bg-primary text-[0.7rem] font-semibold text-primary-foreground hover:opacity-90 active:scale-95 transition-all"
          >
            Salva nella watchlist
          </button>
        </div>
      )}

      {trips.length === 0 && !showForm && (
        <div className="bg-card border border-border rounded-[14px] p-3.5 text-[0.65rem] text-muted-foreground">
          Nessun viaggio salvato. Aggiungi un volo o un hotel da tenere d'occhio: Flight e Hotel Agent ti
          avviseranno quando il prezzo verificato scende sotto la soglia. I prezzi li verifica Thalia, non
          vengono mai inventati.
        </div>
      )}

      {trips.length > 0 && (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
          {trips.map((trip) => (
            <TripCard
              key={trip.id}
              trip={trip}
              recording={recordingId === trip.id}
              recordError={recordingId === trip.id ? recordError : null}
              copied={copiedFor === trip.id}
              onAsk={() => void handleAskThalia(trip)}
              onToggleRecord={() => {
                setRecordingId((id) => (id === trip.id ? null : trip.id));
                setRecordError(null);
              }}
              onRecord={(price, checkedAt, source) => {
                const error = validateVerifiedPrice({ price, checkedAt, source });
                if (error) {
                  setRecordError(error);
                  return;
                }
                setTrips((prev) =>
                  prev.map((t) => (t.id === trip.id ? recordVerifiedPrice(t, { price, checkedAt, source }) : t)),
                );
                setRecordingId(null);
                setRecordError(null);
              }}
              onRemove={() => setTrips((prev) => removeWatchedTrip(prev, trip.id))}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const TripCard = ({
  trip,
  recording,
  recordError,
  copied,
  onAsk,
  onToggleRecord,
  onRecord,
  onRemove,
}: {
  trip: WatchedTrip;
  recording: boolean;
  recordError: string | null;
  copied: boolean;
  onAsk: () => void;
  onToggleRecord: () => void;
  onRecord: (price: number, checkedAt: string, source: string) => void;
  onRemove: () => void;
}) => {
  const [price, setPrice] = useState('');
  const [checkedAt, setCheckedAt] = useState('');
  const [source, setSource] = useState('');
  const alert = isAlert(trip);
  const due = dueForCheck(trip);
  const verified = trip.lastCheckedPrice !== undefined;

  return (
    <div
      className={`bg-card border rounded-[14px] p-3.5 min-w-0 ${
        alert ? 'border-accent/60' : 'border-border'
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 rounded-[10px] bg-primary/20 flex items-center justify-center shrink-0">
            {trip.kind === 'flight' ? (
              <Plane className="w-4 h-4 text-primary" />
            ) : (
              <BedDouble className="w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-syne text-[0.75rem] font-semibold truncate">
              {trip.origin} → {trip.destination}
            </div>
            <div className="text-[0.6rem] text-muted-foreground">
              {trip.kind === 'flight' ? 'Volo' : 'Hotel'} ·{' '}
              {trip.returnDate
                ? `${formatShortDate(trip.departDate)} – ${formatShortDate(trip.returnDate)}`
                : formatShortDate(trip.departDate)}
            </div>
          </div>
        </div>
        <button
          onClick={onRemove}
          aria-label="Rimuovi viaggio"
          className="shrink-0 w-9 h-9 min-h-[44px] rounded-lg border border-border bg-secondary text-muted-foreground hover:text-destructive hover:border-destructive/40 active:scale-95 transition-all flex items-center justify-center"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {trip.targetPrice !== undefined && (
        <div className="text-[0.6rem] text-muted-foreground mb-1">Soglia di avviso: {eur(trip.targetPrice)}</div>
      )}
      {trip.notes && <div className="text-[0.6rem] text-muted-foreground mb-1 break-words">{trip.notes}</div>}

      {verified ? (
        <div className="text-[0.65rem] mb-1.5">
          <span className="font-semibold text-foreground">Ultimo prezzo verificato: {eur(trip.lastCheckedPrice!)}</span>
          <span className="text-muted-foreground">
            {' '}
            · {formatShortDate(trip.lastCheckedAt!)} · {trip.lastCheckedSource}
          </span>
        </div>
      ) : (
        <div className="text-[0.65rem] text-muted-foreground mb-1.5">Prezzo: mai verificato</div>
      )}

      {alert && (
        <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold text-accent mb-1.5">
          <Bell className="w-3.5 h-3.5" /> Sotto la soglia! Prezzo verificato {eur(trip.lastCheckedPrice!)} ≤{' '}
          {eur(trip.targetPrice!)}
        </div>
      )}
      {!alert && verified && due && (
        <div className="text-[0.6rem] text-muted-foreground mb-1.5">
          Ultima verifica di più di 3 giorni fa — chiedi a Thalia di ricontrollare.
        </div>
      )}

      <div className="flex flex-col gap-1.5 mt-2">
        <button
          onClick={onAsk}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-primary/40 bg-primary/10 text-[0.65rem] font-semibold text-foreground hover:border-primary/60 active:scale-95 transition-all flex items-center justify-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          {copied ? 'Messaggio copiato — incollalo in chat' : 'Chiedi a Thalia di controllare i prezzi'}
        </button>
        <button
          onClick={onToggleRecord}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-border bg-secondary text-[0.65rem] font-semibold text-foreground hover:border-primary/40 active:scale-95 transition-all"
        >
          {recording ? 'Chiudi' : 'Registra prezzo verificato'}
        </button>
      </div>

      {recording && (
        <div className="mt-2 space-y-2 border-t border-border pt-2.5">
          <div className="text-[0.6rem] text-muted-foreground leading-snug">
            Registra solo il prezzo che Thalia ha verificato col browser. Prezzo, data e fonte sono obbligatori:
            senza uno di essi non si registra nulla.
          </div>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))}
            inputMode="numeric"
            placeholder="Prezzo verificato in €"
            className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
          />
          <label className="block text-[0.6rem] text-muted-foreground">
            Data della verifica
            <input
              type="date"
              value={checkedAt}
              onChange={(e) => setCheckedAt(e.target.value)}
              className="mt-1 w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground outline-none focus:border-primary/50"
            />
          </label>
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Fonte (es. Google Flights)"
            className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-secondary text-[0.7rem] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50"
          />
          {recordError && <div className="text-[0.65rem] text-destructive">{recordError}</div>}
          <button
            onClick={() => onRecord(Number(price), checkedAt, source)}
            className="w-full min-h-[44px] rounded-lg bg-primary text-[0.7rem] font-semibold text-primary-foreground hover:opacity-90 active:scale-95 transition-all"
          >
            Registra
          </button>
        </div>
      )}
    </div>
  );
};

export default WatchlistPanel;
