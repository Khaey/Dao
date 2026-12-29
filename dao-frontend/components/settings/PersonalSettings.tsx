'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, BadgeCheck, Banknote, CalendarClock, ChevronRight, Globe, HandCoins, HardHat, Languages, LockKeyhole, MapPin, Phone, Smartphone, UserRound, Wallet, type LucideIcon } from 'lucide-react';
import { Card, Switch } from '../ui';
import LanguageSwitch from '../i18n/LanguageSwitch';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../lib/roles';

export type PersonalRow = { title: string; text: string; icon: LucideIcon; href?: string; control?: ReactNode; note?: ReactNode };
export type PersonalGroup = { title: string; rows: PersonalRow[] };

export function PersonalGroupCard({ title, rows }: PersonalGroup) {
  return <Card className="p-0"><h2 className="px-4 pb-2 pt-3 text-base font-bold text-ink">{title}</h2><ul className="divide-y divide-deck-line border-t border-deck-line">
    {rows.map(({ title: name, text, icon: Icon, href, control, note }) => {
      const body = <><Icon size={20} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug text-ink">{name}</span><span className="block text-[13px] leading-snug text-ink/65">{text}</span>{note}</span></>;
      return <li key={name}>{href ? <Link href={href} className="flex min-h-[52px] items-center gap-3 px-4 py-2.5 hover:bg-deck-closed">{body}<ChevronRight size={18} className="shrink-0 text-ink/45" aria-hidden="true" /></Link>
        : <div className="flex min-h-[52px] items-center gap-3 px-4 py-2.5">{body}{control}</div>}</li>;
    })}
  </ul></Card>;
}

/** Choix oui / non du professionnel, lu et enregistré par ses fonctions : la base revérifie le compte. */
function useChoice(read: string, write: string, active: boolean) {
  const [value, setValue] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { if (!active) return; let live = true;
    void supabaseBrowser().rpc(read).then(({ data, error }) => { if (!live) return; if (error || typeof data !== 'boolean') setError('Choix indisponible. Actualisez la page.'); else setValue(data); });
    return () => { live = false; };
  }, [read, active]);
  async function change() {
    const next = !value; setBusy(true); setError('');
    const { data, error } = await supabaseBrowser().rpc(write, { p_allowed: next });
    if (error || data !== next) setError('Modification non enregistrée. Réessayez.'); else setValue(next);
    setBusy(false);
  }
  return (label: string) => ({ control: <Switch checked={value === true} label={label} disabled={value === null || busy} onChange={() => void change()} />, note: error ? <span role="alert" className="block text-[13px] font-semibold text-red-700">{error}</span> : undefined });
}

export default function PersonalSettings({ roles, children }: { roles: AppRole[]; children?: ReactNode }) {
  const staff = isDaoStaff(roles), client = roles.includes('client'), artisan = roles.includes('contractor'), engineer = roles.includes('engineering');
  const counter = useChoice('my_bid_counter_preference', 'set_my_bid_counter_preference', artisan);
  const market = useChoice('my_market_prices_choice', 'set_my_market_prices_choice', artisan);
  const [subscriptions, setSubscriptions] = useState(false);
  useEffect(() => { if (staff || !roles.length) return; let live = true;
    void supabaseBrowser().rpc('subscription_menu_v1').then(({ data }: { data: unknown }) => { if (live) setSubscriptions(data === true); });
    return () => { live = false; };
  }, [staff, roles.length]);
  const mine: PersonalGroup[] = [
    ...(artisan ? [
      { title: 'Mon activité', rows: [
        { title: 'Métiers et disponibilité', text: 'Ce que vous faites, et quand vous êtes libre.', icon: CalendarClock, href: '/app/artisan/profile' },
        { title: 'Zones et coordonnées', text: 'Où vous travaillez, et ce que les Clients peuvent voir.', icon: MapPin, href: '/app/artisan/profile?section=contact' },
        { title: 'Fiche sur Internet', text: 'Visible ou non sans compte.', icon: Globe, href: '/app/artisan/profile?section=fiche' },
        { title: 'Pièces et badge', text: 'Assurance, registre, identité.', icon: BadgeCheck, href: '/app/artisan/profile?section=verification' },
      ] },
      { title: 'Mes devis', rows: [
        { title: 'Contre-propositions', text: 'Le Client peut proposer un autre montant avant l’attribution.', icon: HandCoins, ...counter('Autoriser les contre-propositions des Clients') },
        { title: 'Prix indicatifs de D.A.O.', text: 'Vos prix aident à tenir les prix à jour, sans votre nom ni votre devis.', icon: Banknote, ...market('Autoriser D.A.O. à utiliser les prix de mes devis') },
      ] },
    ] : []),
    ...(engineer ? [{ title: 'Mon activité', rows: [
      { title: 'Cabinet et activités', text: 'Plans, contrôle des travaux, ou les deux.', icon: HardHat, href: '/app/engineering/qualifications' },
      { title: 'Mes paiements', text: 'Ce que les Clients vous doivent et ont payé.', icon: Wallet, href: '/app/engineering/payments' },
    ] }] : []),
  ];
  const common: PersonalGroup[] = [
    ...(!staff ? [{ title: 'Mes alertes', rows: [
      { title: 'Alertes sur ce téléphone', text: 'Les recevoir ou non, et ajouter l’icône.', icon: Smartphone, href: '/app/telephone' },
      ...(client || artisan ? [{ title: 'Rappels', text: 'Choisir les rappels facultatifs.', icon: Bell, href: '/app/notifications/preferences' }] : []),
    ] }] : []),
    { title: 'Mon compte', rows: [
      { title: 'Nom et coordonnées', text: 'Nom affiché, e-mail et téléphone.', icon: UserRound, href: '/app/profile#identity' },
      { title: 'Mot de passe', text: 'Le changer.', icon: LockKeyhole, href: '/app/profile#security' },
      ...(!staff ? [{ title: 'Langue', text: 'Français ou tunisien.', icon: Languages, control: <LanguageSwitch className="min-h-10 rounded-field border border-deck-line px-3 text-sm font-semibold text-ink hover:bg-deck-closed" /> }] : []),
      ...(subscriptions ? [{ title: 'Mon abonnement', text: 'Formule et paiement.', icon: Wallet, href: '/app/abonnement' }] : []),
    ] },
  ];
  return <PersonalColumns mine={mine} common={common}>{children}</PersonalColumns>;
}

export function PersonalColumns({ mine, common, children }: { mine: PersonalGroup[]; common: PersonalGroup[]; children?: ReactNode }) {
  const right = <>{common.map(group => <PersonalGroupCard key={group.title} {...group} />)}{children}</>;
  if (!mine.length) return <div className="grid items-start gap-3 lg:grid-cols-2 lg:gap-4">{right}</div>;
  return <div className="grid items-start gap-3 lg:grid-cols-2 lg:gap-4"><div className="space-y-3 lg:space-y-4">{mine.map((group, index) => <PersonalGroupCard key={group.title + index} {...group} />)}</div><div className="space-y-3 lg:space-y-4">{right}</div></div>;
}
