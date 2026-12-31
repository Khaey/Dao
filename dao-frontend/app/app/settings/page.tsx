'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import PersonalSettings from '../../../components/settings/PersonalSettings';
import MyOptions from '../../../components/settings/MyOptions';
import { useMySettings } from '../../../lib/settings';
import { supabaseBrowser } from '../../../lib/supabase-browser';
import { isDaoStaff, type AppRole } from '../../../lib/roles';
import { StaffHeader } from '../../../components/backoffice/PageChrome';
import ProjectHero from '../../../components/project-tabs/ProjectHero';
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
  return <div className="mx-auto max-w-5xl space-y-3 lg:space-y-4">
    {staff ? <StaffHeader slim group="Gouvernance" title="Paramètres" description="Vos réglages personnels." /> : <ProjectHero slim back={{ href: '/app', label: 'Tableau de bord' }} photo="/simulateur/idee.webp" title="Paramètres" titleId="settings-title" as="h1">Un seul compte pour tous vos espaces D.A.O.</ProjectHero>}
    {platform && <SettingsTabs platform={platform} current="/app/settings" />}
    {error && <p role="alert" className="rounded-field bg-red-50 p-3.5 text-sm text-red-700">{error}</p>}
    <PersonalSettings roles={roles}><MyOptions settings={settings} /></PersonalSettings>
  </div>;
}
