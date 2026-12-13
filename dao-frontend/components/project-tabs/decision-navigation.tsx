'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Count = { projectId: string; count: number | null };
type NavigationState = { value: Count | null; publish: (value: Count) => void; clear: (projectId: string) => void };
const DecisionNavigationContext = createContext<NavigationState | null>(null);

export function DecisionNavigationProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<Count | null>(null);
  const publish = useCallback((next: Count) => setValue(previous => previous?.projectId === next.projectId && previous.count === next.count ? previous : next), []);
  const clear = useCallback((projectId: string) => setValue(previous => previous?.projectId === projectId ? null : previous), []);
  const state = useMemo(() => ({ value, publish, clear }), [value, publish, clear]);
  return <DecisionNavigationContext.Provider value={state}>{children}</DecisionNavigationContext.Provider>;
}

export function DecisionNavigationPublisher({ projectId, count }: Count) {
  const context = useContext(DecisionNavigationContext);
  const publish = context?.publish;
  const clear = context?.clear;
  useEffect(() => {
    publish?.({ projectId, count });
    return () => clear?.(projectId);
  }, [projectId, count, publish, clear]);
  return null;
}

export function useDecisionNavigationCount(projectId: string): number | null {
  const value = useContext(DecisionNavigationContext)?.value;
  return value?.projectId === projectId ? value.count : null;
}
