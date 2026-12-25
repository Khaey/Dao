'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ProjectTab } from '../../../dao-backend/src/project-journey/navigation';

type Count = { projectId: string; count: number | null; closed: readonly ProjectTab[] };
const NONE_CLOSED: readonly ProjectTab[] = [];
type NavigationState = { value: Count | null; publish: (value: Count) => void; clear: (projectId: string) => void };
const DecisionNavigationContext = createContext<NavigationState | null>(null);

export function DecisionNavigationProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<Count | null>(null);
  const publish = useCallback((next: Count) => setValue(previous => previous?.projectId === next.projectId && previous.count === next.count && previous.closed === next.closed ? previous : next), []);
  const clear = useCallback((projectId: string) => setValue(previous => previous?.projectId === projectId ? null : previous), []);
  const state = useMemo(() => ({ value, publish, clear }), [value, publish, clear]);
  return <DecisionNavigationContext.Provider value={state}>{children}</DecisionNavigationContext.Provider>;
}

export function DecisionNavigationPublisher({ projectId, count, closed }: Count) {
  const context = useContext(DecisionNavigationContext);
  const publish = context?.publish;
  const clear = context?.clear;
  useEffect(() => {
    publish?.({ projectId, count, closed });
    return () => clear?.(projectId);
  }, [projectId, count, closed, publish, clear]);
  return null;
}

export function useDecisionNavigationCount(projectId: string): number | null {
  const value = useContext(DecisionNavigationContext)?.value;
  return value?.projectId === projectId ? value.count : null;
}

/** Entrées du chantier ouvert que la base refuse au compte connecté : le menu ne les propose pas. */
export function useClosedProjectTabs(projectId: string): readonly ProjectTab[] {
  const value = useContext(DecisionNavigationContext)?.value;
  return value?.projectId === projectId ? value.closed : NONE_CLOSED;
}
