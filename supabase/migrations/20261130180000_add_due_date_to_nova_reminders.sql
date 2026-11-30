-- Scadenza vera per i promemoria (punto 4 batch "migliora tutto").
--
-- ATTENZIONE — APPLICARE A MANO: la sync GitHub NON applica le migration da
-- sola (in passato le ha applicate l'AI di Lovable). Applicare questa
-- migration dalla dashboard Supabase (SQL Editor) oppure da Lovable, PRIMA
-- che la scadenza diventi persistente lato DB.
--
-- Fino ad allora l'app funziona lo stesso: la scadenza è salvata in
-- localStorage (chiave nova_reminder_due_<id>) e la scrittura su Supabase
-- riprova senza la colonna (vedi src/hooks/useReminders.ts). Dopo
-- l'applicazione, le scadenze già in localStorage vengono lette dal DB
-- (il fallback ha priorità solo se la colonna è vuota) e il fallback locale
-- viene ripulito alla lettura.
ALTER TABLE public.nova_reminders
  ADD COLUMN IF NOT EXISTS due_date TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP WITH TIME ZONE;
