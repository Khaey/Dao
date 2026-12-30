import { createClient } from '@supabase/supabase-js';

let started = false;
/** Rappels avant la fin d'une assurance, une échéance de paiement et la fin d'un abonnement ou d'une invitation, et rappel d'une réponse attendue : la base choisit qui prévenir, une seule fois. */
export function startReminderWorker() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.DAO_SUPABASE_SECRET_KEY;
  if (started || !url || !key) return;
  started = true;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const tick = async () => {
    for (const name of ['send_insurance_reminders', 'send_payment_reminders', 'send_subscription_reminders', 'send_invitation_reminders', 'send_answer_reminders']) {
      try { const { error } = await db.rpc(name); if (error) throw error; }
      catch { console.error(`DAO ${name}: unavailable`); }
    }
  };
  setInterval(() => { void tick(); }, 3_600_000).unref();
  void tick();
}
