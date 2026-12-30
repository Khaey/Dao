'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Card, ToolButton, dialogAction } from '../ui';
import ProjectHero from '../project-tabs/ProjectHero';
import { cn } from '../../lib/utils';
import { daysBetween, longDay, message } from '../../lib/supply';

export const soft = 'text-[13px] leading-snug text-[#5E584F]';
export const site = '/simulateur/construire.webp', shop = '/simulateur/chantier.webp';
export const choice = (on: boolean) => cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-field border px-3 text-sm font-semibold', on ? 'border-vif bg-deck-open/60' : 'border-deck-line');
export const selectClass = 'min-h-[46px] w-full rounded-field border border-deck-line bg-white px-3 text-sm';
export const textLink = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal';
export const H = ({ children, hint }: { children: ReactNode; hint?: ReactNode }) => <div><h2 className="text-lg font-bold tracking-tight text-ink">{children}</h2>{hint && <p className={soft}>{hint}</p>}</div>;
export const Field = ({ label, optional = false, children }: { label: string; optional?: boolean; children: ReactNode }) => <label className="block text-sm font-semibold"><span>{label}</span>{optional && <span className="font-normal text-ink/55"> (facultatif)</span>}<span className="mt-1.5 block font-normal">{children}</span></label>;
export const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-deck-line px-4 py-2 text-sm', className)}>{children}</div>;
export const Alert = ({ children }: { children: ReactNode }) => children ? <p role="alert" className="text-sm font-semibold text-red-700">{children}</p> : null;

/** Lecture d'une page : chargement, échec avec « Réessayer », puis le contenu. */
export function useRead<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setData(await read()); setError(''); } catch (problem) { setError(message(problem)); } }, [read]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}
export function Waiting({ title, back, photo, error, retry }: { title: string; back?: { href: string; label: string }; photo: string; error: string; retry: () => void }) {
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-busy={!error}><ProjectHero slim as="h1" back={back} photo={photo} title={title} />
    {error ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><Alert>{error}</Alert><ToolButton onClick={retry}>Réessayer</ToolButton></Card> : <div className="h-40 animate-pulse rounded-panel bg-black/[0.06]"><p role="status" className="sr-only">Chargement…</p></div>}</section>;
}

export const shortPeriod = (from: string, to: string) => `Du ${longDay(from)} au ${longDay(to)}, ${daysBetween(from, to)} jour${daysBetween(from, to) > 1 ? 's' : ''}`;
export type Sending = { busy: boolean; error: string; onClose: () => void };
export const buttons = ({ busy, onClose }: Sending, label: string, send: () => void, ready = true) => <><button type="button" disabled={busy || !ready} className={dialogAction.main} onClick={send}>{label}</button><button type="button" disabled={busy} className={dialogAction.back} onClick={onClose}>Fermer</button></>;
