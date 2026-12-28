import type { SupabaseClient } from '@supabase/supabase-js';
import { isDaoStaff, type AppRole } from './roles';

/** Au-delà, l'adresse de la requête deviendrait trop longue : la base trie seule. */
const MAX_IDS = 100;
type Membership = { project_id: string; participation_role: string };

/**
 * Chantiers dont le compte est titulaire ou membre accepté. Sans cette liste, la base vérifie les droits sur les
 * chantiers de tout le monde avant d'en rendre quelques-uns (#1001). Ce n'est pas une protection : les droits
 * restent décidés par la base. `ids` vaut null quand il ne faut pas restreindre (liste trop longue).
 */
export async function readMyProjects(db: SupabaseClient, userId: string, signal?: AbortSignal): Promise<{ memberships: Membership[]; ids: string[] | null; failed: boolean }> {
  const members = db.from('project_members').select('project_id,participation_role').eq('user_id', userId).eq('status', 'accepted');
  const owned = db.from('projects').select('id').eq('client_id', userId);
  const [memberships, projects] = await Promise.all(signal ? [members.abortSignal(signal), owned.abortSignal(signal)] : [members, owned]);
  const rows = (memberships.data ?? []) as Membership[];
  // Base trop lente : ne pas enchaîner sur la lecture complète, bien plus lourde.
  if (memberships.error || projects.error) return { memberships: rows, ids: [], failed: true };
  const ids = [...new Set([...rows.map(row => row.project_id), ...(projects.data ?? []).map(row => row.id as string)])];
  return { memberships: rows, ids: ids.length > MAX_IDS ? null : ids, failed: false };
}

/** Le Gestionnaire et l'Admin voient tous les chantiers : leur lecture n'est jamais restreinte. */
export const projectScope = (roles: AppRole[], ids: string[] | null) => isDaoStaff(roles) ? null : ids;
