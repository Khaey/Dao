'use client';

import { primaryAction } from '../ui/primary-action';
import Link from 'next/link';
import { useState } from 'react';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, StatusBadge, ToolButton, useConfirm } from '../ui';
import { answerMandate, siteName, type EngineeringWork, type Mandate } from '../../lib/engineering-work';
import { formatMillimes } from '../../lib/money';
import { missionLabel } from '../../lib/technical-controls';

const link = 'inline-flex min-h-11 items-center justify-center rounded-field px-4 text-sm font-bold';

/** Mission proposée par un Client : l'architecte donne son prix ou refuse. Une mission ancienne, sans prix, s'accepte directement. */
export default function MandateProposal({ mandate, work, onAnswered, onError }: { mandate: Mandate; work: EngineeringWork; onAnswered: () => void | Promise<void>; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false); const [ask, dialog] = useConfirm();
  const fee = work.fees.find(item => item.mandateId === mandate.id), offer = fee?.offer;
  async function answer(accept: boolean) {
    if (fee && accept && !await ask({ title: 'Accepter sans prix dans D.A.O. ?', text: 'La mission commence tout de suite. Utile si vous vous êtes déjà mis d’accord avec le Client.', confirm: 'Accepter la mission' })) return;
    setBusy(true); onError('');
    const problem = await answerMandate(mandate.id, accept);
    if (problem) onError(problem); else await onAnswered();
    setBusy(false);
  }
  const waiting = offer?.state === 'open';
  return <Card id={`engineering-mandate-${mandate.id}`} className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-vif p-4">{dialog}
    <div className="min-w-0 max-sm:basis-full"><h2 className="break-words font-bold"><span>Nouvelle mission :</span> <span translate="no">{siteName(work, mandate.project_id)}</span></h2>
      <p className="break-words text-[13px] leading-snug text-[#5E584F]"><span>{fee?.daoOffice ? 'Le Client demande un prix à D.A.O. :' : 'Le Client vous propose :'}</span> {fee ? fee.missions.map((id, i) => <span key={id}>{i > 0 && ', '}<span>{missionLabel(id)}</span></span>) : mandate.responsibility}</p>
      {offer && <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><b>{formatMillimes(offer.amountMillimes)}</b><StatusBadge vivid tone={waiting ? 'waiting' : 'problem'}>{waiting ? 'Réponse du Client attendue' : 'Prix refusé par le Client'}</StatusBadge></p>}
      {fee && !fee.daoOffice && !waiting && <button type="button" disabled={busy} onClick={() => void answer(true)} className="inline-flex min-h-10 items-center text-[13px] font-semibold text-teal hover:underline">Accepter sans prix</button>}</div>
    <div className="flex gap-2 max-sm:w-full"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void answer(false)}>Refuser</ToolButton>
      {!fee ? <StaffButton type="button" className="max-sm:flex-1" disabled={busy} onClick={() => void answer(true)}>Accepter</StaffButton>
        : <Link href={`/app/engineering/price?mission=${mandate.id}`} className={`${link} max-sm:flex-1 ${waiting ? 'border border-deck-line text-ink hover:bg-sand' : primaryAction}`}>{waiting ? 'Modifier mon prix' : offer ? 'Nouveau prix' : 'Donner mon prix'}</Link>}</div>
  </Card>;
}
