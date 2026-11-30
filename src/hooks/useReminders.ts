import { useState, useCallback, useEffect } from 'react';
import { Reminder } from '@/lib/types';
import { supabase } from '@/integrations/supabase/client';
import {
  loadCompletedAtFallback,
  loadDueDateFallback,
  removeCompletedAtFallback,
  removeDueDateFallback,
  saveCompletedAtFallback,
  saveDueDateFallback,
} from '@/lib/reminders';

export function useReminders(profileName?: string) {
  const [reminders, setReminders] = useState<Reminder[]>([]);

  useEffect(() => {
    if (!profileName) return;
    const load = async () => {
      const { data } = await supabase
        .from('nova_reminders')
        .select('*')
        .eq('profile_name', profileName)
        .order('created_at', { ascending: false });
      if (data) {
        setReminders(data.map(r => {
          // La colonna due_date esiste solo dopo la migration 20261130180000:
          // se è vuota/assente, la scadenza vive nel fallback localStorage.
          const dbDue = (r as { due_date?: string | null }).due_date ?? null;
          const dueDate = dbDue ?? loadDueDateFallback(r.id);
          // Se il DB ora ce l'ha, il fallback locale è superato: ripuliscilo.
          if (dbDue) removeDueDateFallback(r.id);
          // Stesso schema per completed_at (quando il promemoria è stato
          // completato): colonna solo dopo la migration, altrimenti fallback.
          const dbCompleted = (r as { completed_at?: string | null }).completed_at ?? null;
          const completedAt = dbCompleted ?? loadCompletedAtFallback(r.id);
          if (dbCompleted) removeCompletedAtFallback(r.id);
          return {
            id: r.id, text: r.text, done: r.done, dueDate, completedAt,
            createdAt: new Date(r.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }),
          };
        }));
      }
    };
    load();
  }, [profileName]);

  const add = useCallback(async (text: string, dueDate?: string | null) => {
    const id = crypto.randomUUID();
    const createdAt = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const due = dueDate ?? null;
    setReminders(prev => [{ id, text, done: false, dueDate: due, createdAt }, ...prev]);
    if (!profileName) return;
    // Prima prova: insert con due_date. Se la colonna non esiste ancora sul
    // DB (migration non applicata), PostgREST rifiuta l'insert: si riprova
    // senza la colonna e la scadenza resta nel fallback localStorage, così
    // il promemoria viene comunque salvato e la scadenza funziona in-app.
    const { error } = await supabase
      .from('nova_reminders')
      .insert({ id, profile_name: profileName, text, done: false, due_date: due });
    if (error) {
      const { error: retryError } = await supabase
        .from('nova_reminders')
        .insert({ id, profile_name: profileName, text, done: false });
      if (!retryError && due) saveDueDateFallback(id, due);
    } else if (due) {
      // Insert riuscito con colonna: niente fallback da tenere.
      removeDueDateFallback(id);
    }
  }, [profileName]);

  const toggleDone = useCallback(async (id: string) => {
    // Il momento del completamento serve al diario ("cosa hai completato
    // oggi"): quando si segna fatto si registra l'ora, quando si riapre
    // si cancella. Stesso schema del fallback due_date: prova a scrivere
    // completed_at sul DB (colonna solo dopo la migration 20261130180000),
    // se il DB la rifiuta il valore vive in localStorage.
    const nowIso = new Date().toISOString();
    setReminders(prev => prev.map(r => {
      if (r.id !== id) return r;
      const done = !r.done;
      return { ...r, done, completedAt: done ? nowIso : null };
    }));
    if (profileName) {
      const r = reminders.find(rem => rem.id === id);
      if (r) {
        const done = !r.done;
        const completedAt = done ? nowIso : null;
        const { error } = await supabase
          .from('nova_reminders')
          .update({ done, completed_at: completedAt })
          .eq('id', id);
        if (error) {
          // Colonna assente (migration non applicata): l'update intero è
          // fallito. Riprova con il solo flag done e tieni completedAt
          // nel fallback localStorage.
          await supabase.from('nova_reminders').update({ done }).eq('id', id);
          saveCompletedAtFallback(id, completedAt);
        } else {
          // Colonna presente: il DB ha il valore, niente fallback.
          removeCompletedAtFallback(id);
        }
      }
    } else {
      // Senza profilo (ospite): solo fallback locale.
      const r = reminders.find(rem => rem.id === id);
      if (r) saveCompletedAtFallback(id, !r.done ? nowIso : null);
    }
  }, [profileName, reminders]);

  const remove = useCallback(async (id: string) => {
    setReminders(prev => prev.filter(r => r.id !== id));
    removeDueDateFallback(id);
    removeCompletedAtFallback(id);
    if (profileName) {
      await supabase.from('nova_reminders').delete().eq('id', id);
    }
  }, [profileName]);

  return { reminders, add, toggleDone, remove };
}
