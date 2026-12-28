'use client';

// #900 — Contrat de travaux facultatif d'une attribution : préparer, signer sur papier ou en ligne, déposer, confirmer.
// À trois parties, D.A.O. vérifie et signe en dernier ; à deux, elle n'est pas partie. Un essai de signature en ligne n'est jamais présenté comme un contrat signé.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, Download, FileSignature, Laptop, Printer, Upload } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatMillimes } from '../../lib/money';
import { contractEvent, contractState, downloadContractPdf, roleName, WORK_CONTRACTS_API, type WorkContract, type WorkContractContent, type WorkContractSnapshot } from '../../lib/work-contract';
import { PROJECT_FILE_ACCEPT, projectFileMime, signedDocumentUrl, uploadSignedProjectFile } from '../documents/dossier-model';
import { day, field, label, Primary, ReasonForm } from '../payments/parts';
import ProjectHero from '../project-tabs/ProjectHero';
import { Card, StatusBadge, ToolButton } from '../ui';
import { WorkItemsError, workItemKey, workItemsApi } from '../work-items/workItemsApi';

type Run = (body: Record<string, unknown>, done: string) => Promise<boolean>;
const note = 'rounded-field border border-deck-line border-l-4 bg-transparent px-3.5 py-2.5 text-sm text-ink';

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
  return <div className="space-y-4" data-testid="work-contract">
    {hero}
    {message && <p role="status" className={cn(note, 'border-l-deck-green')}>{message}</p>}
    {error && <p role="alert" className="rounded-field border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
    <Card className="space-y-3 p-3 sm:space-y-4 sm:p-6">
      <div className="flex items-center justify-between gap-2.5 rounded-r-field border-l-4 border-vif bg-deck-open px-3 py-2 sm:py-3">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold text-ink"><FileSignature size={18} aria-hidden="true" className="flex-none text-vif" /><span className="min-w-0">{content.projectTitle ?? 'Chantier'}<span className="block text-xs font-normal text-ink/65">{content.lots.map(lot => lot.title).join(' · ')}{contract && <> · {contract.reference}<span className="max-sm:hidden"> · préparé le {day(contract.preparedAt)}</span></>}</span></span></h2>
        <StatusBadge vivid tone={contractState[contract?.state ?? 'none'].tone}><span className="max-sm:hidden">{contractState[contract?.state ?? 'none'].label}</span><span className="sm:hidden">{contractState[contract?.state ?? 'none'].short ?? contractState[contract?.state ?? 'none'].label}</span></StatusBadge>
      </div>
      <Summary content={content} />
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
      </>}
      <p className="text-xs text-ink/60">{form && data.daoSigner ? 'Aucun effet automatique sur les versements ou les travaux.' : contract?.dao ? 'Contrat entre le Client, l’Artisan et D.A.O. : D.A.O. donne un avis sur les étapes et ne garde jamais l’argent. Aucun effet automatique sur les versements ou les travaux.' : <>Contrat entre le Client et l’Artisan : D.A.O. fournit le modèle et garde le document, sans être partie au contrat ni certifier les signatures. Aucun effet automatique sur les versements ou les travaux.</>}</p>
    </Card>
    {contract && <History contract={contract} />}
  </div>;
}

function Summary({ content }: { content: WorkContractContent }) {
  const line = (name: ReactNode, value: string, strong = false, wide = false) => <div className={cn('min-w-0', wide && 'max-lg:hidden')}><dt className="text-xs text-ink/60">{name}</dt><dd className={cn('mt-0.5 break-words text-ink', strong ? 'font-bold tabular-nums sm:text-lg' : 'font-semibold')}>{value}</dd></div>;
  return <dl className="grid grid-cols-3 gap-x-3 rounded-field border border-deck-line px-3 py-2.5 text-sm sm:p-3.5 lg:grid-cols-4">
    {line('Client', content.clientName ?? 'À compléter')}
    {line('Artisan', content.contractorName ?? 'À compléter')}
    {line(content.lots.length > 1 ? 'Lots' : 'Lot', content.lots.map(lot => lot.title).join(', '), false, true)}
    {line(content.changesMillimes === '0' ? 'Montant' : <>Montant<span className="max-sm:hidden">, modifications comprises</span></>, formatMillimes(content.totalMillimes), true)}
  </dl>;
}

/** Trois signatures dans l'ordre : le Client et l'Artisan, puis D.A.O. après vérification. */
function Signatures({ contract }: { contract: WorkContract }) {
  const { state, document: doc, content } = contract; const dao = contract.dao!;
  const both = ['confirmed', 'dao_review', 'dao_to_fix', 'dao_signed'].includes(state);
  const party = (role: 'client' | 'contractor') => both ? 'Signé' : state === 'to_confirm' ? doc?.role === role ? 'Signé' : 'À confirmer' : 'À signer';
  const steps: Array<[string, string, string]> = [['Client', content.clientName ?? 'À compléter', party('client')], ['Artisan', content.contractorName ?? 'À compléter', party('contractor')],
    ['D.A.O.', `${dao.signer.name}, ${dao.signer.quality.toLowerCase()}`, state === 'dao_signed' ? 'Signé' : state === 'dao_review' ? 'Vérification' : state === 'dao_to_fix' ? 'À corriger' : 'Signe en dernier']];
  return <ol aria-label="Signatures" data-testid="signatures" className="grid grid-cols-3 divide-x divide-deck-line rounded-field border border-deck-line">{steps.map(([who, name, status], index) => { const done = status === 'Signé', now = !done && status !== 'Signe en dernier'; return <li key={who} className="min-w-0 px-2.5 py-2.5 text-xs text-ink sm:flex sm:items-center sm:gap-3 sm:px-3.5">
    <span aria-hidden="true" className={cn('grid h-7 w-7 flex-none place-items-center rounded-full text-xs font-bold max-sm:mb-1.5', done ? 'bg-deck-green text-white' : now ? 'bg-vif text-white' : 'border border-deck-line text-ink/60')}>{done ? <Check size={15} /> : index + 1}</span>
    <span className="min-w-0"><strong className="block text-sm">{who}</strong><span className="block truncate text-ink/65 max-sm:hidden">{name}</span><span className={cn('block font-semibold', now ? 'text-teal' : 'text-ink/65')}>{status}</span></span></li>; })}</ol>;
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

function Signing({ data, contract, busy, run, guard }: { data: WorkContractSnapshot; contract: WorkContract; busy: boolean; run: Run; guard: (work: () => Promise<void>) => Promise<boolean> }) {
  const [asking, setAsking] = useState<'dispute' | 'withdraw' | null>(null);
  const [sending, setSending] = useState(false);
  const me = data.viewerRole; const other = me === 'client' ? 'contractor' : 'client';
  const doc = contract.document;
  const online = { action: '', contractId: contract.id, viewAwardId: data.awardId };
  async function deposit(file: File) {
    let documentId = '';
    const ok = await guard(async () => {
      const prepared = await workItemsApi<{ documentId: string; path: string; token: string }>(WORK_CONTRACTS_API, { action: 'upload', contractId: contract.id, name: file.name, mime: projectFileMime(file), size: file.size });
      await uploadSignedProjectFile(prepared.path, prepared.token, file);
      documentId = prepared.documentId;
    });
    if (ok) await run({ action: 'deposit', contractId: contract.id, documentId }, `Document déposé. ${roleName[other]} doit maintenant le confirmer.`);
  }

  if (asking) return <div className="rounded-field border border-deck-line border-l-4 border-l-deck-amber p-3.5">
    {asking === 'dispute'
      ? <ReasonForm title="Qu’est-ce qui ne va pas dans ce document ?" submit="Contester" busy={busy} onCancel={() => setAsking(null)} onSubmit={async reason => { if (await run({ action: 'dispute', contractId: contract.id, reason }, 'Document contesté. Un nouveau document signé peut être déposé.')) setAsking(null); }} />
      : <div className="space-y-2.5 text-sm text-ink"><p>Retirer ce contrat ? Le chantier continue normalement et vous pourrez en préparer un autre.</p><div className="flex flex-wrap gap-2"><Primary type="button" disabled={busy} onClick={async () => { if (await run({ action: 'withdraw', contractId: contract.id }, 'Contrat retiré. Le chantier continue sans contrat.')) setAsking(null); }}>Retirer le contrat</Primary><ToolButton disabled={busy} onClick={() => setAsking(null)}>Annuler</ToolButton></div></div>}
  </div>;

  if (contract.state === 'dao_review') return <p className={cn(note, 'border-l-deck-amber')}>Le Client et l’Artisan ont signé. {contract.dao!.signer.name} vérifie le contrat, puis signe pour D.A.O. Vous serez prévenu.</p>;
  if (contract.state === 'dao_signed') return <div className={cn(note, 'space-y-2.5 border-l-deck-green p-3.5')}><p>Contrat signé par les trois parties. {contract.dao!.signer.name}, {contract.dao!.signer.quality.toLowerCase()} de {contract.dao!.signer.company}, a signé le {day(contract.dao!.signedAt)}.</p>
    {contract.dao!.documentId && <Primary type="button" disabled={busy} onClick={() => void guard(async () => { window.open(await signedDocumentUrl(contract.dao!.documentId!), '_blank', 'noopener,noreferrer'); })}><Download size={16} aria-hidden="true" />Contrat final</Primary>}</div>;

  if (contract.state === 'confirmed') return <p className={cn(note, 'border-l-deck-green')}>Le Client et l’Artisan ont tous les deux confirmé le document signé{doc ? `, déposé le ${day(doc.at)}` : ''}.</p>;

  if (contract.state === 'to_confirm' && doc) return <div className={cn(note, 'space-y-2.5 border-l-deck-amber p-3.5')} data-testid="contract-answer">
    <p>{roleName[doc.role]} a déposé « {doc.name} » le {day(doc.at)}. {doc.role === me ? `En attente de la réponse de ${other === 'client' ? 'votre Client' : 'l’Artisan'}.`
      : doc.status === 'approved' ? 'Ouvrez-le et vérifiez les deux signatures avant de confirmer.' : doc.status === 'rejected' ? 'Le contrôle a refusé ce fichier : demandez-en un autre.' : 'Le fichier est en cours de contrôle : vous pourrez l’ouvrir dans un instant.'}</p>
    <div className="flex flex-wrap gap-2">
      {contract.canConfirm && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'confirm', contractId: contract.id }, 'Document confirmé : le contrat papier est reconnu par les deux parties.')}>Confirmer ce document</Primary>}
      {contract.canDispute && <ToolButton disabled={busy} onClick={() => setAsking('dispute')}>Contester</ToolButton>}
      {contract.canDeposit && <Deposit busy={busy} text="Remplacer le document" onFile={deposit} />}
      {contract.canWithdraw && <ToolButton disabled={busy} onClick={() => setAsking('withdraw')}>Retirer le contrat</ToolButton>}
    </div>
  </div>;

  if (contract.state === 'esign_sent' || contract.state === 'esign_sending') return <div className={cn(note, 'space-y-2.5 border-l-deck-amber p-3.5')}>
    <p><strong>Essai, sans valeur juridique.</strong> {contract.state === 'esign_sending' ? 'L’envoi est en cours.' : data.esignSigned === 1 ? 'L’Artisan a signé l’essai ; au tour du Client.' : 'L’Artisan reçoit l’e-mail en premier, puis le Client.'}</p>
    <div className="flex flex-wrap gap-2">
      {contract.canEsignRefresh && <Primary type="button" disabled={busy} onClick={() => void run({ ...online, action: 'esign_refresh' }, 'État de l’essai mis à jour.')}>Voir où en est l’essai</Primary>}
      {contract.canEsignCancel && <ToolButton disabled={busy} onClick={() => void run({ action: 'esign_cancel', contractId: contract.id }, 'Essai arrêté.')}>Arrêter l’essai</ToolButton>}
    </div>
  </div>;

  const box = 'flex min-w-0 flex-col gap-2.5 rounded-field border border-deck-line p-3.5 text-sm text-ink';
  return <div className="space-y-3">
    {contract.state === 'dao_to_fix' && <p className={cn(note, 'border-l-red-600')}><strong>D.A.O. demande une correction :</strong> {contract.dao!.note} Déposez ensuite un nouveau document signé.</p>}
    {contract.state === 'disputed' && <p className={cn(note, 'border-l-red-600')}>Document contesté : {[...contract.events].reverse().find(event => event.event === 'disputed')?.reason}</p>}
    {contract.state === 'esign_tested' && <p className={cn(note, 'border-l-deck-amber')}>L’essai en ligne est terminé. Il n’a <strong>aucune valeur juridique</strong> : pour un vrai contrat, signez sur papier.</p>}
    <h3 className="text-[15px] font-bold text-ink">Comment signer ?</h3>
    <div className="grid gap-3 md:grid-cols-2">
      <div className={box} data-testid="sign-paper"><p className="flex items-center gap-2 font-bold"><Printer size={18} aria-hidden="true" className="text-vif" />Sur papier</p>
        <p className="flex-1 text-ink/75">Imprimez le PDF, signez tous les deux, puis déposez la photo ou le scan. L’autre partie le confirme{contract.dao ? ', puis D.A.O. vérifie et signe' : ''}.</p>
        {contract.canDeposit && <Deposit primary busy={busy} text="Déposer le contrat signé" onFile={deposit} />}</div>
      <div className={box} data-testid="sign-online"><p className="flex flex-wrap items-center gap-2 font-bold"><Laptop size={18} aria-hidden="true" className="text-vif" />En ligne{data.esign.available && data.esign.test && !contract.dao && <StatusBadge vivid tone="waiting">Essai</StatusBadge>}</p>
        {!data.esign.available || contract.dao ? <p className="text-ink/75">Pas encore ouverte. En attendant, signez sur papier.</p>
          : sending ? <><p className="flex-1 text-ink/75">Dropbox Sign recevra le contrat, vos deux noms et vos adresses e-mail, puis écrira à l’Artisan et ensuite au Client. Cet essai n’a <strong>aucune valeur juridique</strong>.</p>
            <div className="flex flex-wrap gap-2"><Primary type="button" disabled={busy} onClick={async () => { await run({ ...online, action: 'esign_send' }, 'Essai envoyé : l’Artisan reçoit l’e-mail en premier.'); setSending(false); }}>{busy ? 'Envoi…' : 'Envoyer l’essai'}</Primary><ToolButton disabled={busy} onClick={() => setSending(false)}>Annuler</ToolButton></div></>
          : <><p className="flex-1 text-ink/75">Chacun signe depuis un lien reçu par e-mail, l’Artisan puis le Client. Pour l’instant, c’est un essai <strong>sans valeur juridique</strong>.</p>
            {contract.canEsign && <div><ToolButton disabled={busy} onClick={() => setSending(true)}>Essayer la signature en ligne</ToolButton></div>}</>}</div>
    </div>
    {contract.canWithdraw && <button type="button" disabled={busy} onClick={() => setAsking('withdraw')} className="inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline">Retirer ce contrat</button>}
  </div>;
}

function Deposit({ busy, text, primary = false, onFile }: { busy: boolean; text: string; primary?: boolean; onFile: (file: File) => Promise<void> }) {
  return <label className={cn('inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-field px-4 text-sm font-bold focus-within:ring-4 focus-within:ring-teal/15', primary ? 'bg-vif text-white hover:bg-teal' : 'border border-deck-line text-ink hover:bg-sand', busy && 'pointer-events-none opacity-60')}>
    <Upload size={16} aria-hidden="true" />{busy ? 'Envoi…' : text}
    <input type="file" aria-label={text} className="sr-only" accept={PROJECT_FILE_ACCEPT.replace(',.dwg', '')} disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void onFile(file); }} />
  </label>;
}

function History({ contract }: { contract: WorkContract }) {
  return <Card className="p-3.5 sm:p-6"><h2 className="text-[15px] font-bold text-ink">Historique</h2>
    <ol className="mt-2 divide-y divide-deck-line text-sm">{[...contract.events].reverse().map((event, index) => <li key={index} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2.5 text-ink">
      <span className="min-w-0">{/^E/.test(contractEvent[event.event] ?? '') ? contractEvent[event.event] : `${roleName[event.role]} ${contractEvent[event.event] ?? event.event}`}{event.reason ? <span className="block text-ink/65">{event.reason}</span> : null}</span>
      <time dateTime={event.at} className="tabular-nums text-ink/60">{day(event.at)}</time></li>)}</ol>
  </Card>;
}
