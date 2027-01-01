'use client';

// #900 — Contrat de travaux facultatif d'une attribution : préparer, signer sur papier ou en ligne, déposer, confirmer.
// À trois parties, D.A.O. vérifie et signe en dernier ; à deux, elle n'est pas partie. Un essai de signature en ligne n'est jamais présenté comme un contrat signé.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Download, FileSignature } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { amendmentEvent, contractEvent, contractState, downloadContractPdf, roleName, WORK_CONTRACTS_API, type WorkContract, type WorkContractContent, type WorkContractSnapshot } from '../../lib/work-contract';
import { signedDocumentUrl } from '../documents/dossier-model';
import { day, field, label, Primary } from '../payments/parts';
import ProjectHero from '../project-tabs/ProjectHero';
import { Card, StatusBadge, ToolButton } from '../ui';
import { WorkItemsError, workItemKey, workItemsApi } from '../work-items/workItemsApi';
import Amendments from './Amendments';
import { note, Signatures, Signing, type Run } from './ContractSigning';


export default function WorkContractPanel({ awardId }: { awardId: string }) {
  const [data, setData] = useState<WorkContractSnapshot | null>(null);
  const [failure, setFailure] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    try { setData(await workItemsApi<WorkContractSnapshot>(`${WORK_CONTRACTS_API}?award_id=${encodeURIComponent(awardId)}`)); setFailure(''); }
    catch (e: any) { setFailure(e?.message ?? 'Contrat indisponible.'); }
  }, [awardId]);
  useEffect(() => { void load(); }, [load]);

  async function guard(work: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await work(); return true; }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); if (e instanceof WorkItemsError && [409, 502].includes(e.status)) await load(); return false; }
    finally { setBusy(false); }
  }
  const run: Run = (body, done) => guard(async () => {
    setData(await workItemsApi<WorkContractSnapshot>(WORK_CONTRACTS_API, { idempotencyKey: workItemKey('contract'), ...body }));
    setMessage(done);
  });

  const hero = <ProjectHero slim back={{ href: '/app/contracts', label: 'Retour à mes contrats' }} photo="/simulateur/analyse.webp" title="Contrat de travaux" titleId="work-contract-title" as="h1">Facultatif : utile pour un grand chantier, inutile pour un petit. Sans contrat, rien n’est bloqué.</ProjectHero>;
  if (!data) return <div className="space-y-4">{hero}<Card className="space-y-3">{failure ? <><p role="alert" className="text-sm text-red-700">{failure}</p><ToolButton onClick={() => { setFailure(''); void load(); }}>Réessayer</ToolButton></> : <p role="status" className="text-sm text-ink/60">Chargement du contrat…</p>}</Card></div>;
  const { contract } = data;
  const content = contract?.content ?? data.basis;
  const form = editing || (!contract && data.canPrepare);
  return <div className={cn('space-y-4', data.amendments?.length ? 'pb-20 sm:pb-0' : '')} data-testid="work-contract">
    {hero}
    {message && <p role="status" className={cn(note, 'border-l-deck-green')}>{message}</p>}
    {error && <p role="alert" className="rounded-field border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
    <Card className="space-y-3 p-3 sm:space-y-4 sm:p-6">
      <div className="flex items-center justify-between gap-2.5 rounded-r-field border-l-4 border-vif bg-deck-open px-3 py-2 sm:py-3">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold text-ink"><FileSignature size={18} aria-hidden="true" className="flex-none text-vif" /><span className="min-w-0">{content.projectTitle ?? 'Chantier'}<span className="block text-xs font-normal text-ink/65">{content.lots.map(lot => lot.title).join(' · ')}{contract && <> · {contract.reference}<span className="max-sm:hidden"> · préparé le {day(contract.preparedAt)}</span></>}</span></span></h2>
        <StatusBadge vivid tone={contractState[contract?.state ?? 'none'].tone}><span className="max-sm:hidden">{contractState[contract?.state ?? 'none'].label}</span><span className="sm:hidden">{contractState[contract?.state ?? 'none'].short ?? contractState[contract?.state ?? 'none'].label}</span></StatusBadge>
      </div>
      <Summary content={content} amended={latestAmendment(data.amendments)} />
      {form && <PrepareForm key={contract?.id ?? 'new'} initial={contract?.content.clauses ?? ''} terms={data.basis.termsVersion !== null} replacing={Boolean(contract)} dao={data.daoSigner ?? null} startWithDao={contract ? Boolean(contract.dao) : true} busy={busy} onCancel={contract ? () => setEditing(false) : undefined}
        onSubmit={async (clauses, withDao) => { if (await run({ action: 'prepare', awardId, ...(clauses ? { clauses } : {}), ...(withDao ? { parties: 'three' } : {}) }, 'Contrat préparé. Relisez le PDF, puis choisissez comment signer.')) setEditing(false); }} />}
      {!contract && !data.canPrepare && <p className="text-sm text-ink/70">Aucun contrat pour ces lots.</p>}
      {contract && !editing && <>
        {content.clauses && <div className="text-sm text-ink"><p className="font-bold">Conditions particulières</p><p className="mt-1 whitespace-pre-wrap break-words text-ink/80">{content.clauses}</p></div>}
        {contract.state !== 'dao_signed' && <div className="flex flex-wrap gap-2">
          <ToolButton disabled={busy} onClick={() => void guard(() => downloadContractPdf(awardId, contract.reference))}><Download size={16} aria-hidden="true" />{contract.document ? 'PDF à signer' : 'Télécharger le PDF'}</ToolButton>
          {contract.document && contract.document.status === 'approved' && <ToolButton disabled={busy} onClick={() => void guard(async () => { window.open(await signedDocumentUrl(contract.document!.id), '_blank', 'noopener,noreferrer'); })}><Download size={16} aria-hidden="true" />Document signé</ToolButton>}
          {contract.canEdit && <ToolButton disabled={busy} onClick={() => setEditing(true)}>Modifier</ToolButton>}
        </div>}
        {contract.dao && <Signatures contract={contract} />}
        <Signing data={data} contract={contract} busy={busy} run={run} guard={guard} />
        {(data.canAmend || Boolean(data.amendments?.length)) && <Amendments data={data} busy={busy} run={run} guard={guard} />}
      </>}
      <p className="text-xs text-ink/60">{form && data.daoSigner ? 'Aucun effet automatique sur les paiements ou les travaux.' : contract?.dao ? 'Contrat entre le Client, l’Artisan et D.A.O. : D.A.O. donne un avis sur les étapes et ne garde jamais l’argent. Aucun effet automatique sur les paiements ou les travaux.' : <>Contrat entre le Client et l’Artisan : D.A.O. fournit le modèle et garde le document, sans être partie au contrat ni certifier les signatures. Aucun effet automatique sur les paiements ou les travaux.</>}</p>
    </Card>
    {contract && <History contract={contract} amendments={data.amendments ?? []} />}
  </div>;
}

/** Dernier avenant signé qui change le montant : le contrat d'origine garde le sien. */
const latestAmendment = (items: WorkContract[] = []) => items.filter(item => item.state === 'dao_signed' || item.state === 'confirmed').sort((a, b) => b.content.amendment!.number - a.content.amendment!.number)[0]?.content ?? null;

function Summary({ content, amended }: { content: WorkContractContent; amended: WorkContractContent | null }) {
  const line = (name: ReactNode, value: string, strong = false, wide = false) => <div className={cn('min-w-0', wide && 'max-lg:hidden')}><dt className="text-xs text-ink/60">{name}</dt><dd className={cn('mt-0.5 break-words text-ink', strong ? 'font-bold tabular-nums sm:text-lg' : 'font-semibold')}>{value}</dd></div>;
  return <dl className="grid grid-cols-3 gap-x-3 rounded-field border border-deck-line px-3 py-2.5 text-sm sm:p-3.5 lg:grid-cols-4">
    {line('Client', content.clientName ?? 'À compléter')}
    {line('Artisan', content.contractorName ?? 'À compléter')}
    {line(content.lots.length > 1 ? 'Lots' : 'Lot', content.lots.map(lot => lot.title).join(', '), false, true)}
    {line(content.changesMillimes === '0' ? 'Montant' : <>Montant<span className="max-sm:hidden">, modifications comprises</span></>, formatMillimes(content.totalMillimes), true)}
    {amended && amended.totalMillimes !== content.totalMillimes && <div className="col-span-full mt-2 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-deck-line pt-2"><dt className="text-xs text-ink/60">Montant à jour, avenant n° {amended.amendment!.number} compris</dt><dd className="font-bold tabular-nums text-ink sm:text-lg">{formatMillimes(amended.totalMillimes)}</dd></div>}
  </dl>;
}

function PrepareForm({ initial, terms, replacing, dao, startWithDao, busy, onSubmit, onCancel }: { initial: string; terms: boolean; replacing: boolean; dao: WorkContractSnapshot['daoSigner']; startWithDao: boolean; busy: boolean; onSubmit: (clauses: string, withDao: boolean) => Promise<void>; onCancel?: () => void }) {
  const [clauses, setClauses] = useState(initial), [three, setThree] = useState(startWithDao);
  const withDao = Boolean(dao) && three;
  return <form className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" aria-label="Préparer le contrat" onSubmit={event => { event.preventDefault(); if (!busy) void onSubmit(clauses.trim(), withDao); }}>
    <p className="text-sm text-ink/80">Le PDF reprend les lots et le montant attribués{terms ? ', avec les dates et les échéances que vous avez acceptées tous les deux' : '. Les dates et le paiement restent à compléter à la main'}.</p>
    {dao && <fieldset><legend className="mb-1.5 text-xs font-semibold text-ink/75">Qui signe ?</legend><div className="grid gap-2 sm:grid-cols-2">{([[true, 'Client, Artisan et D.A.O.', 'D.A.O. vérifie tout, puis signe en dernier.'], [false, 'Client et Artisan', 'Contrat simple à deux, sans D.A.O.']] as const).map(([value, title, help]) => <label key={title} className={cn('flex cursor-pointer items-start gap-2.5 rounded-field border p-3 text-sm', three === value ? 'border-vif bg-deck-open' : 'border-deck-line')}>
      <input type="radio" name="contract-parties" className="mt-0.5 h-4 w-4 flex-none accent-vif" checked={three === value} disabled={busy} onChange={() => setThree(value)} /><span className="min-w-0"><strong className="text-ink">{title}</strong><span className="block text-xs text-ink/65">{help}</span></span></label>)}</div></fieldset>}
    <label className={label}>Conditions particulières (facultatif)<textarea className={cn(field, 'min-h-20 sm:min-h-24')} maxLength={4000} value={clauses} disabled={busy} onChange={event => setClauses(event.target.value)} placeholder="Accès au chantier, nettoyage, matériaux fournis par le Client…" /></label>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy}>{busy ? 'Préparation…' : replacing ? 'Enregistrer la nouvelle version' : 'Préparer le contrat'}</Primary>{onCancel && <ToolButton disabled={busy} onClick={onCancel}>Annuler</ToolButton>}</div>
  </form>;
}

function History({ contract, amendments }: { contract: WorkContract; amendments: WorkContract[] }) {
  const lines = [contract, ...amendments].flatMap(item => item.events.map(event => ({ ...event, amendment: item.content.amendment?.number ?? null }))).map((event, order) => ({ ...event, order })).sort((a, b) => b.at.localeCompare(a.at) || b.order - a.order);
  return <Card className="p-3.5 sm:p-6"><h2 className="text-[15px] font-bold text-ink">Historique</h2>
    <ol className="mt-2 divide-y divide-deck-line text-sm">{lines.map(event => { const text = (event.amendment ? amendmentEvent[event.event] : null) ?? contractEvent[event.event]; return <li key={event.order} className="flex justify-between gap-x-4 py-2.5 text-ink">
      <span className="min-w-0">{event.amendment && <span className="block text-xs font-semibold text-teal">Avenant n° {event.amendment}</span>}{/^E/.test(text ?? '') ? text : `${roleName[event.role]} ${text ?? event.event}`}{event.reason ? <span className="block text-ink/65">{event.reason}</span> : null}</span>
      <time dateTime={event.at} className="flex-none tabular-nums text-ink/60">{day(event.at)}</time></li>; })}</ol>
  </Card>;
}
