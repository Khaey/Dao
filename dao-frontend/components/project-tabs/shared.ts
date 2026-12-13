import type { OfficialSubLot } from '../execution-native/OfficialSubLotsPanel';
import type { ReactNode } from 'react';
import { formatMillimes } from '../../lib/money';

export type Trade = { id: string; name_fr: string };
export type RequestView = { contractor_member_id?: string | null; id: string; status: string; created_at?: string; trade_id?: string; trade_name?: string; title?: string; scope?: string; budget_millimes?: number | null; version_no?: number; version_id?: string; sub_lots: OfficialSubLot[]; history: any[] };
export const typeLabels: Record<string, string> = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };
export const formatTnd = (millimes?: number | null) => millimes == null ? 'Non renseigné' : formatMillimes(Number(millimes));
export const formatDate = (value?: string | null) => value ? new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(new Date(value)) : 'Non renseignée';
export const moneyToMillimes = (value: string) => value === '' ? null : Math.round(Number(value) * 1000);
export const labelClass = 'block text-sm font-semibold text-ink';
export const lotLabels: Record<string, string> = { open: 'Ouvert', reserved: 'Réservé', awarded: 'Attribué', contracted: 'Sous contrat', withdrawn: 'Retiré' };
export const iconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-black/10 bg-white text-ink/65 transition hover:border-teal/40 hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:opacity-50';
export const dangerIconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-100 bg-white text-red-600 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50';
export type DecisionRow = { key: string; kind: string; subject: string; detail: string; action: ReactNode };
export type BudgetRow = { request: RequestView; index: number };
