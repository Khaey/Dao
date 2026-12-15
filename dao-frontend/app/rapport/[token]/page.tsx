'use client';

// #619 C8 — Rapport de situation partagé par lien : lecture seule, sans compte. Informatif, non contractuel.
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatMillimes } from '../../../lib/money';
import { DELAY_CAUSE_LABELS } from '../../../components/execution-native/ScheduleDelays';

type Report = {
  title: string; generatedAt: string; expiresAt: string; amountsHidden?: boolean;
  awarded: { count: number; amountMillimes?: string }; acceptedChanges: { acceptedCount: number; netMillimes?: string }; revisedAwardedMillimes: string | null;
  lots: Array<{ title: string | null; awardedMillimes?: string; revisedMillimes?: string }>;
  delays: Array<{ title: string | null; kind: string; previousDate: string; newDate: string; daysLate: number; cause: string | null }>;
};
const day = (v: string) => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const signed = (m: string) => `${BigInt(m) < BigInt(0) ? '−' : BigInt(m) > BigInt(0) ? '+' : ''}${formatMillimes(String(BigInt(m) < BigInt(0) ? -BigInt(m) : m)) || '0 TND'}`;

export default function SharedReportPage() {
  const { token } = useParams<{ token: string }>();
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  useEffect(() => {
    let live = true;
    fetch(`/api/public/report?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async r => { const body = await r.json().catch(() => ({})); if (!live) return; if (r.ok) { setReport(body.data); setState('ready'); } else setState(r.status === 404 ? 'missing' : 'error'); })
      .catch(() => { if (live) setState('error'); });
    return () => { live = false; };
  }, [token]);
  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-8" data-testid="shared-report">
    <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">D.A.O. · Rapport de situation</p>
    {state === 'loading' && <p role="status" className="text-sm text-ink/60">Chargement…</p>}
    {state === 'missing' && <p className="text-sm text-ink/70" data-testid="shared-report-missing">Ce lien est invalide, expiré ou révoqué. Demandez un nouveau lien à la personne qui vous l’a envoyé.</p>}
    {state === 'error' && <p role="alert" className="text-sm text-red-700">Rapport indisponible pour le moment.</p>}
    {report && <>
      <h1 className="text-[1.75rem] font-bold leading-tight tracking-tight text-ink sm:text-3xl">{report.title}</h1>
      <p className="text-sm text-ink/60">État au {day(report.generatedAt)} · lien valable jusqu’au {day(report.expiresAt)}. Information non contractuelle : aucune facture, dette ni paiement n’en découle.</p>
      {!report.amountsHidden && <section className="grid gap-3 sm:grid-cols-3" aria-label="Budget">
        <div className="rounded-2xl bg-sand p-4"><p className="text-xs text-ink/60">Attribué</p><p className="mt-1 text-lg font-bold text-ink">{report.awarded.count ? formatMillimes(report.awarded.amountMillimes ?? '0') : 'Aucun lot attribué'}</p></div>
        <div className="rounded-2xl bg-sand p-4"><p className="text-xs text-ink/60">Modifications acceptées</p><p className="mt-1 text-lg font-bold text-ink">{report.acceptedChanges.acceptedCount ? signed(report.acceptedChanges.netMillimes ?? '0') : 'Aucune'}</p></div>
        <div className="rounded-2xl bg-sand p-4"><p className="text-xs text-ink/60">Attribué révisé</p><p className="mt-1 text-lg font-bold text-ink">{report.awarded.count ? formatMillimes(report.revisedAwardedMillimes ?? '0') : '—'}</p></div>
      </section>}
      {report.amountsHidden && <p className="text-sm text-ink/70" data-testid="shared-report-hidden">Les montants ne sont pas affichés dans ce rapport. {report.awarded.count} lot(s) attribué(s).</p>}
      {report.lots.length > 0 && <section aria-label="Lots"><h2 className="text-base font-bold text-ink">Lots attribués</h2>
        <ul className="mt-2 divide-y divide-black/[0.08] rounded-2xl border border-black/[0.08]">{report.lots.map((l, i) => <li key={i} className="flex justify-between gap-3 p-3 text-sm"><span className="font-semibold text-ink">{l.title ?? 'Lot'}</span>{l.revisedMillimes != null && <span>{formatMillimes(l.revisedMillimes)}</span>}</li>)}</ul></section>}
      <section aria-label="Reports de dates"><h2 className="text-base font-bold text-ink">Reports de dates</h2>
        {report.delays.length === 0 ? <p className="mt-2 text-sm text-ink/60">Aucun report de date.</p>
          : <ul className="mt-2 divide-y divide-black/[0.08] rounded-2xl border border-black/[0.08]">{report.delays.map((d, i) => <li key={i} className="p-3 text-sm"><p className="font-semibold text-ink">{d.title ?? (d.kind === 'milestone_event' ? 'Jalon' : 'Activité')} · +{d.daysLate} j</p><p className="text-ink/60">{new Date(d.previousDate).toLocaleDateString('fr-FR')} → {new Date(d.newDate).toLocaleDateString('fr-FR')} · {d.cause ? DELAY_CAUSE_LABELS[d.cause] ?? d.cause : 'Cause à renseigner'}</p></li>)}</ul>}
      </section>
    </>}
  </main>;
}
