// Paramètres de chaque profil : ce que chacun règle une fois. Une préférence remplit d'avance ; elle ne s'engage jamais à sa place.
import { supabaseBrowser } from './supabase-browser';

export type AccountPreferences = {
  controller: 'me' | 'architect' | 'dao'; daoOffice: boolean; contract: boolean; receptionRule: 'none' | 'agreement' | 'signed'; hideAmounts: boolean;
  account: { holder: string; rib: string } | null; priceTax: 'ht' | 'ttc' | null; quoteDays: 15 | 30 | 60 | null;
  acceptsMissions: boolean; visitMillimes: string | null;
};
export type PreferenceChange = Partial<Omit<AccountPreferences, 'daoOffice' | 'visitMillimes'> & { visitMillimes: number | null }>;

export async function readPreferences(): Promise<AccountPreferences> {
  const { data, error } = await supabaseBrowser().rpc('my_account_preferences_v1');
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Vos choix sont indisponibles. Actualisez la page.');
  return data as AccountPreferences;
}
export async function savePreferences(change: PreferenceChange): Promise<AccountPreferences> {
  const { data, error } = await supabaseBrowser().rpc('update_my_account_preferences_v1', { p_input: change });
  if (error || !data) throw new Error(error?.hint === 'preference_account' ? 'Vérifiez le nom et le RIB.' : 'Modification non enregistrée. Réessayez.');
  return data as AccountPreferences;
}
/** Pour remplir un formulaire : une lecture impossible laisse simplement le formulaire vide. */
export const preferencesOrNull = () => readPreferences().catch(() => null);
