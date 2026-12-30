'use client';
// #1088 — Coût global engagé : contrats des Artisans + achats et locations du Client. Chaque somme est comptée une seule fois, cautions exclues.
import { useEffect, useState } from 'react';
import { Coins, Layers, RotateCw, ShoppingCart } from 'lucide-react';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Card } from '../ui';
import { directSpend, readBuyer, tnd } from '../../lib/supply';
import { H, Row, soft } from './parts';

export type DirectSpend = ReturnType<typeof directSpend>;
/** Sans achat direct, rien ne change dans le budget : la lecture impossible compte comme « rien à montrer ». */
export function useDirectSpend(projectId: string | null): DirectSpend | null {
  const [spend, setSpend] = useState<DirectSpend | null>(null);
  useEffect(() => { if (!projectId) { setSpend(null); return; } let live = true; readBuyer(projectId).then(buyer => { if (!live) return; const next = buyer?.requests ? directSpend(buyer) : null; setSpend(next && next.sale.count + next.rent.count > 0 ? next : null); }, () => undefined); return () => { live = false; }; }, [projectId]);
  return spend;
}
export default function GlobalCost({ contracts, lots, spend, planned }: { contracts: number; lots: number; spend: DirectSpend; planned: number | null }) {
  const total = tnd(contracts + spend.sale.total + spend.rent.total);
  const lines: [string, string, number][] = [['Contrats des Artisans', lots ? `${lots} lot${lots > 1 ? 's' : ''} attribué${lots > 1 ? 's' : ''}. Leur prix ne change pas quand vous achetez les matériaux.` : 'Aucun lot attribué pour le moment', contracts],
    ['Matériaux achetés par moi', `${spend.sale.count} commande${spend.sale.count > 1 ? 's' : ''}, transport et taxes compris`, spend.sale.total], ['Matériel loué par moi', `${spend.rent.count} location${spend.rent.count > 1 ? 's' : ''}, sans les cautions`, spend.rent.total]];
  return <><div className={summaryGrid} data-testid="global-cost">
    <SummaryTile icon={<Coins size={20} />} value={total} label="Coût global engagé" mobileLabel="Coût global" /><SummaryTile icon={<Layers size={20} />} value={tnd(contracts)} label="Contrats des Artisans" mobileLabel="Artisans" />
    <SummaryTile icon={<ShoppingCart size={20} />} value={tnd(spend.sale.total)} label="Mes achats de matériaux" mobileLabel="Matériaux" /><SummaryTile icon={<RotateCw size={20} />} value={tnd(spend.rent.total)} label="Mes locations" mobileLabel="Locations" /></div>
    <Card className="p-0"><div className="p-4 pb-3"><H hint="Chaque somme est comptée une seule fois.">Ce que coûte le chantier</H></div>
      {lines.map(([title, hint, value]) => <Row key={title}><span className="min-w-0 flex-1"><b className="block">{title}</b><span className={soft}>{hint}</span></span><b className="whitespace-nowrap tabular-nums">{tnd(value)}</b></Row>)}
      <Row className="bg-deck-open/50"><b className="text-[15px]">Coût global engagé</b><b className="text-lg tabular-nums">{total}</b></Row>
      {planned !== null && <Row><span>Budget prévu pour le projet</span><b className="whitespace-nowrap tabular-nums">{tnd(planned)}</b></Row>}
      <p className={`${soft} border-t border-deck-line px-4 py-3`}>Si le prix d’un Artisan comprend les matériaux, ses achats ne s’ajoutent pas ici.</p></Card></>;
}
