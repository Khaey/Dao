'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import ProjectHero from '../project-tabs/ProjectHero';
import { primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { Coins, Inbox, RotateCw, Send, Truck } from 'lucide-react';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Card, ToolButton } from '../ui';
import { RequestTable, readRequests, supplierCounts } from './SupplierRequests';
import type { SupplierRequest } from '../../lib/supply';
import { activitiesLabel, readSupplier, type SupplierProfile } from '../../lib/supplier';

/** Accueil du Fournisseur / Loueur. Sans dépôt, aucune demande ne peut lui arriver : c'est la seule chose à faire. */
export default function SupplierDashboard() {
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [requests, setRequests] = useState<SupplierRequest[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { const [next, list] = await Promise.all([readSupplier(), readRequests()]); setRequests(list ?? []); setProfile(next); } catch (problem) { setError(problem instanceof Error ? problem.message : 'Chargement impossible.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const count = supplierCounts(requests), rows = requests.slice(0, 8);
  return <section className="space-y-3.5" aria-labelledby="dashboard-title">
    <ProjectHero slim as="h1" titleId="dashboard-title" photo="/simulateur/chantier.webp" title="Tableau de bord"><>{profile?.businessName}{profile && ', '}{profile && <span className="lowercase">{activitiesLabel(profile)}</span>}</></ProjectHero>
    {error ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>
      : !profile ? <div aria-busy="true"><p role="status" className="sr-only">Chargement du tableau de bord…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>
      : !profile.depots.length ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="text-lg font-bold tracking-tight text-ink">Ajoutez votre premier dépôt</h2><p className="text-[13px] leading-snug text-[#5E584F]">Indiquez où vous livrez : les demandes de prix de ces gouvernorats vous arriveront.</p></div><Link href="/app/fournisseur/dossier" className={primaryAction}>Ajouter un dépôt</Link></Card>
      : null}
    {profile && (profile.depots.length > 0 || requests.length > 0) && <>
      {requests.length > 0 && <div className={summaryGrid}><SummaryTile icon={<Inbox size={20} />} value={String(count.toAnswer)} label={count.toAnswer > 1 ? 'Demandes à répondre' : 'Demande à répondre'} mobileLabel="À répondre" />
        {profile.sells ? <SummaryTile icon={<Truck size={20} />} value={String(count.toDeliver)} label={count.toDeliver > 1 ? 'Livraisons à faire' : 'Livraison à faire'} mobileLabel="À livrer" /> : <SummaryTile icon={<Send size={20} />} value={String(count.sent)} label="Prix envoyés" mobileLabel="Prix envoyés" />}
        {profile.rents ? <SummaryTile icon={<RotateCw size={20} />} value={String(count.rented)} label={count.rented > 1 ? 'Locations réservées' : 'Location réservée'} mobileLabel="Locations" /> : <SummaryTile icon={<Send size={20} />} value={String(count.sent)} label="Prix envoyés" mobileLabel="Prix envoyés" />}
        <SummaryTile icon={<Coins size={20} />} value={String(count.toConfirm)} label={count.toConfirm > 1 ? 'Paiements à confirmer' : 'Paiement à confirmer'} mobileLabel="Paiements" /></div>}
      <Card className="space-y-3 p-4"><h2 className="text-lg font-bold tracking-tight text-ink">Demandes de prix</h2>{requests.length ? <RequestTable label="Demandes de prix" rows={rows} empty="" /> : <p className="text-sm text-black/60">Aucune demande pour le moment. Vous serez prévenu dès qu’une demande arrive.</p>}</Card></>}
  </section>;
}
