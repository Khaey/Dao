'use client';
// Synthèse du chantier (#619) : lecture seule de project_today_v1 et schedule_delays_v1, partagée entre le bandeau et les sections.
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import type { DelaysSnapshot } from '../execution-native/ScheduleDelays';
import { shownPercent, type ProjectToday } from '../../../dao-backend/src/project-journey/today';

export type ProjectTodayState = { ready: boolean; error: boolean; refused: boolean; data: ProjectToday | null; delays: DelaysSnapshot | null };

const shown = (today: ProjectToday | null): ProjectToday | null => today && ({ ...today, global_percent: shownPercent(today.global_percent, today.lots) });

export function useProjectToday(projectId: string): ProjectTodayState {
  const [state, setState] = useState<ProjectTodayState>({ ready: false, error: false, refused: false, data: null, delays: null });
  useEffect(() => {
    let live = true;
    setState({ ready: false, error: false, refused: false, data: null, delays: null });
    const supabase = supabaseBrowser();
    // Retards : lecture facultative, un échec laisse « Retard maximal » à « — ».
    const delaysRead = supabase.rpc('schedule_delays_v1', { p_project_id: projectId }).then(({ data, error }) => (error ? null : (data as DelaysSnapshot)), () => null);
    supabase.rpc('project_today_v1', { p_project_id: projectId }).then(async ({ data, error }) => {
      const delays = await delaysRead;
      if (live) setState({ ready: true, error: Boolean(error), refused: error?.code === '42501', data: error ? null : shown(data as ProjectToday | null), delays });
    }, () => { if (live) setState({ ready: true, error: true, refused: false, data: null, delays: null }); });
    return () => { live = false; };
  }, [projectId]);
  return state;
}
