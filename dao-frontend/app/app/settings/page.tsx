'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bell, ChevronRight, Languages, LockKeyhole, Smartphone, UserRound, type LucideIcon } from 'lucide-react';
import { Card } from '../../../components/ui';
import CounterOfferPreference from '../../../components/artisan/CounterOfferPreference';
import MarketPricesChoice from '../../../components/artisan/MarketPricesChoice';
import MyOptions from '../../../components/settings/MyOptions';
import { useMySettings } from '../../../lib/settings';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../../lib/roles';
import { StaffHeader } from '../../../components/backoffice/PageChrome';
import ProjectHero from '../../../components/project-tabs/ProjectHero';
import LanguageSwitch from '../../../components/i18n/LanguageSwitch';
import SettingsTabs, { usePlatformTab } from '../../../components/SettingsTabs';

export default function SettingsPage() {
  const router = useRouter();
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const platform = usePlatformTab();
  const settings = useMySettings(ready && (roles.includes('client') || roles.includes('contractor')) ? null : undefined);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const supabase = supabaseBrowser();
      const { data, error: userError } = await supabase.auth.getUser();
      if (!active) return;
      if (userError || !data.user) { router.replace('/auth/login'); return; }
      const result = await supabase.from('user_roles').select('role').eq('user_id', data.user.id);
      if (!active) return;
      if (result.error) setError('Vos raccourcis ne peuvent pas être chargés. Réessayez en actualisant la page.');
      else setRoles((result.data ?? []).map((row: { role: AppRole }) => row.role));
      setReady(true);
    };
    void load().catch(() => {
      if (active) setError('Impossible de charger vos paramètres. Réessayez en actualisant la page.');
    });
    return () => { active = false; };
  }, [router]);

  if (!ready) return error ? <p role="alert">{error}</p> : <p role="status">Chargement des paramètres…</p>;

  const staff = isDaoStaff(roles);
  const rows: Array<{ href: string; title: string; description: string; icon: LucideIcon; show: boolean }> = [
    { href: '/app/profile#identity', title: 'Mon compte et coordonnées', description: 'Nom affiché, e-mail et téléphone.', icon: UserRound, show: true },
    { href: '/app/profile#security', title: 'Sécurité du compte', description: 'Changer le mot de passe.', icon: LockKeyhole, show: true },
    { href: '/app/telephone', title: 'Alertes sur ce téléphone', description: 'Recevoir les notifications et ajouter l’icône.', icon: Smartphone, show: !staff },
    { href: '/app/notifications/preferences', title: 'Rappels', description: 'Choisir les rappels facultatifs.', icon: Bell, show: roles.includes('client') || roles.includes('contractor') },
  ];

  return <div className="mx-auto max-w-3xl space-y-3 lg:space-y-4">
    {staff ? <StaffHeader slim group="Gouvernance" title="Paramètres" description="Vos réglages personnels." /> : <ProjectHero slim back={{ href: '/app', label: 'Tableau de bord' }} photo="/simulateur/idee.webp" title="Paramètres" titleId="settings-title" as="h1">Un seul compte pour tous vos espaces D.A.O.</ProjectHero>}
    {platform && <SettingsTabs platform={platform} current="/app/settings" />}
    {error && <p role="alert" className="rounded-field bg-red-50 p-3.5 text-sm text-red-700">{error}</p>}
    <Card className="p-0"><ul className="divide-y divide-deck-line">
      {rows.filter(item => item.show).map(({ href, title, description, icon: Icon }) => <li key={href}><Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-deck-closed">
        <Icon size={20} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{title}</span><span className="block text-[13px] text-ink/65">{description}</span></span><ChevronRight size={18} className="shrink-0 text-ink/45" aria-hidden="true" /></Link></li>)}
      {!staff && <li className="flex items-center gap-3 px-4 py-2"><Languages size={20} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 flex-1 font-semibold text-ink">Langue</span><LanguageSwitch className="min-h-10 rounded-field border border-deck-line px-3 text-sm font-semibold text-ink hover:bg-deck-closed" /></li>}
    </ul></Card>
    {roles.includes('contractor') && <><CounterOfferPreference /><MarketPricesChoice /></>}
    <MyOptions settings={settings} />
  </div>;
}
