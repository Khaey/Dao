'use client';

import { primaryAction } from '../ui/primary-action';
// Signatures d'un contrat de travaux ou d'un avenant : mêmes étapes, mêmes droits. Un avenant se signe comme le contrat qu'il modifie.
import { useState } from 'react';
import { Check, Download, Laptop, Printer, Upload } from 'lucide-react';
import { cn } from '../../lib/utils';
import { roleName, WORK_CONTRACTS_API, type WorkContract, type WorkContractSnapshot } from '../../lib/work-contract';
import { PROJECT_FILE_ACCEPT, projectFileMime, signedDocumentUrl, uploadSignedProjectFile } from '../documents/dossier-model';
import { day, Primary, ReasonForm } from '../payments/parts';
import { StatusBadge, ToolButton } from '../ui';
import { workItemsApi } from '../work-items/workItemsApi';

export type Run = (body: Record<string, unknown>, done: string) => Promise<boolean>;
export type Guard = (work: () => Promise<void>) => Promise<boolean>;
export const note = 'rounded-field border border-deck-line border-l-4 bg-transparent px-3.5 py-2.5 text-sm text-ink';

/** Trois signatures dans l'ordre : le Client et l'Artisan, puis D.A.O. après vérification. */
export function Signatures({ contract }: { contract: WorkContract }) {
  const { state, document: doc, content } = contract; const dao = contract.dao!;
  const both = ['confirmed', 'dao_review', 'dao_to_fix', 'dao_signed'].includes(state);
  const party = (role: 'client' | 'contractor') => both ? 'Signé' : state === 'to_confirm' ? doc?.role === role ? 'Signé' : 'À confirmer' : 'À signer';
  const steps: Array<[string, string, string]> = [['Client', content.clientName ?? 'À compléter', party('client')], ['Artisan', content.contractorName ?? 'À compléter', party('contractor')],
    ['D.A.O.', `${dao.signer.name}, ${dao.signer.quality.toLowerCase()}`, state === 'dao_signed' ? 'Signé' : state === 'dao_review' ? 'Vérification' : state === 'dao_to_fix' ? 'À corriger' : 'Signe en dernier']];
  return <ol aria-label="Signatures" data-testid="signatures" className="grid grid-cols-3 divide-x divide-deck-line rounded-field border border-deck-line">{steps.map(([who, name, status], index) => { const done = status === 'Signé', now = !done && status !== 'Signe en dernier'; return <li key={who} className="min-w-0 px-2.5 py-2.5 text-xs text-ink sm:flex sm:items-center sm:gap-3 sm:px-3.5">
    <span aria-hidden="true" className={cn('grid h-7 w-7 flex-none place-items-center rounded-full text-xs font-bold max-sm:mb-1.5', done ? 'bg-deck-green text-white' : now ? 'bg-vif text-white' : 'border border-deck-line text-ink/60')}>{done ? <Check size={15} /> : index + 1}</span>
    <span className="min-w-0"><strong className="block text-sm">{who}</strong><span className="block truncate text-ink/65 max-sm:hidden">{name}</span><span className={cn('block font-semibold', now ? 'text-teal' : 'text-ink/65')}>{status}</span></span></li>; })}</ol>;
}

export function Signing({ data, contract, busy, run, guard }: { data: WorkContractSnapshot; contract: WorkContract; busy: boolean; run: Run; guard: (work: () => Promise<void>) => Promise<boolean> }) {
  const [asking, setAsking] = useState<'dispute' | 'withdraw' | null>(null);
  const [sending, setSending] = useState(false);
  const me = data.viewerRole; const other = me === 'client' ? 'contractor' : 'client';
  const doc = contract.document; const amendment = contract.content.amendment;
  const it = amendment ? 'l’avenant' : 'le contrat', final = amendment ? 'Avenant final' : 'Contrat final';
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
      : <div className="space-y-2.5 text-sm text-ink"><p>{amendment ? 'Retirer cet avenant ? Le contrat signé reste valable, sans changement.' : 'Retirer ce contrat ? Le chantier continue normalement et vous pourrez en préparer un autre.'}</p><div className="flex flex-wrap gap-2"><Primary type="button" disabled={busy} onClick={async () => { if (await run({ action: 'withdraw', contractId: contract.id }, amendment ? 'Avenant retiré. Le contrat signé reste valable.' : 'Contrat retiré. Le chantier continue sans contrat.')) setAsking(null); }}>{amendment ? 'Retirer l’avenant' : 'Retirer le contrat'}</Primary><ToolButton disabled={busy} onClick={() => setAsking(null)}>Annuler</ToolButton></div></div>}
  </div>;

  if (contract.state === 'dao_review') return <p className={cn(note, 'border-l-deck-amber')}>Le Client et l’Artisan ont signé. {contract.dao!.signer.name} vérifie {it}, puis signe pour D.A.O. Vous serez prévenu.</p>;
  if (contract.state === 'dao_signed') return <div className={cn(note, 'space-y-2.5 border-l-deck-green p-3.5')}><p>{amendment ? 'Avenant signé' : 'Contrat signé'} par les trois parties. {contract.dao!.signer.name}, {contract.dao!.signer.quality.toLowerCase()} de {contract.dao!.signer.company}, a signé le {day(contract.dao!.signedAt)}.</p>
    {contract.dao!.documentId && <Primary type="button" disabled={busy} onClick={() => void guard(async () => { window.open(await signedDocumentUrl(contract.dao!.documentId!), '_blank', 'noopener,noreferrer'); })}><Download size={16} aria-hidden="true" />{final}</Primary>}</div>;

  if (contract.state === 'confirmed') return <p className={cn(note, 'border-l-deck-green')}>Le Client et l’Artisan ont tous les deux confirmé le document signé{doc ? `, déposé le ${day(doc.at)}` : ''}.</p>;

  if (contract.state === 'to_confirm' && doc) return <div className={cn(note, 'space-y-2.5 border-l-deck-amber p-3.5')} data-testid="contract-answer">
    <p>{roleName[doc.role]} a déposé « {doc.name} » le {day(doc.at)}. {doc.role === me ? `En attente de la réponse de ${other === 'client' ? 'votre Client' : 'l’Artisan'}.`
      : doc.status === 'approved' ? 'Ouvrez-le et vérifiez les deux signatures avant de confirmer.' : doc.status === 'rejected' ? 'Le contrôle a refusé ce fichier : demandez-en un autre.' : 'Le fichier est en cours de contrôle : vous pourrez l’ouvrir dans un instant.'}</p>
    <div className="flex flex-wrap gap-2">
      {contract.canConfirm && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'confirm', contractId: contract.id }, amendment ? 'Document confirmé : l’avenant est reconnu par les deux parties.' : 'Document confirmé : le contrat papier est reconnu par les deux parties.')}>Confirmer ce document</Primary>}
      {contract.canDispute && <ToolButton disabled={busy} onClick={() => setAsking('dispute')}>Contester</ToolButton>}
      {contract.canDeposit && <Deposit busy={busy} text="Remplacer le document" onFile={deposit} />}
      {contract.canWithdraw && <ToolButton disabled={busy} onClick={() => setAsking('withdraw')}>{amendment ? 'Retirer l’avenant' : 'Retirer le contrat'}</ToolButton>}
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
    <div className={cn('grid gap-3', !amendment && 'md:grid-cols-2')}>
      <div className={box} data-testid="sign-paper"><p className="flex items-center gap-2 font-bold"><Printer size={18} aria-hidden="true" className="text-vif" />Sur papier</p>
        <p className="flex-1 text-ink/75">Imprimez le PDF, signez tous les deux, puis déposez la photo ou le scan. L’autre partie le confirme{contract.dao ? ', puis D.A.O. vérifie et signe' : ''}.</p>
        {contract.canDeposit && <Deposit primary busy={busy} text={amendment ? 'Déposer l’avenant signé' : 'Déposer le contrat signé'} onFile={deposit} />}</div>
      {!amendment && <div className={box} data-testid="sign-online"><p className="flex flex-wrap items-center gap-2 font-bold"><Laptop size={18} aria-hidden="true" className="text-vif" />En ligne{data.esign.available && data.esign.test && !contract.dao && <StatusBadge vivid tone="waiting">Essai</StatusBadge>}</p>
        {!data.esign.available || contract.dao ? <p className="text-ink/75">Pas encore ouverte. En attendant, signez sur papier.</p>
          : sending ? <><p className="flex-1 text-ink/75">Dropbox Sign recevra le contrat, vos deux noms et vos adresses e-mail, puis écrira à l’Artisan et ensuite au Client. Cet essai n’a <strong>aucune valeur juridique</strong>.</p>
            <div className="flex flex-wrap gap-2"><Primary type="button" disabled={busy} onClick={async () => { await run({ ...online, action: 'esign_send' }, 'Essai envoyé : l’Artisan reçoit l’e-mail en premier.'); setSending(false); }}>{busy ? 'Envoi…' : 'Envoyer l’essai'}</Primary><ToolButton disabled={busy} onClick={() => setSending(false)}>Annuler</ToolButton></div></>
          : <><p className="flex-1 text-ink/75">Chacun signe depuis un lien reçu par e-mail, l’Artisan puis le Client. Pour l’instant, c’est un essai <strong>sans valeur juridique</strong>.</p>
            {contract.canEsign && <div><ToolButton disabled={busy} onClick={() => setSending(true)}>Essayer la signature en ligne</ToolButton></div>}</>}</div>}
    </div>
    {contract.canWithdraw && <button type="button" disabled={busy} onClick={() => setAsking('withdraw')} className="inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline">{amendment ? 'Retirer cet avenant' : 'Retirer ce contrat'}</button>}
  </div>;
}

function Deposit({ busy, text, primary = false, onFile }: { busy: boolean; text: string; primary?: boolean; onFile: (file: File) => Promise<void> }) {
  return <label className={cn('inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-field px-4 text-sm font-bold focus-within:ring-4 focus-within:ring-teal/15', primary ? primaryAction : 'border border-deck-line text-ink hover:bg-sand', busy && 'pointer-events-none opacity-60')}>
    <Upload size={16} aria-hidden="true" />{busy ? 'Envoi…' : text}
    <input type="file" aria-label={text} className="sr-only" accept={PROJECT_FILE_ACCEPT.replace(',.dwg', '')} disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void onFile(file); }} />
  </label>;
}
