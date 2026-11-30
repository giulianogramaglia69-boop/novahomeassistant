// Modale "Crea bot" (Einstein) di Nova Home Hub.
//
// Apre dal chip "＋ Crea bot" della BotBar. Form fisso Name / What you can
// do / What you can't do (+ divisione), come la spec di Einstein.
// Alla conferma: validateSpec (errori in italiano) → createBot → salvataggio
// in localStorage (customBots.ts) → il bot appare subito in barra, menu @ e
// router (il chart aggiornato risale a Index via onCreated).
//
// Scelte documentate:
// - Tool dei bot creati via form: ['remember', 'add_note', 'plan'].
//   NIENTE accesso al ponte di default (né lettura né scrittura): un bot
//   che tocca i dispositivi va creato con una scheda esplicita, non dal form.
// - Divisioni create via form: restano SENZA chief dedicato (chiefId
//   'thalia', parlano con Thalia). La divisione 'core' di Einstein non è
//   selezionabile.
// - Le parole chiave, se lasciate vuote, si ricavano dal nome (senza le
//   parole generiche 'bot'/'agent'/'agente').

import { useState } from 'react';
import { X } from 'lucide-react';
import {
  addDivisionToChart,
  slugify,
  type Division,
  type OrgChart,
} from '@/lib/agents/orgChart';
import { createBot, type BotSpec } from '@/lib/agents/einstein';
import { saveCustomBot } from '@/lib/agents/customBots';

/** Tool concessi ai bot creati via form: niente ponte, niente prenotazioni. */
export const DEFAULT_CUSTOM_BOT_TOOLS: string[] = [
  'remember',
  'add_note',
  'plan',
];

const NEW_DIVISION_VALUE = '__new__';

interface Props {
  orgChart: OrgChart;
  onClose: () => void;
  /** Chart aggiornato (con il nuovo bot, e la nuova divisione se creata). */
  onCreated: (nextChart: OrgChart) => void;
}

/** Righe non vuote di una textarea (una voce per riga). */
function parseLines(text: string): string[] {
  return text
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean);
}

export default function CreateBotModal({ orgChart, onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [canDo, setCanDo] = useState('');
  const [cantDo, setCantDo] = useState('');
  const [keywords, setKeywords] = useState('');
  const [divisionId, setDivisionId] = useState(
    orgChart.divisions.find((d) => d.id !== 'core')?.id ?? '',
  );
  const [newDivisionName, setNewDivisionName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  // Divisioni selezionabili: tutte tranne 'core' (divisione interna di Einstein).
  const divisions = orgChart.divisions.filter((d) => d.id !== 'core');

  const handleSubmit = () => {
    const errs: string[] = [];
    let workingChart = orgChart;
    let newDivision: Division | undefined;

    if (divisionId === NEW_DIVISION_VALUE) {
      const divName = newDivisionName.trim();
      if (!divName) {
        errs.push('Il nome della nuova divisione non può essere vuoto.');
      } else if (orgChart.divisions.some((d) => d.id === slugify(divName))) {
        errs.push(`Esiste già una divisione con nome "${divName}".`);
      } else {
        newDivision = {
          id: slugify(divName),
          name: divName,
          // Senza chief dedicato: la divisione parla con Thalia.
          chiefId: 'thalia',
          botIds: [],
        };
        workingChart = addDivisionToChart(workingChart, newDivision);
      }
    }

    const derivedKeywords = name
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['bot', 'agent', 'agente'].includes(w));
    const spec: BotSpec = {
      name: name.trim(),
      canDo: parseLines(canDo),
      cantDo: parseLines(cantDo),
      divisionId: newDivision ? newDivision.id : divisionId,
      tools: [...DEFAULT_CUSTOM_BOT_TOOLS],
      keywords:
        parseLines(keywords.replace(/,/g, '\n')).length > 0
          ? parseLines(keywords.replace(/,/g, '\n'))
          : derivedKeywords,
    };

    const result = createBot(spec, workingChart);
    if ('errors' in result) {
      setErrors([...errs, ...result.errors]);
      return;
    }
    saveCustomBot(result.bot, newDivision);
    onCreated(result.chart);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hud-card max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl p-4 scrollbar-thin">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-syne text-sm font-bold tracking-wide text-foreground">
            Crea un bot con Einstein
          </h2>
          <button
            type="button"
            aria-label="Chiudi"
            onClick={onClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground active:scale-95"
          >
            <X size={20} />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
          Einstein crea il bot dalla tua specifica. Il bot viene salvato su
          questo dispositivo e appare subito nella barra dei bot, nel menu @ e
          nel router.
        </p>

        {errors.length > 0 && (
          <ul className="mb-3 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
            {errors.map((e) => (
              <li key={e}>• {e}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-foreground">Nome</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Es. Meteo Bot"
              className="hud-card w-full rounded-xl px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-foreground">
              Cosa può fare <span className="font-normal text-muted-foreground">(una voce per riga)</span>
            </span>
            <textarea
              value={canDo}
              onChange={(e) => setCanDo(e.target.value)}
              placeholder={'Es.\nDire il meteo di Agrigento\nRicordare le preferenze meteo'}
              rows={3}
              className="hud-card w-full resize-none rounded-xl px-3 py-2.5 text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-foreground">
              Cosa NON può fare <span className="font-normal text-muted-foreground">(una voce per riga)</span>
            </span>
            <textarea
              value={cantDo}
              onChange={(e) => setCantDo(e.target.value)}
              placeholder={'Es.\nPrenotare viaggi\nAccendere dispositivi'}
              rows={2}
              className="hud-card w-full resize-none rounded-xl px-3 py-2.5 text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-foreground">Divisione</span>
            <select
              value={divisionId}
              onChange={(e) => setDivisionId(e.target.value)}
              className="hud-card w-full rounded-xl bg-background px-3 py-2.5 text-base text-foreground outline-none"
            >
              {divisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
              <option value={NEW_DIVISION_VALUE}>＋ Nuova divisione…</option>
            </select>
          </label>

          {divisionId === NEW_DIVISION_VALUE && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold text-foreground">
                Nome della nuova divisione
              </span>
              <input
                type="text"
                value={newDivisionName}
                onChange={(e) => setNewDivisionName(e.target.value)}
                placeholder="Es. Musica"
                className="hud-card w-full rounded-xl px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
              />
              <span className="text-[11px] leading-relaxed text-muted-foreground">
                Le divisioni create qui restano senza chief dedicato e parlano
                con Thalia.
              </span>
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-foreground">
              Parole chiave <span className="font-normal text-muted-foreground">(facoltativo, separate da virgola — se vuoto, dal nome)</span>
            </span>
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="Es. meteo, pioggia, sole"
              className="hud-card w-full rounded-xl px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>

          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] flex-1 rounded-full border border-border px-4 py-2.5 text-sm font-bold text-muted-foreground transition-all hover:bg-accent hover:text-foreground active:scale-95"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="min-h-[44px] flex-1 rounded-full bg-gradient-to-br from-primary to-accent px-4 py-2.5 text-sm font-bold text-white transition-transform hover:scale-[1.02] active:scale-95"
            >
              Crea bot
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
