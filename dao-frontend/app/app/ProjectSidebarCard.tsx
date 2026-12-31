'use client';

import { shownPercent } from '../../../dao-backend/src/project-journey/today';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { useProjectTitle } from '../../lib/use-project-title';
import { defaultProjectPhoto } from '../../../dao-backend/src/project-journey/hero';

const CHANTIER_PATH = /^\/app\/projects\/([0-9a-f-]{36})$/i;

/** Maquette 5 : carte du chantier ouvert au bas du menu (photo par défaut du type, nom, avancement global réel). Une donnée indisponible ne doit pas être présentée comme 0 %. */
export default function ProjectSidebarCard({ pathname }: { pathname: string }) {
  const id = CHANTIER_PATH.exec(pathname)?.[1] ?? '';
  const title = useProjectTitle(id);
  const [type, setType] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  useEffect(() => {
    if (!id) return;
    let active = true;
    const supabase = supabaseBrowser();
    void supabase.from('project_versions').select('project_type').eq('project_id', id).order('version_no', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (active) setType((data as { project_type?: string | null } | null)?.project_type ?? null); });
    void Promise.resolve(supabase.rpc('project_today_v1', { p_project_id: id })).then(({ data, error }) => {
      const d = data as { global_percent?: number | null; lots_total?: number | null; lots?: { percent: number }[] } | null;
      if (active) setPercent(!error && d && typeof d.global_percent === 'number' && (d.lots_total ?? 0) > 0 ? shownPercent(d.global_percent, d.lots ?? []) : null);
    }).catch(() => { if (active) setPercent(null); });
    return () => { active = false; };
  }, [id]);
  if (!id) return null;
  return <div data-testid="sidebar-project-card" className="mt-3 shrink-0 overflow-hidden rounded-2xl border border-deck-line bg-white">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={defaultProjectPhoto(type)} alt="" className="h-[clamp(3rem,15dvh,110px)] w-full object-cover" />
    <div className="space-y-2 p-3">
      <p title={title || undefined} className="line-clamp-2 break-words text-[15px] font-bold text-ink">{title || 'Ce chantier'}</p>
      <div>
        <div className="flex items-center justify-between gap-2 text-xs text-[#5E584F]"><span>Avancement global</span><b className="shrink-0 text-ink">{percent === null ? '—' : `${percent} %`}</b></div>
        <div role="progressbar" aria-label="Avancement global" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-valuetext={percent === null ? 'Non disponible' : undefined} className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#EADFD2]">
          {percent !== null && <i className="block h-full rounded-full bg-vif" style={{ width: `${percent}%` }} />}
        </div>
      </div>
    </div>
  </div>;
}
