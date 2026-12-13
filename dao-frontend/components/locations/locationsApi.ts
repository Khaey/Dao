'use client';

// #619 S1 — Client de l'API des emplacements du chantier (axe « Où » facultatif).
// Toutes les règles (droits, verrous, chemins) sont vérifiées par la base ; l'axe spatial n'étend aucun droit.
import { useCallback, useEffect, useState } from 'react';
import { workItemsApi, workItemKey, WorkItemsError } from '../work-items/workItemsApi';

export type LocationNode = {
  id: string; parentId: string | null; depth: number; name: string; ordinal: number; status: 'active' | 'retired'; revision: number;
  childCount?: number; itemCount?: number; subtreeItemCount?: number; pathNames?: string[]; pathIds?: string[];
};
export type LocationsView = {
  projectId: string; canEdit: boolean; canAssign: boolean;
  levels: Array<{ depth: number; label: string; custom: boolean; revision: number }>;
  totals: { locations: number; items: number; locatedItems: number };
  parent: LocationNode | null; children: LocationNode[]; matches: LocationNode[] | null;
};

export const locationCommand = (body: Record<string, unknown>) =>
  workItemsApi<{ createdIds?: string[]; affected?: number }>('/api/projects/locations', { idempotencyKey: workItemKey('loc-' + String(body.action)), ...body });

/** Un niveau de l'arbre (racines si `parentId` est nul) ; recharge après chaque commande. */
export function useProjectLocations(projectId: string, parentId: string | null, enabled = true) {
  const [view, setView] = useState<LocationsView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>('loading');
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const params = new URLSearchParams({ project_id: projectId });
      if (parentId) params.set('parent_id', parentId);
      setView(await workItemsApi<LocationsView>(`/api/projects/locations?${params}`)); setState('ready'); setError('');
    } catch (e: any) {
      if (e instanceof WorkItemsError && (e.status === 403 || e.status === 401)) setState('forbidden');
      else { setState('error'); setError(e?.message ?? 'Emplacements indisponibles.'); }
    }
  }, [projectId, parentId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { view, state, error, reload };
}

export const searchLocations = (projectId: string, q: string) =>
  workItemsApi<LocationsView>(`/api/projects/locations?${new URLSearchParams({ project_id: projectId, q })}`).then(v => v.matches ?? []);
