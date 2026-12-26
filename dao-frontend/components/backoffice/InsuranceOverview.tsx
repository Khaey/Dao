'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, DataTable, StatusBadge } from '../ui';
import { frenchDay, insuranceEnd, professionalRead } from '../../lib/professionals';
import { StaffHeader, StaffTabs, professionalTabs } from './PageChrome';

type Row = { contractor_id: string; name: string; valid_until: string | null; to_review: boolean };
/** Dates de fin des assurances : les plus proches d'abord. Information seulement, aucun effet automatique. */
export default function InsuranceOverview() {
  const [data, setData] = useState<{ reminder_days: number; rows: Row[] } | null>(null), [error, setError] = useState('');
  useEffect(() => { void professionalRead({ view: 'insurance' }).then(setData).catch(e => setError((e as Error).message)); }, []);
  const state = (row: Row) => row.to_review ? { label: 'À contrôler', tone: 'waiting' as const } : insuranceEnd(row.valid_until, data?.reminder_days);
  return <section className="mx-auto max-w-6xl space-y-5">
    <StaffHeader group="Relations" title="Assurances des professionnels" crumb="Assurances" description="Dates de fin déclarées et contrôlées. Le professionnel est prévenu avant la fin." />
    <StaffTabs label="Vues des professionnels" tabs={professionalTabs} current="/app/dao/professionals/assurances" />
    {error ? <p role="alert" className="text-red-700">{error}</p> : !data ? <p role="status">Chargement…</p> : <>
      {data.rows.length ? <DataTable<Row> deck className="bg-deck-card" label="Assurances" rows={data.rows} rowKey={r => r.contractor_id} columns={[
        { id: 'name', header: 'Professionnel', sortValue: r => r.name, cell: r => <Link href={`/app/dao/professionals/${r.contractor_id}/dossier`} className="font-bold hover:text-teal">{r.name}</Link> },
        { id: 'end', header: 'Date de fin', sortValue: r => r.valid_until ?? '9999', cell: r => r.valid_until ? frenchDay(r.valid_until) : 'Non renseignée' },
        { id: 'state', header: 'État', cell: r => <StatusBadge vivid tone={state(r).tone}>{state(r).label}</StatusBadge> },
        { id: 'open', header: '', align: 'right', cell: r => <Link href={`/app/dao/professionals/${r.contractor_id}/dossier`} aria-label={`Ouvrir le dossier de ${r.name}`} className="whitespace-nowrap font-bold text-teal">Ouvrir le dossier →</Link> },
      ]} /> : <Card>Aucune attestation d’assurance pour le moment.</Card>}
      <p className="text-sm text-black/60">Rappel envoyé au professionnel {data.reminder_days} jours avant la fin. <Link href="/app/dao/settings" className="font-semibold text-teal hover:underline">Changer dans Paramètres</Link></p></>}
  </section>;
}
