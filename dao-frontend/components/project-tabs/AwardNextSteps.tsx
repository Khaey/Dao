'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { readAgreement } from '../../lib/precontract';
import { awardNextStep } from '../../lib/award-next-step';
import { WORK_CONTRACTS_API, type WorkContractSnapshot } from '../../lib/work-contract';
import { workItemsApi } from '../work-items/workItemsApi';
import { readNativeExecutionPlan } from '../execution-native/read-native-plan';
import { primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';

type Award = { award_id: string; request_id: string };
type Row = Award & { title: string; step: ReturnType<typeof awardNextStep> };

export default function AwardNextSteps({ projectId, role, revision = 0 }: { projectId: string; role: 'client' | 'contractor'; revision?: number }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const refresh = () => setAttempt(n => n + 1);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); };
  }, []);
  useEffect(() => {
    let active = true;
    setRows([]); setError(false);
    void (async () => {
      const plan = await readNativeExecutionPlan(projectId);
      if (plan.viewer.workspace !== role) throw new Error('Rôle du suivi différent');
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date());
      const details = new Map<string, Promise<[Awaited<ReturnType<typeof readAgreement>> | null, WorkContractSnapshot | null]>>();
      const readDetails = (awardId: string) => {
        let pending = details.get(awardId);
        if (!pending) {
          pending = Promise.all([readAgreement(awardId).catch(() => null),
            workItemsApi<WorkContractSnapshot>(`${WORK_CONTRACTS_API}?award_id=${encodeURIComponent(awardId)}`).catch(() => null)]);
          details.set(awardId, pending);
        }
        return pending;
      };
      const next = await Promise.all(plan.lots.filter(lot => lot.award && lot.permissions.canRead).map(async lot => {
        const award = { award_id: lot.award!.awardId, request_id: lot.requestId };
        const [agreement, contract] = await readDetails(award.award_id);
        if (agreement && agreement.permissions.party_role !== role) return null;
        if (contract && contract.viewerRole !== role) return null;
        return { ...award, title: lot.title ?? 'Lot attribué',
          step: awardNextStep({ projectId, awardId: award.award_id, requestId: award.request_id, role, agreement, contract, today, lot }) };
      }));
      if (active) setRows(next.filter((r): r is Row => r !== null));
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [projectId, role, revision, attempt]);
  if (error) return <p role="status" className="text-sm text-ink/70">Étapes des lots indisponibles. <button className="font-semibold underline" onClick={() => setAttempt(n => n + 1)}>Réessayer</button></p>;
  if (!rows.length) return null;
  return <section aria-label="Prochaines étapes des lots attribués" className="space-y-3 rounded-panel border border-deck-line bg-deck-card p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-ink">Après attribution</h2>
      <button type="button" className={secondaryAction} onClick={() => setAttempt(n => n + 1)}>Actualiser les étapes</button></div>
    {rows.map(row => <article key={row.request_id} className="space-y-2 border-t border-deck-line pt-3">
      <h3 className="font-bold text-ink">{row.title}</h3><p className="text-sm text-ink/75">{row.step.text}</p>
      <div className="flex flex-wrap gap-2"><Link className={primaryAction} href={row.step.href}>{row.step.label}</Link>
        {row.step.optional && <Link className={secondaryAction} href={row.step.optional.href}>{row.step.optional.label}</Link>}</div>
    </article>)}
  </section>;
}
