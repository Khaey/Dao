'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { readControls, type ControlledLot } from '../../lib/technical-controls';
import ControlDesk from '../technical-controls/ControlDesk';
import { Card, ToolButton } from '../ui';
import EngineeringWorkPage from './EngineeringWorkPage';

/** Contrôles de l'architecte : la liste, ou un lot précis ouvert depuis la liste ou une notification. */
export default function EngineeringControls() {
  const search = useSearchParams(), lotId = search.get('lot'), target = search.get('controle');
  const opened = Boolean(lotId || target);
  const [lots, setLots] = useState<ControlledLot[] | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setLots(await readControls()); setError(''); } catch (problem) { setError((problem as Error).message); }
  }, []);
  useEffect(() => { if (opened) void load(); else setLots(null); }, [opened, load]);
  if (!opened) return <EngineeringWorkPage view="controls" />;
  if (error && !lots) return <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>;
  if (!lots) return <div aria-busy="true"><p role="status" className="sr-only">Chargement du contrôle…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>;
  const lot = lots.find(item => item.awardItemId === lotId) ?? lots.find(item => item.controls.some(control => control.id === target) || item.reserves.some(reserve => reserve.id === target));
  // Mission terminée ou contrôle retiré : la liste reste utile, jamais une page vide.
  return lot ? <ControlDesk key={lot.awardItemId} lot={lot} target={target} onChanged={load} /> : <EngineeringWorkPage view="controls" />;
}
