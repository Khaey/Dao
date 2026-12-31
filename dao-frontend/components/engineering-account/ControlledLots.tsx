'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Card, DataTable, StatusBadge, type DataColumn, type StatusTone } from '../ui';
import type { EngineeringWork } from '../../lib/engineering-work';
import { controlTasks, isOpen, taskHref } from '../../lib/technical-controls';

type Row = { id: string; siteId: string; site: string; work: string; detail: string; state: string; tone: StatusTone; href: string };
const columns: DataColumn<Row>[] = [
  { id: 'work', header: 'Travail', cell: row => <Link href={row.href} className="block hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><span className="block" translate="no">{row.work}</span><span className="line-clamp-1 text-[13px] font-normal leading-snug text-[#5E584F]" translate="no">{row.detail}</span></Link> },
  { id: 'state', header: 'État', width: '22%', cell: row => <StatusBadge vivid tone={row.tone}>{row.state}</StatusBadge> },
  { id: 'open', header: '', width: '6%', align: 'right', cell: () => <span className="inline-flex text-teal max-[700px]:hidden"><ArrowRight size={18} aria-hidden="true" /></span> },
];

/** Lots dont l'architecte contrôle les travaux : ce qui l'attend d'abord, puis les lots où il peut contrôler à tout moment. */
export default function ControlledLots({ work }: { work: EngineeringWork }) {
  const tasks = controlTasks(work.controlled), busy = new Set(tasks.map(task => task.lot.awardItemId));
  const rows: Row[] = [
    ...tasks.map(task => ({ id: task.id, siteId: task.lot.projectId, site: task.lot.site, work: task.work, detail: `${task.lot.lot} · ${task.lot.contractorName}`, href: taskHref(task), ...(task.kind === 'recheck' ? { state: 'À revérifier', tone: 'waiting' as const } : { state: 'À contrôler', tone: 'action' as const }) })),
    ...work.controlled.filter(lot => !busy.has(lot.awardItemId)).map(lot => ({ id: lot.awardItemId, siteId: lot.projectId, site: lot.site, work: lot.lot, detail: lot.contractorName, href: `/app/engineering/controls?lot=${lot.awardItemId}`,
      ...(lot.reserves.some(isOpen) ? { state: 'Correction attendue', tone: 'neutral' as const } : lot.controls.some(control => control.controlledAt) ? { state: 'Conforme', tone: 'success' as const } : { state: 'Travaux en cours', tone: 'neutral' as const }) })),
  ].sort((a, b) => a.site.localeCompare(b.site, 'fr') || a.siteId.localeCompare(b.siteId));
  return <Card className="space-y-3 p-4"><h2 className="text-lg font-bold tracking-tight text-ink">Travaux à contrôler</h2><DataTable deck label="Travaux à contrôler" rows={rows} columns={columns} rowKey={row => row.id} groupBy={row => ({ key: row.siteId, label: row.site })} groupNoun={['travail', 'travaux']} /></Card>;
}
