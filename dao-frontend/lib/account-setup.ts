import { timedFetch } from './timed-fetch';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AppRole } from './roles';
import type { EngineeringActivity } from './engineering-work';
import type { SupplierActivity } from './supplier';

// Quand l'adresse e-mail doit être confirmée, l'inscription ne donne pas de session : les réponses du
// formulaire voyagent avec le compte Auth et l'espace est créé à la première connexion (#848 T4).
// Le serveur garde le dernier mot : /api/profile n'accepte que client, contractor, engineering ou supplier et ne change jamais un compte existant.
export type SignUpAnswers = { display_name: string; account_type: 'client' | 'contractor' | 'engineering' | 'supplier'; business_name: string | null; phone_e164: string | null; activities?: EngineeringActivity[] | SupplierActivity[] };

export async function ensureAccount(supabase: SupabaseClient, user: User, accessToken: string): Promise<AppRole[]> {
  const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', user.id);
  const roles = (data ?? []).map(row => row.role as AppRole);
  const answers = user.user_metadata as Partial<SignUpAnswers>;
  if (error || roles.length || !answers.account_type || !['client', 'contractor', 'engineering', 'supplier'].includes(answers.account_type)) return roles;
  const create = (phone: string | null) => timedFetch('/api/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: JSON.stringify({ display_name: answers.display_name, phone_e164: phone, account_type: answers.account_type, business_name: answers.business_name ?? null, activities: answers.activities }),
  });
  let response = await create(answers.phone_e164 ?? null);
  // Un téléphone facultatif mal saisi ne doit pas bloquer un compte déjà confirmé.
  if (!response.ok && answers.phone_e164) response = await create(null);
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Impossible de finaliser la création du compte.');
  return [answers.account_type];
}

export function signUpErrorMessage(error: { code?: string; status?: number; message?: string }) {
  const code = error.code ?? '';
  if (code === 'user_already_exists' || code === 'email_exists') return 'Un compte existe déjà avec cette adresse. Connectez-vous.';
  if (code === 'weak_password') return 'Ce mot de passe est trop simple ou déjà connu publiquement. Choisissez-en un autre.';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'Cette adresse e-mail n’est pas valable.';
  if (code === 'signup_disabled' || code === 'email_provider_disabled') return 'Les inscriptions sont fermées pour le moment.';
  if (code.startsWith('over_') || error.status === 429) return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
  return 'L’inscription a échoué. Vérifiez vos informations et votre réseau, puis réessayez.';
}
