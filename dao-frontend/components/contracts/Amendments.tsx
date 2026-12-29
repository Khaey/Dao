'use client';

// Avenants d'un contrat signé : le contrat d'origine ne change jamais, un seul avenant en préparation à la fois.
import { useState } from 'react';
import { Download, FilePlus2 } from 'lucide-react';
import { formatMillimes } from '../../lib/money';
import { contractState, downloadContractPdf, type WorkContract, type WorkContractSnapshot } from '../../lib/work-contract';
import { signedDocumentUrl } from '../documents/dossier-model';
import { day, field, label, Primary } from '../payments/parts';
import { StatusBadge, ToolButton } from '../ui';
import { Signatures, Signing, type Guard, type Run } from './ContractSigning';

const signed = (item: WorkContract) => item.state === 'dao_signed' || item.state === 'confirmed';
const signedAmount = (from: string, to: string) => { const gap = BigInt(to) - BigInt(from); return `${gap > BigInt(0) ? '+' : ''}${formatMillimes(gap.toString())}`; };

export default function Amendments({ data, busy, run, guard }: { data: WorkContractSnapshot; busy: boolean; run: Run; guard: Guard }) {
  const [writing, setWriting] = useState(false);
  const items = data.amendments ?? [], current = items.find(item => !signed(item)), done = items.filter(signed);
  const open = (id: string) => void guard(async () => { window.open(await signedDocumentUrl(id), '_blank', 'noopener,noreferrer'); });
  return <section aria-labelledby="amendments-title" className="space-y-3 border-t border-deck-line pt-4" data-testid="amendments">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><h3 id="amendments-title" className="text-[15px] font-bold text-ink">Avenants</h3>{!items.length && !writing && <p className="text-sm text-ink/70">Pour changer un point du contrat signé.</p>}</div>
      {data.canAmend && !current && !writing && <ToolButton disabled={busy} onClick={() => setWriting(true)}><FilePlus2 size={16} aria-hidden="true" />Préparer un avenant</ToolButton>}</div>
    {writing && <AmendmentForm data={data} item={current} busy={busy} onCancel={() => setWriting(false)} onSubmit={async body => { if (await run({ action: 'amend', awardId: data.awardId, ...body }, 'Avenant préparé. Relisez le PDF, puis signez-le.')) setWriting(false); }} />}
    {current && !writing && <article className="space-y-3 rounded-field border border-deck-line p-3 sm:p-4" aria-label={`Avenant n° ${current.content.amendment!.number}`}>
      <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-bold text-ink">Avenant n° {current.content.amendment!.number}<span className="block text-xs font-normal text-ink/65">préparé le {day(current.preparedAt)}</span></h4><StatusBadge vivid tone={contractState[current.state].tone}>{contractState[current.state].short ?? contractState[current.state].label}</StatusBadge></div>
      <Changes item={current} />
      <div className="flex flex-wrap gap-2"><ToolButton disabled={busy} onClick={() => void guard(() => downloadContractPdf(data.awardId, current.reference, current.id))}><Download size={16} aria-hidden="true" />{current.document ? 'PDF à signer' : 'Télécharger le PDF'}</ToolButton>
        {current.document?.status === 'approved' && <ToolButton disabled={busy} onClick={() => open(current.document!.id)}><Download size={16} aria-hidden="true" />Document signé</ToolButton>}
        {current.canEdit && <ToolButton disabled={busy} onClick={() => setWriting(true)}>Modifier</ToolButton>}</div>
      {current.dao && <Signatures contract={current} />}
      <Signing data={data} contract={current} busy={busy} run={run} guard={guard} />
    </article>}
    {done.length > 0 && <ul className="divide-y divide-deck-line rounded-field border border-deck-line">{done.map(item => { const file = item.dao?.documentId ?? item.document?.id; return <li key={item.id} className="flex items-start justify-between gap-3 p-3 sm:px-4">
      <div className="min-w-0 flex-1 space-y-1.5"><p className="text-sm font-bold text-ink">Avenant n° {item.content.amendment!.number} <span className="font-normal text-ink/65">signé le {day(item.dao?.signedAt ?? item.events[item.events.length - 1].at)}</span></p><Changes item={item} /></div>
      {file && <ToolButton disabled={busy} aria-label={`Ouvrir l’avenant n° ${item.content.amendment!.number}`} onClick={() => open(file)}><Download size={16} aria-hidden="true" /><span className="max-sm:hidden">Ouvrir</span></ToolButton>}</li>; })}</ul>}
  </section>;
}

function Changes({ item }: { item: WorkContract }) {
  const { changes, extraDays, previousMillimes } = item.content.amendment!; const total = item.content.totalMillimes;
  return <div className="space-y-1.5 text-sm text-ink"><p className="whitespace-pre-wrap break-words">{changes}</p>
    {(extraDays || total !== previousMillimes) && <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-ink/75">{total !== previousMillimes && <span>Montant : <strong className="tabular-nums text-ink">{formatMillimes(total)}</strong> ({signedAmount(previousMillimes, total)})</span>}{extraDays ? <span>Délai : <strong className="text-ink">+{extraDays} {extraDays > 1 ? 'jours' : 'jour'}</strong></span> : null}</p>}</div>;
}

function AmendmentForm({ data, item, busy, onSubmit, onCancel }: { data: WorkContractSnapshot; item?: WorkContract; busy: boolean; onSubmit: (body: { changes: string; extraDays?: number }) => Promise<void>; onCancel: () => void }) {
  const before = item?.content.amendment; const basis = data.amendmentBasis!; const moved = basis.totalMillimes !== basis.previousMillimes;
  const [changes, setChanges] = useState(before?.changes ?? ''), [days, setDays] = useState(before?.extraDays ? String(before.extraDays) : '');
  const ready = changes.trim().length >= 5 && /^(|[1-9]\d{0,2})$/.test(days);
  return <form className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" aria-label="Préparer un avenant" onSubmit={event => { event.preventDefault(); if (!busy && ready) void onSubmit({ changes: changes.trim(), ...(days ? { extraDays: Number(days) } : {}) }); }}>
    <p className="text-sm text-ink/80"><strong className="text-ink">Avenant n° {basis.number}.</strong> Le contrat signé reste intact. {data.contract?.dao ? 'Les trois mêmes parties signent l’avenant.' : 'Le Client et l’Artisan signent l’avenant.'}</p>
    <label className={label}>Ce qui change<textarea className={`${field} min-h-24`} maxLength={4000} required value={changes} disabled={busy} onChange={event => setChanges(event.target.value)} placeholder="Carrelage du salon remplacé par du marbre, début décalé au 12 janvier…" /></label>
    <label className={`${label} sm:max-w-60`}>Jours en plus (facultatif)<input className={field} inputMode="numeric" maxLength={3} value={days} disabled={busy} onChange={event => setDays(event.target.value.replace(/\D/g, ''))} placeholder="0" /></label>
    <dl className="grid grid-cols-2 gap-x-3 rounded-field border border-deck-line px-3 py-2.5 text-sm"><div><dt className="text-xs text-ink/60">Montant signé</dt><dd className="mt-0.5 font-semibold tabular-nums text-ink">{formatMillimes(basis.previousMillimes)}</dd></div>
      <div><dt className="text-xs text-ink/60">Nouveau montant</dt><dd className="mt-0.5 font-bold tabular-nums text-ink">{moved ? formatMillimes(basis.totalMillimes) : 'Inchangé'}{moved && <span className="block text-xs font-semibold text-teal sm:ml-1.5 sm:inline">{signedAmount(basis.previousMillimes, basis.totalMillimes)}</span>}</dd></div></dl>
    <p className="text-xs text-ink/65">{moved ? 'Ce montant reprend les modifications que vous avez déjà acceptées tous les deux.' : 'Pour changer le prix, faites d’abord accepter une modification dans le chantier : elle sera reprise ici.'}</p>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ready}>{busy ? 'Préparation…' : item ? 'Enregistrer l’avenant' : 'Préparer l’avenant'}</Primary><ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton></div>
  </form>;
}
