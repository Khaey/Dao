'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Camera, Smartphone, WifiOff } from 'lucide-react';
import ProjectHero from '../../../components/project-tabs/ProjectHero';
import { defaultProjectPhoto } from '../../../../dao-backend/src/project-journey/hero';
import { MainButton, panel, SideButton } from '../../../components/site-photos/parts';
import { cn } from '../../../lib/utils';
import AlertChoicesPanel from '../../../components/site-photos/AlertChoices';
import { alertState, canInstall, disableAlerts, enableAlerts, install, isApple, isInstalled, type AlertState } from '../../../lib/phone';

const alertText: Record<AlertState, string> = {
  on: 'Activées sur ce téléphone.', off: 'Vos notifications D.A.O., directement sur ce téléphone.', blocked: 'Bloquées dans les réglages du téléphone. Autorisez D.A.O. pour les recevoir.',
  'install-first': 'Ajoutez d’abord l’icône, puis ouvrez D.A.O. avec elle.', unavailable: 'Ce navigateur ne les propose pas. Vos notifications restent dans D.A.O.',
};
/** Écran 8 de la maquette : l'icône et les alertes, toujours facultatives. */
export default function PhonePage() {
  const router = useRouter();
  const [installed, setInstalled] = useState(false); const [guide, setGuide] = useState<'apple' | 'other' | null>(null);
  const [alerts, setAlerts] = useState<AlertState | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { setInstalled(isInstalled()); void alertState().then(setAlerts).catch(() => setAlerts('unavailable')); }, []);
  async function add() { if (canInstall()) { if (await install()) setInstalled(true); } else setGuide(isApple() ? 'apple' : 'other'); }
  async function toggle() { setBusy(true); setError(''); try { setAlerts(await (alerts === 'on' ? disableAlerts() : enableAlerts())); } catch (exception) { setError((exception as Error).message); } setBusy(false); }
  const row = (icon: ReactNode, title: string, text: string, action?: ReactNode) => <li className="flex items-center gap-3 border-t border-deck-line py-[13px]"><span aria-hidden="true" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-teal">{icon}</span><div className="min-w-0 flex-1"><h2 className="text-base font-bold text-ink">{title}</h2><p className="mt-px text-sm text-ink/75">{text}</p></div>{action}</li>;
  return <section className="mx-auto max-w-xl space-y-3">
    <ProjectHero slim back={{ onClick: () => router.back(), label: 'Retour' }} photo={defaultProjectPhoto('renovation')} title="D.A.O. sur mon téléphone" titleId="telephone-title" as="h1">Gratuit, sans passer par un magasin</ProjectHero>
    <div className={cn(panel, 'px-3.5 pb-1 pt-[18px]')}>
      <div className="flex items-center gap-3.5 pb-4">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/icone/dao-192.png" alt="" width={72} height={72} className="shrink-0" /><div><p className="text-lg font-bold leading-tight text-ink">Une icône, comme une application</p><p className="mt-0.5 text-sm text-ink/70">Le chantier s’ouvre en un geste.</p></div></div>
      <ul>{row(<Camera size={21} />, 'Photo directe', 'Du téléphone au carnet, sans autre étape.')}{row(<WifiOff size={21} />, 'Envoi gardé sans réseau', 'Il part quand vous rouvrez D.A.O. avec du réseau.')}
        {row(<Bell size={21} />, 'Alertes', alertText[alerts ?? 'off'], (alerts === 'on' || alerts === 'off') && <SideButton type="button" className="min-h-11 shrink-0 px-3.5 text-sm" disabled={busy} onClick={() => void toggle()}>{alerts === 'on' ? 'Arrêter' : 'Activer'}</SideButton>)}</ul>
    </div>
    {alerts === 'on' && <AlertChoicesPanel />}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    {installed ? <p className="px-0.5 text-sm font-semibold text-emerald-800">L’icône est sur ce téléphone.</p>
      : <div className="flex flex-wrap items-center gap-2.5"><MainButton type="button" onClick={() => void add()}><Smartphone size={19} aria-hidden="true" />Ajouter l’icône</MainButton><SideButton type="button" onClick={() => router.back()}>Plus tard</SideButton></div>}
    {guide && !installed && <div role="status" className={cn(panel, 'px-3.5 py-3')}><p className="text-[15px] font-bold text-ink">{guide === 'apple' ? 'Sur iPhone, deux gestes' : 'Deux gestes'}</p><ol className="mt-1 list-decimal pl-5 text-[14.5px] text-ink/85">{guide === 'apple' ? <><li>Touchez Partager dans Safari.</li><li>Choisissez « Sur l’écran d’accueil ».</li></> : <><li>Ouvrez le menu de votre navigateur.</li><li>Choisissez « Ajouter à l’écran d’accueil » ou « Installer ».</li></>}</ol></div>}
  </section>;
}
