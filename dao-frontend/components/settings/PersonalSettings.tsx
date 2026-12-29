'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, BadgeCheck, Banknote, BriefcaseBusiness, CalendarClock, ChevronRight, ClipboardCheck, EyeOff, FileText, Globe, HandCoins, HardHat, Languages, LockKeyhole, MapPin, Percent, Smartphone, Store, UserRound, Wallet, type LucideIcon } from 'lucide-react';
import { ActionDialog, Card, Input, Switch, dialogAction } from '../ui';
import { cleanRib, showRib, validRib } from '../payments/model';
import { readPreferences, savePreferences, type AccountPreferences, type PreferenceChange } from '../../lib/account-preferences';
import { readAmount, showAmount } from '../../lib/engineering-fees';
import { formatMillimes } from '../../lib/money';
import { useOpenServices } from '../../lib/open-services';
import { activitiesLabel, readSupplier, type SupplierProfile } from '../../lib/supplier';
import LanguageSwitch from '../i18n/LanguageSwitch';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../lib/roles';

export type PersonalRow = { title: string; text: string; icon: LucideIcon; href?: string; onOpen?: () => void; value?: string; control?: ReactNode; note?: ReactNode };
export type PersonalGroup = { title: string; rows: PersonalRow[] };

export function PersonalGroupCard({ title, rows }: PersonalGroup) {
  return <Card className="p-0"><h2 className="px-4 pb-2 pt-3 text-base font-bold text-ink">{title}</h2><ul className="divide-y divide-deck-line border-t border-deck-line">
    {rows.map(({ title: name, text, icon: Icon, href, onOpen, value, control, note }) => {
      const body = <><Icon size={20} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug text-ink">{name}</span><span className="block text-[13px] leading-snug text-ink/65">{text}</span>{note}</span></>;
      return <li key={name}>{href ? <Link href={href} className="flex min-h-[52px] items-center gap-3 px-4 py-2.5 hover:bg-deck-closed">{body}<ChevronRight size={18} className="shrink-0 text-ink/45" aria-hidden="true" /></Link>
        : onOpen ? <button type="button" onClick={onOpen} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-deck-closed">{body}{value && <span className="max-w-[45%] shrink-0 text-right text-sm font-bold text-ink" translate="no">{value}</span>}<ChevronRight size={18} className="shrink-0 text-ink/45" aria-hidden="true" /></button>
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

/** Les choix de son profil : un changement s'enregistre tout de suite, un échec remet la valeur d'avant et le dit sur la ligne. */
function usePreferences(active: boolean) {
  const [value, setValue] = useState<AccountPreferences | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => { if (!active) return; let live = true;
    readPreferences().then(next => { if (live) setValue(next); }, (problem: Error) => { if (live) setFailed({ key: '', text: problem.message }); });
    return () => { live = false; };
  }, [active]);
  async function save(change: PreferenceChange) {
    const key = Object.keys(change)[0]; setBusy(true); setFailed(null);
    try { setValue(await savePreferences(change)); return true; } catch (problem) { setFailed({ key, text: (problem as Error).message }); return false; } finally { setBusy(false); }
  }
  const note = (key: string) => failed?.key === key ? <span role="alert" className="block text-[13px] font-semibold text-red-700">{failed.text}</span> : undefined;
  return { value, save, busy, failed, note,
    toggle: (key: 'contract' | 'hideAmounts' | 'acceptsMissions', label: string) => ({ note: note(key), control: <Switch checked={value?.[key] === true} label={label} disabled={!value || busy} onChange={() => void save({ [key]: !value?.[key] })} /> }),
    pick: <K extends 'controller' | 'receptionRule' | 'priceTax' | 'quoteDays'>(key: K, label: string, options: ReadonlyArray<readonly [AccountPreferences[K], string]>) => ({ note: note(key),
      control: <select aria-label={label} className="min-h-10 max-w-[9.5rem] shrink-0 rounded-field border border-deck-line bg-white px-2.5 text-sm font-semibold disabled:opacity-60" disabled={!value || busy} value={String(value?.[key] ?? '')} onChange={event => { const next = options.find(([id]) => String(id ?? '') === event.target.value); if (next) void save({ [key]: next[0] } as PreferenceChange); }}>{options.map(([id, text]) => <option key={text} value={String(id ?? '')}>{text}</option>)}</select> }),
  };
}

/** Petit formulaire d'une valeur à écrire : compte bancaire ou prix par visite. Vide, elle n'est plus remplie d'avance. */
function ValueDialog({ kind, value, save, onClose }: { kind: 'account' | 'visit'; value: AccountPreferences; save: (change: PreferenceChange) => Promise<boolean>; onClose: () => void }) {
  const [holder, setHolder] = useState(value.account?.holder ?? ''), [rib, setRib] = useState(value.account ? showRib(value.account.rib) : ''), [price, setPrice] = useState(value.visitMillimes ? showAmount(value.visitMillimes) : '');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const filled = kind === 'account' ? value.account : value.visitMillimes;
  async function send(change: PreferenceChange) { setBusy(true); setError(''); if (await save(change)) onClose(); else { setError('Modification non enregistrée. Réessayez.'); setBusy(false); } }
  function submit() {
    if (kind === 'account') { if (holder.trim().length < 2 || !validRib(rib)) { setError('Vérifiez le nom et les 20 chiffres du RIB.'); return; } void send({ account: { holder: holder.trim(), rib: cleanRib(rib) } }); return; }
    const amount = readAmount(price); if (!amount || amount > 1e9) { setError('Écrivez un montant valide.'); return; } void send({ visitMillimes: amount });
  }
  return <ActionDialog title={kind === 'account' ? 'Mon compte bancaire' : 'Mon prix par visite'} busy={busy} onClose={onClose} actions={<>
    <button type="button" className={dialogAction.main} disabled={busy} onClick={submit}>Enregistrer</button><button type="button" className={dialogAction.back} disabled={busy} onClick={onClose}>Annuler</button></>}>
    <div className="space-y-3" onChange={() => setError('')}>{kind === 'account' ? <><p className="text-sm text-ink/70">Il remplit vos demandes de paiement. Le Client le voit seulement quand vous envoyez une demande.</p>
        <label className="block text-sm font-semibold">Titulaire du compte<Input className="mt-1.5 bg-white font-normal" maxLength={160} value={holder} onChange={event => setHolder(event.target.value)} /></label>
        <label className="block text-sm font-semibold">RIB (20 chiffres)<Input className="mt-1.5 bg-white font-normal" inputMode="numeric" value={rib} onChange={event => setRib(event.target.value)} /></label></>
      : <label className="block text-sm font-semibold">Prix d’une visite (TND)<Input className="mt-1.5 bg-white font-bold" inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} /></label>}
      {filled && <button type="button" disabled={busy} onClick={() => void send(kind === 'account' ? { account: null } : { visitMillimes: null })} className="min-h-10 text-sm font-semibold text-red-700">{kind === 'account' ? 'Retirer ce compte' : 'Retirer ce prix'}</button>}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}</div>
  </ActionDialog>;
}

export default function PersonalSettings({ roles, children }: { roles: AppRole[]; children?: ReactNode }) {
  const staff = isDaoStaff(roles), client = roles.includes('client'), artisan = roles.includes('contractor'), engineer = roles.includes('engineering'), supplier = roles.includes('supplier');
  const mineOnly = usePreferences(client || artisan || engineer), open = useOpenServices().engineering;
  const [editing, setEditing] = useState<'account' | 'visit' | null>(null), [shop, setShop] = useState<SupplierProfile | null>(null);
  useEffect(() => { if (!supplier) return; let live = true; readSupplier().then(next => { if (live) setShop(next); }, () => undefined); return () => { live = false; }; }, [supplier]);
  const saved = mineOnly.value;
  const counter = useChoice('my_bid_counter_preference', 'set_my_bid_counter_preference', artisan);
  const market = useChoice('my_market_prices_choice', 'set_my_market_prices_choice', artisan);
  const [subscriptions, setSubscriptions] = useState(false);
  useEffect(() => { if (staff || !roles.length) return; let live = true;
    void supabaseBrowser().rpc('subscription_menu_v1').then(({ data }: { data: unknown }) => { if (live) setSubscriptions(data === true); });
    return () => { live = false; };
  }, [staff, roles.length]);
  const mine: PersonalGroup[] = [
    ...(client ? [{ title: 'Mes nouveaux chantiers', rows: [
      ...(open || saved?.controller === 'architect' ? [{ title: 'Qui contrôle les travaux', text: 'Modifiable sur chaque chantier.', icon: HardHat, ...mineOnly.pick('controller', 'Qui contrôle les travaux', [['me', 'Moi-même'], ['architect', 'Un architecte'], ...(saved?.daoOffice || saved?.controller === 'dao' ? [['dao', 'D.A.O.'] as const] : [])]) }] : []),
      { title: 'Contrat écrit', text: 'Proposé après le choix de l’Artisan.', icon: FileText, ...mineOnly.toggle('contract', 'Proposer un contrat écrit') },
      { title: 'Procès-verbal de réception', text: 'Demandé à la fin des travaux.', icon: ClipboardCheck, ...mineOnly.pick('receptionRule', 'Procès-verbal de réception', [['none', 'Aucun'], ['agreement', 'Accord simple'], ['signed', 'Signé']]) },
      { title: 'Montants cachés dans les rapports', text: 'Quand vous partagez un rapport par lien.', icon: EyeOff, ...mineOnly.toggle('hideAmounts', 'Cacher les montants dans les rapports') },
    ] }] : []),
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
      { title: 'Rempli d’avance', rows: [
        { title: 'Mon compte bancaire', text: 'Pour vos demandes de paiement.', icon: Banknote, note: mineOnly.note('account'), value: saved?.account ? `•••• ${saved.account.rib.slice(-4)}` : undefined, onOpen: () => { if (saved) setEditing('account'); } },
        { title: 'Mes prix sont', text: 'Pour vos prochains devis.', icon: Percent, ...mineOnly.pick('priceTax', 'Mes prix sont', [[null, 'À préciser'], ['ttc', 'TTC'], ['ht', 'HT']]) },
        { title: 'Mes devis sont valables', text: 'Modifiable sur chaque devis.', icon: CalendarClock, ...mineOnly.pick('quoteDays', 'Mes devis sont valables', [[null, 'À préciser'], [15, '15 jours'], [30, '30 jours'], [60, '60 jours']]) },
      ] },
    ] : []),
    ...(engineer ? [{ title: 'Mon activité', rows: [
      { title: 'Cabinet et activités', text: 'Plans, contrôle des travaux, ou les deux.', icon: HardHat, href: '/app/engineering/qualifications' },
      { title: 'Mes paiements', text: 'Ce que les Clients vous doivent et ont payé.', icon: Wallet, href: '/app/engineering/payments' },
    ] }, { title: 'Mes missions', rows: [
      { title: 'Accepter de nouvelles missions', text: 'Désactivé : on ne vous en propose plus.', icon: BriefcaseBusiness, ...mineOnly.toggle('acceptsMissions', 'Accepter de nouvelles missions') },
      { title: 'Mon prix par visite', text: 'Proposé d’avance, modifiable à chaque mission.', icon: Banknote, note: mineOnly.note('visitMillimes'), value: saved?.visitMillimes ? formatMillimes(saved.visitMillimes) : undefined, onOpen: () => { if (saved) setEditing('visit'); } },
    ] }] : []),
    ...(supplier ? [{ title: 'Mon activité', rows: [
      { title: 'Mes activités', text: shop ? activitiesLabel(shop) : 'Votre espace montre seulement ce que vous cochez.', icon: Store, href: '/app/fournisseur/dossier' },
      { title: 'Dépôts et zones de livraison', text: shop?.depots.length ? [...new Set(shop.depots.flatMap(depot => depot.zones.map(zone => zone.name)))].join(', ') : 'Où vous livrez.', icon: MapPin, href: '/app/fournisseur/dossier' },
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
  return <>{mineOnly.failed?.key === '' && <p role="alert" className="rounded-field bg-red-50 p-3.5 text-sm text-red-700">{mineOnly.failed.text}</p>}
    <PersonalColumns mine={mine} common={common}>{children}</PersonalColumns>
    {editing && saved && <ValueDialog kind={editing} value={saved} save={mineOnly.save} onClose={() => setEditing(null)} />}</>;
}

export function PersonalColumns({ mine, common, children }: { mine: PersonalGroup[]; common: PersonalGroup[]; children?: ReactNode }) {
  const right = <>{common.map(group => <PersonalGroupCard key={group.title} {...group} />)}{children}</>;
  if (!mine.length) return <div className="grid items-start gap-3 lg:grid-cols-2 lg:gap-4">{right}</div>;
  return <div className="grid items-start gap-3 lg:grid-cols-2 lg:gap-4"><div className="space-y-3 lg:space-y-4">{mine.map((group, index) => <PersonalGroupCard key={group.title + index} {...group} />)}</div><div className="space-y-3 lg:space-y-4">{right}</div></div>;
}
