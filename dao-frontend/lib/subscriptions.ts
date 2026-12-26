// Abonnements : types et libellés de `subscription_mine_v1` et `subscription_admin_v1`. Droits, prix et états viennent de la base.
import type { StatusTone } from '../components/ui';
import { workItemKey, workItemsApi } from '../components/work-items/workItemsApi';

export type SubscriptionProfile = 'contractor' | 'client' | 'engineering' | 'supplier';
export type PlanKey = 'free' | 'pro' | 'company';
export type Plan = { plan: PlanKey; priceMillimes: string; limit: number | null; ready: boolean };
export type SubscriptionState = 'trial' | 'paid' | 'ending' | 'grace' | 'late';
export type CurrentPlan = { plan: PlanKey; kind: 'trial' | 'paid'; endsOn: string; state: SubscriptionState };
export type SubscriptionPayment = { id: string; plan: PlanKey; months: number; amountMillimes: string; reference: string; state: 'pending' | 'confirmed' | 'rejected'; declaredAt: string; decidedAt: string | null; reason: string | null };
export type MyProfile = {
  profile: SubscriptionProfile; charged: boolean; plans: Plan[]; current: CurrentPlan | null; used: number; canTry: boolean;
  account: { holder: string; rib: string; reference: string } | null; payments: SubscriptionPayment[];
};
export type MySubscriptions = { trialDays: number; profiles: MyProfile[] };
export type SubscriberRow = { userId: string; profile: SubscriptionProfile; name: string; current: CurrentPlan | null; pending: SubscriptionPayment | null; last: SubscriptionPayment | null };
export type SubscriptionRules = { enabled: boolean; trialDays: number; reminderDays: number; graceDays: number; accountHolder: string | null; rib: string | null };
export type AdminSubscriptions = { rules: SubscriptionRules; profiles: Array<{ profile: SubscriptionProfile; charged: boolean; ready: boolean; plans: Plan[] }>; receivedMillimes: string; rows: SubscriberRow[] };

export const profileName: Record<SubscriptionProfile, { short: string; full: string }> = {
  contractor: { short: 'Artisan', full: 'Artisan et entreprise' }, client: { short: 'Client', full: 'Client' },
  engineering: { short: 'Architecte', full: 'Architecte, bureau d’études, contrôleur' }, supplier: { short: 'Fournisseur', full: 'Fournisseur et loueur' },
};
const names: Record<SubscriptionProfile, Partial<Record<PlanKey, string>>> = {
  contractor: { free: 'Découverte', pro: 'Pro', company: 'Entreprise' }, client: { free: 'Gratuit', pro: 'Suivi plus' },
  engineering: { free: 'Invité', pro: 'Pro' }, supplier: { free: 'Fiche', pro: 'Pro' },
};
export const planName = (profile: SubscriptionProfile, plan: PlanKey) => names[profile][plan] ?? plan;
/** Ce que compte la limite de la formule gratuite. */
export const limitName: Record<SubscriptionProfile, string> = { contractor: 'Offres publiques par mois', client: 'Chantiers en cours', engineering: 'Missions en même temps', supplier: '' };

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** Uniquement ce que D.A.O. fait déjà : une promesse non construite n'est pas affichée. */
export function planFeatures(profile: SubscriptionProfile, { plan, limit }: Plan): string[] {
  if (profile === 'contractor') return plan === 'free'
    ? ['Fiche professionnelle', 'Réponse à toutes les invitations', limit === null ? 'Offres illimitées sur les DAO publics' : `${count(limit, 'offre', 'offres')} par mois sur les DAO publics`, 'Suivi complet des chantiers gagnés']
    : ['Tout ce que contient Découverte', 'Offres illimitées sur les DAO publics'];
  if (profile === 'client') return plan === 'free'
    ? [limit === null ? 'Chantiers illimités' : `${count(limit, 'chantier', 'chantiers')} en cours`, 'Publication et comparaison des offres', 'Suivi, décisions, budget et preuves']
    : ['Tout ce que contient Gratuit', 'Plusieurs chantiers en même temps'];
  return plan === 'free'
    ? ['Réponse aux missions confiées', 'Études, visites et rapports', limit === null ? 'Missions illimitées' : `${count(limit, 'mission', 'missions')} en même temps`]
    : ['Tout ce que contient Invité', 'Missions illimitées en même temps'];
}

export const stateLabel: Record<SubscriptionState | 'pending' | 'free', { label: string; tone: StatusTone }> = {
  free: { label: 'Gratuit', tone: 'neutral' }, trial: { label: 'Essai', tone: 'action' }, paid: { label: 'Actif', tone: 'success' }, ending: { label: 'Bientôt terminé', tone: 'waiting' },
  grace: { label: 'Date dépassée', tone: 'waiting' }, late: { label: 'En retard', tone: 'problem' }, pending: { label: 'Virement à vérifier', tone: 'waiting' },
};
export const months = [1, 3, 12] as const;
export const monthsLabel: Record<number, string> = { 1: '1 mois', 3: '3 mois', 12: '1 an (2 mois offerts)' };
export const totalMillimes = (plan: Plan, duration: number) => String(Number(plan.priceMillimes) * (duration === 12 ? 10 : duration));
/** Date sans heure : lue telle quelle, sans décalage de fuseau. */
export const longDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
/** Formule gratuite entièrement utilisée ; faux tant que le profil n'est pas payant. */
export const isFull = (p: MyProfile) => { const limit = p.plans.find(x => x.plan === 'free')?.limit; return p.charged && !p.current && limit != null && p.used >= limit; };

export const MINE_API = '/api/subscriptions', ADMIN_API = '/api/dao/subscriptions';
export const subscriptionCommand = <T,>(api: string, body: Record<string, unknown>) => workItemsApi<T>(api, { idempotencyKey: workItemKey('abo'), ...body });
