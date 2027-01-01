'use client';
import { primaryAction } from './primary-action';
// #523 — Annuler une action, une seule implémentation pour tous les écrans :
//   * UndoToast : l'action est faite, « Annuler » la défait vraiment (commande serveur inverse) ;
//   * useConfirm : une question courte avant ce qui ne peut pas être défait ;
//   * useUnsavedChanges : prévenir avant de quitter une saisie non enregistrée.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Check, Undo2, X } from 'lucide-react';
import { cn } from '../../lib/utils';

const base = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-field px-4 text-sm font-semibold transition focus:outline-none focus:ring-4 focus:ring-teal/20 disabled:cursor-not-allowed disabled:opacity-50';
export const dialogAction = {
  danger: cn(base, 'bg-red-700 text-white hover:bg-red-800'),
  main: cn(base, primaryAction),
  back: cn(base, 'border border-deck-line bg-transparent text-ink hover:bg-sand'),
};

/** Fenêtre courte : en bas de l'écran sur mobile, au centre sur ordinateur. Échap et le fond la referment. */
export function ActionDialog({ title, onClose, children, actions, busy = false }: { title: string; onClose: () => void; children?: ReactNode; actions: ReactNode; busy?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = () => { if (!busy) onClose(); };
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close.current(); }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea')].filter(item => !item.hasAttribute('disabled'));
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], inside = panel.current.contains(document.activeElement);
      if (event.shiftKey ? document.activeElement === first || document.activeElement === panel.current : document.activeElement === last || !inside) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); previous?.focus?.(); };
  }, []);
  return createPortal(<div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onClick={() => close.current()}>
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={event => event.stopPropagation()}
      className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-panel border-t-4 border-vif bg-deck-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left shadow-2xl outline-none sm:rounded-panel sm:p-6">
      <h2 className="text-lg font-bold tracking-tight text-ink">{title}</h2>
      {children && <div className="mt-2 space-y-3 text-sm text-ink/75">{children}</div>}
      <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">{actions}</div>
    </div>
  </div>, document.body);
}

export type ConfirmQuestion = { title: string; text?: string; confirm: string; back?: string; danger?: boolean };

/** `const [ask, dialog] = useConfirm()` : `await ask({…})` répond vrai seulement si la personne confirme. */
export function useConfirm(): [(question: ConfirmQuestion) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<ConfirmQuestion | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  const ask = useCallback((next: ConfirmQuestion) => new Promise<boolean>(resolve => { answer.current?.(false); answer.current = resolve; setQuestion(next); }), []);
  const reply = (ok: boolean) => { answer.current?.(ok); answer.current = null; setQuestion(null); };
  return [ask, question && <ActionDialog title={question.title} onClose={() => reply(false)} actions={<>
    <button type="button" className={question.danger === false ? dialogAction.main : dialogAction.danger} onClick={() => reply(true)}>{question.confirm}</button>
    <button type="button" className={dialogAction.back} onClick={() => reply(false)}>{question.back ?? 'Retour'}</button>
  </>}>{question.text && <p>{question.text}</p>}</ActionDialog>];
}

const UNDO_MS = 12_000;
/** Message bref après une action : « Annuler » appelle la commande inverse. Il reste affiché tant qu'on le survole. */
export function UndoToast({ message, onUndo, onClose }: { message: string; onUndo: () => Promise<void> | void; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (held || busy) return;
    const timer = setTimeout(() => close.current(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [held, busy, message]);
  return createPortal(<div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[45] flex justify-center pl-4 pr-20 lg:bottom-6 lg:px-4">
    <div role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      className="pointer-events-auto flex max-w-full items-center gap-2 rounded-pill border border-vif bg-ink py-1.5 pl-4 pr-1.5 text-sm text-white shadow-xl">
      <Check size={16} aria-hidden="true" className="shrink-0 text-vif" /><span className="min-w-0 truncate">{message}</span>
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onUndo(); } finally { setBusy(false); } }}
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-pill px-3 font-bold text-[#FFA366] hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-vif disabled:opacity-60"><Undo2 size={16} aria-hidden="true" />Annuler</button>
      <button type="button" aria-label="Fermer" onClick={onClose} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pill text-white/70 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-vif"><X size={16} aria-hidden="true" /></button>
    </div>
  </div>, document.body);
}

/** Saisie non enregistrée : question avant de changer d'écran, avertissement du navigateur avant de fermer l'onglet. */
export function useUnsavedChanges(dirty: boolean, ask: (question: ConfirmQuestion) => Promise<boolean>) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')
        || link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
      event.preventDefault(); event.stopPropagation();
      void ask(LEAVE).then(ok => { if (ok) router.push(link.pathname + link.search + link.hash); });
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, ask, router]);
}
export const LEAVE: ConfirmQuestion = { title: 'Quitter sans enregistrer ?', text: 'Ce que vous venez de saisir sera perdu.', confirm: 'Quitter', back: 'Continuer la saisie' };
