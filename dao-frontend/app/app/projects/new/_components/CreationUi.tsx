'use client';
import { formatTndUnits } from '../../../../../lib/money';

import { ChevronDown } from 'lucide-react';
import { cn } from '../../../../../lib/utils';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { primaryAction } from '../../_components/ProjectUi';

/*
 * UX S2 (#203) — primitives propres à la création de chantier Client.
 * Mêmes règles que S1 : un H1, une action principale par étape, cibles 44 px,
 * erreurs reliées aux champs (aria-invalid + aria-describedby), aucun code brut.
 */

/** Retour : `backHref` (lien) ou `onBack` (bouton). Sans l'un ni l'autre, pas de retour : on n'expose aucun lien qui perdrait la saisie en cours. */
export function CreationHeader({ title, description, onBack, backHref, backLabel = 'Mes chantiers' }: { title: string; description: string; onBack?: () => void; backHref?: string; backLabel?: string }) {
  return <ProjectHero slim photo="/simulateur/chantier.webp" title={title} titleId="creation-title" as="h1" back={onBack ? { onClick: onBack, label: backLabel } : backHref ? { href: backHref, label: backLabel } : undefined}>{description}</ProjectHero>;
}

/** Champ avec libellé, aide et erreur reliées. Le libellé visible reste celui des E2E. */
export function Field({ id, label, hint, error, optional, className, children }: { id: string; label: string; hint?: string; error?: string; optional?: boolean; className?: string; children: React.ReactNode }) {
  return <div className={cn('min-w-0', className)}>
    <label htmlFor={id} className="block text-sm font-semibold text-ink">{label}{optional && <span className="ml-1.5 text-xs font-medium text-ink/65">facultatif</span>}</label>
    <div className="mt-2">{children}</div>
    {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-xs leading-relaxed text-ink/65">{hint}</p>}
    {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-red-700">{error}</p>}
  </div>;
}

/** Props ARIA d'un contrôle selon son état d'erreur et la présence d'une aide. */
export const describe = (id: string, error?: string, hint?: string) => ({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined });

export const controlClass = (error?: string) => cn('min-h-11 w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-ink transition placeholder:text-ink/45 focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:bg-sand disabled:text-ink/55', error ? 'border-red-300 focus:border-red-500 focus:ring-red-100' : 'border-black/10 focus:border-teal focus:ring-teal/10');

export function Panel({ title, description, children, className }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return <section className={cn('rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(23,32,42,0.04)] sm:p-7', className)}>
    <div className="border-b border-black/[0.06] pb-4"><h2 className="text-lg font-bold tracking-tight text-ink sm:text-xl">{title}</h2>{description && <p className="mt-1 text-sm leading-relaxed text-ink/70">{description}</p>}</div>
    <div className="pt-5">{children}</div>
  </section>;
}

/** Tout ce qui est facultatif tient derrière une seule ligne, fermée au départ. */
export function MoreDetails({ title, text, children, className }: { title: string; text?: string; children: React.ReactNode; className?: string }) {
  return <details className={cn('group rounded-xl border border-black/[0.08] px-4 [&_summary::-webkit-details-marker]:hidden', className)}>
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><span className="min-w-0">{title}<span className="ms-1.5 text-xs font-medium text-ink/65">facultatif</span>{text && <span className="mt-0.5 block text-xs font-medium text-ink/65">{text}</span>}</span><ChevronDown size={18} aria-hidden="true" className="shrink-0 text-ink/50 transition group-open:rotate-180 motion-reduce:transition-none" /></summary>
    <div className="grid gap-5 pb-5 pt-2">{children}</div>
  </details>;
}

/** Va au champ en erreur, en ouvrant les précisions s'il s'y trouve. */
export function focusField(id: string) {
  window.setTimeout(() => {
    const field = document.getElementById(id);
    for (let block = field?.closest('details'); block; block = block.parentElement?.closest('details')) block.open = true;
    field?.focus();
  }, 0);
}

/** Un seul bouton principal, en bas de l'écran sur téléphone, toujours au-dessus de la bulle d'aide. */
export function CreateAction({ busy }: { busy: boolean }) {
  return <div className="mt-auto pt-6 sm:flex sm:justify-end"><button type="submit" className={cn(primaryAction, 'w-full sm:w-auto')} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Création…' : 'Créer mon chantier'}</button></div>;
}

/** Écran de création : occupe au moins la hauteur du téléphone. */
export const creationScreen = 'mx-auto flex min-h-[calc(100dvh-10rem)] max-w-3xl flex-col gap-6 sm:block sm:min-h-0 sm:space-y-6';
export const creationForm = 'flex flex-1 flex-col rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(23,32,42,0.04)] sm:p-7 max-sm:pb-10';

export function FormAlert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{children}</p>;
}

export const formatTnd = (value: string) => value.trim() === '' || !Number.isFinite(Number(value)) ? '' : formatTndUnits(Number(value));
