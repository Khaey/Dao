'use client';

import { useEffect, useState } from 'react';
import { readNativeExecutionPlan } from '../execution-native/read-native-plan';

/** Un lien de suivi n’est proposé que pour un lot attribué et lisible dans le suivi existant. */
export function useReadableJournalLots(projectId: string, enabled: boolean) {
  const [lots, setLots] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let active = true;
    setLots(new Set());
    if (enabled) void readNativeExecutionPlan(projectId).then(plan => {
      if (active) setLots(new Set(plan.lots.filter(lot => lot.award && lot.permissions.canRead).map(lot => lot.requestId)));
    }).catch(() => { /* Aucun lien plutôt qu’un accès non vérifié. */ });
    return () => { active = false; };
  }, [projectId, enabled]);
  return lots;
}
