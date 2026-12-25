'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { foldedProjectTabs, type ProjectTab } from '../../../dao-backend/src/project-journey/navigation';

type Count = { projectId: string; count: number | null; closed: readonly ProjectTab[]; folded: readonly ProjectTab[] };
const NONE_CLOSED: readonly ProjectTab[] = [];
/** Chantier en cours de lecture : le menu simple, complété dès que l'état est connu. */
const FOLDED_WHILE_LOADING = foldedProjectTabs({ started: false, pendingDecisions: false, submitted: false });
/** Dernier menu connu de chaque chantier : en y revenant, les entrées ne bougent pas pendant la lecture. */
const lastFolded = new Map<string, readonly ProjectTab[]>();
type NavigationState = { value: Count | null; publish: (value: Count) => void; clear: (projectId: string) => void };
const DecisionNavigationContext = createContext<NavigationState | null>(null);

export function DecisionNavigationProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<Count | null>(null);
  const publish = useCallback((next: Count) => setValue(previous => previous?.projectId === next.projectId && previous.count === next.count && previous.closed === next.closed && previous.folded.join() === next.folded.join() ? previous : next), []);
  const clear = useCallback((projectId: string) => setValue(previous => previous?.projectId === projectId ? null : previous), []);
  const state = useMemo(() => ({ value, publish, clear }), [value, publish, clear]);
  return <DecisionNavigationContext.Provider value={state}>{children}</DecisionNavigationContext.Provider>;
}

export function DecisionNavigationPublisher({ projectId, count, closed, folded }: Count) {
  const context = useContext(DecisionNavigationContext);
  const publish = context?.publish;
  const clear = context?.clear;
  const foldedKey = folded.join();
  useEffect(() => {
    lastFolded.set(projectId, folded);
    publish?.({ projectId, count, closed, folded });
    return () => clear?.(projectId);
  }, [projectId, count, closed, foldedKey, publish, clear]);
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

/** Entrées sans utilité pour l'instant : rangées dans « Plus », jamais retirées. */
export function useFoldedProjectTabs(projectId: string): readonly ProjectTab[] {
  const value = useContext(DecisionNavigationContext)?.value;
  return value?.projectId === projectId ? value.folded : lastFolded.get(projectId) ?? FOLDED_WHILE_LOADING;
}
