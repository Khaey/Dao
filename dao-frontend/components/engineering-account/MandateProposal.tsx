'use client';

import { useState } from 'react';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, ToolButton } from '../ui';
import { answerMandate, siteName, type EngineeringWork, type Mandate } from '../../lib/engineering-work';

/** Mission proposée par un Client : l'architecte accepte ou refuse avant de voir le chantier. */
export default function MandateProposal({ mandate, work, onAnswered, onError }: { mandate: Mandate; work: EngineeringWork; onAnswered: () => void | Promise<void>; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function answer(accept: boolean) {
    setBusy(true); onError('');
    const problem = await answerMandate(mandate.id, accept);
    if (problem) onError(problem); else await onAnswered();
    setBusy(false);
  }
  return <Card id={`engineering-mandate-${mandate.id}`} className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-vif p-4">
    <div className="min-w-0 max-sm:basis-full"><h2 className="break-words font-bold">Nouvelle mission : {siteName(work, mandate.project_id)}</h2>
      <p className="break-words text-[13px] leading-snug text-[#5E584F]">Le Client vous propose : {mandate.responsibility}</p></div>
    <div className="flex gap-2 max-sm:w-full"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void answer(false)}>Refuser</ToolButton><StaffButton type="button" className="max-sm:flex-1" disabled={busy} onClick={() => void answer(true)}>Accepter</StaffButton></div>
  </Card>;
}
