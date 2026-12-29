// #1088 — Fournisseur / Loueur : son dossier, lu et écrit par des fonctions qui revérifient le compte à chaque appel.
import { supabaseBrowser } from './supabase-browser';

export const SUPPLIER_ACTIVITIES = [{ id: 'sale', label: 'Vente' }, { id: 'rent', label: 'Location' }] as const;
export type SupplierActivity = typeof SUPPLIER_ACTIVITIES[number]['id'];
export type Zone = { id: string; name: string };
export type SupplierDepot = { id: string; name: string; address: string | null; sells: boolean; rents: boolean; zones: Zone[] };
export type SupplierProfile = { businessName: string; sells: boolean; rents: boolean; depots: SupplierDepot[] };

const problems: Record<string, string> = {
  supplier_activities: 'Cochez au moins une activité : vente ou location.', supplier_name: 'Écrivez le nom du magasin.',
  supplier_depot: 'Écrivez le nom du dépôt.', supplier_zones: 'Choisissez au moins un gouvernorat.', supplier_limit: 'Vous avez atteint le nombre maximal de dépôts.',
};
export async function runSupplier<T>(name: string, input: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc(name, input);
  if (error) throw new Error(problems[error.hint ?? ''] ?? 'Action impossible. Actualisez la page puis réessayez.');
  return data as T;
}
/** Une lecture impossible laisse simplement la carte cachée : l'inscription des autres comptes n'en dépend jamais. */
export async function readSupplierOpen(): Promise<boolean> {
  try { const { data } = await supabaseBrowser().rpc('supplier_open_v1'); return data === true; } catch { return false; }
}
export const readSupplier = () => runSupplier<SupplierProfile>('my_supplier_profile_v1');
export const saveSupplier = (businessName: string, activities: SupplierActivity[]) => runSupplier<SupplierProfile>('update_my_supplier_profile_v1', { p_business_name: businessName, p_activities: activities });
export const saveDepot = (input: { id?: string; name?: string; address?: string; activities?: SupplierActivity[]; zones?: string[]; closed?: true }) => runSupplier<SupplierProfile>('my_supplier_depot_v1', { p_input: input });
export const activitiesOf = (item: { sells: boolean; rents: boolean }): SupplierActivity[] => [...(item.sells ? ['sale' as const] : []), ...(item.rents ? ['rent' as const] : [])];
export const activitiesLabel = (item: { sells: boolean; rents: boolean }) => item.sells && item.rents ? 'Vente et location' : item.sells ? 'Vente' : 'Location';
export async function readZones(): Promise<Zone[]> {
  const { data, error } = await supabaseBrowser().from('governorates').select('id,name_fr').order('name_fr');
  if (error) throw new Error('La liste des gouvernorats est momentanément indisponible.');
  return (data ?? []).map((row: { id: string; name_fr: string }) => ({ id: row.id, name: row.name_fr }));
}
