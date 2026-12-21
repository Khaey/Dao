'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from './supabase-browser';

const projectTitles = new Map<string, string>();

/** Titre du chantier ouvert (dernière version : le titre vit dans `project_versions`). Mis en cache pour le menu et le fil d'Ariane. */
export function useProjectTitle(id: string) {
  const [title, setTitle] = useState<string>(projectTitles.get(id) ?? '');
  useEffect(() => {
    if (!id) { setTitle(''); return; }
    const known = projectTitles.get(id);
    if (known) { setTitle(known); return; }
    let active = true;
    void supabaseBrowser().from('project_versions').select('title').eq('project_id', id).order('version_no', { ascending: false }).limit(1).maybeSingle().then(({ data }) => {
      const value = (data as { title?: string | null } | null)?.title?.trim();
      if (value) projectTitles.set(id, value);
      if (active) setTitle(value || '');
    });
    return () => { active = false; };
  }, [id]);
  return title;
}
