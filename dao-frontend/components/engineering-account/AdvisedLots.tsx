'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Card, DataTable, StatusBadge, type DataColumn } from '../ui';
import { needsOpinion, offersHref, offersText, type AdvisedLot } from '../../lib/offer-opinions';

const columns: DataColumn<AdvisedLot>[] = [
  { id: 'lot', header: 'Lot', cell: row => <Link href={offersHref(row)} className="block hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><span className="block" translate="no">{row.lot}</span><span className="block text-[13px] font-normal leading-snug text-[#5E584F]">{offersText(row)}</span></Link> },
  { id: 'state', header: 'État', width: '22%', cell: row => <StatusBadge vivid tone={!needsOpinion(row) ? 'success' : row.opinion ? 'waiting' : 'action'}>{!needsOpinion(row) ? 'Avis envoyé' : row.opinion ? 'Avis à revoir' : 'Avis à donner'}</StatusBadge> },
  { id: 'open', header: '', width: '6%', align: 'right', cell: () => <span className="inline-flex text-teal max-[700px]:hidden"><ArrowRight size={18} aria-hidden="true" /></span> },
];

/** Lots dont le Client demande un avis sur les offres. Un lot attribué n'y est plus. */
export default function AdvisedLots({ lots }: { lots: AdvisedLot[] }) {
  return <Card className="space-y-3 p-4"><h2 className="text-lg font-bold tracking-tight text-ink">Offres à étudier</h2>{lots.length
    ? <DataTable deck label="Offres à étudier" rows={lots} columns={columns} rowKey={row => row.lotId} groupBy={row => ({ key: row.projectId, label: row.site })} groupNoun={['lot', 'lots']} />
    : <p className="text-sm text-ink/70">Aucune offre à étudier pour le moment. Quand un Client vous demande votre avis, ses offres arrivent ici.</p>}</Card>;
}
