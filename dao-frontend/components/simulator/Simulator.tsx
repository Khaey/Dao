'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircleQuestion, Pencil } from 'lucide-react';
import { WISH_WORKS, exclusions, simulate, siteScope, validateAnswers } from '../../../dao-backend/src/simulator/engine';
import { costRange, durationLabel, tnd } from '../../../dao-backend/src/simulator/pdf';
import { OWN_GUIDE, SIZE_LIMITS, type Answers, type Report, type SimCatalog, type SizeKey, type Wish } from '../../../dao-backend/src/simulator/contract';
import { dwellingsOf, sitePlan, usualRooms } from '../../../dao-backend/src/simulator/dao-estimates';
import { Button } from '../ui';
import { savePendingSimulation } from './storage';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
const img = (name: string) => `/simulateur/${name}.webp`;
type Option = { v: string; l: string; d: string; i?: string };
const NUMERIC_STEPS = ['levels', 'extLevels'];
type StepId = 'kind' | 'use' | 'levels' | 'base' | 'other' | 'extLevels' | 'poolType' | 'hangarType' | 'fenceType' | 'fenceHeight' | 'model' | 'stage' | 'dwelling' | 'rooms' | 'condition' | 'sizes' | 'wishes' | 'place' | 'timing';
type Screen = StepId | 'analyse' | 'report' | 'contact' | 'sent';

const OPTIONS: Record<Exclude<StepId, 'sizes' | 'place'>, { t: string; s: string; multi?: boolean; optional?: boolean; compact?: boolean; cols: string; opts: Option[] }> = {
  kind: { t: 'Que voulez-vous faire ?', s: 'Choisissez votre projet. Chaque parcours est court et se termine toujours par une estimation de prix.', cols: 'sm:grid-cols-2', compact: true, opts: [
    { v: 'construction', l: 'Construire ma maison', d: 'Sur mon terrain, à partir de zéro', i: 'construire' },
    { v: 'renovation', l: 'Rénover mon logement', d: 'Une pièce ou tout le logement', i: 'renover' },
    { v: 'building', l: 'Construire un bâtiment', d: 'Immeuble, commerce, bureaux', i: 'chantier' },
    { v: 'other', l: 'Autre construction', d: 'Extension, piscine, hangar, clôture…', i: 'exterieur' }] },
  use: { t: 'Quel sera l’usage du bâtiment ?', s: 'Il détermine les normes et le coût au m².', cols: 'sm:grid-cols-2', opts: [
    { v: 'housing', l: 'Logements', d: 'Immeuble d’habitation, résidence' },
    { v: 'commercial', l: 'Commerce', d: 'Magasins, centre commercial' },
    { v: 'office', l: 'Bureaux', d: 'Locaux professionnels' },
    { v: 'mixed', l: 'Mixte', d: 'Commerces en bas, logements ou bureaux au-dessus' }] },
  levels: { t: 'Combien de niveaux ?', s: 'Rez-de-chaussée compris.', cols: 'sm:grid-cols-3 lg:grid-cols-5', opts: [
    { v: '2', l: '2 niveaux', d: 'R+1' }, { v: '3', l: '3 niveaux', d: 'R+2' }, { v: '4', l: '4 niveaux', d: 'R+3' },
    { v: '6', l: '5 à 6 niveaux', d: 'R+4 à R+5' }, { v: '8', l: '7 niveaux et plus', d: 'Grande hauteur' }] },
  base: { t: 'Un sous-sol ou un parking ?', s: 'Il ajoute des terrassements et du béton.', cols: 'sm:grid-cols-3', opts: [
    { v: 'none', l: 'Non', d: 'Stationnement en surface' },
    { v: 'park', l: 'Parking en sous-sol', d: 'Un niveau enterré' },
    { v: 'full', l: 'Sous-sol complet', d: 'Parking, locaux techniques, caves' }] },
  other: { t: 'Quelle construction souhaitez-vous ?', s: 'Nous adaptons les questions suivantes.', cols: 'sm:grid-cols-2 lg:grid-cols-4', opts: [
    { v: 'extension', l: 'Extension', d: 'Agrandir une maison existante', i: 'agrandir' },
    { v: 'pool', l: 'Piscine', d: 'Béton ou coque', i: 'piscine' },
    { v: 'hangar', l: 'Hangar ou garage', d: 'Stockage, atelier, local', i: 'garage' },
    { v: 'fence', l: 'Clôture ou mur', d: 'Grillage, mur enduit, pierre', i: 'jardin' }] },
  extLevels: { t: 'Sur combien de niveaux ?', s: 'Extension au sol, hors surélévation d’un bâtiment existant.', cols: 'sm:grid-cols-2', opts: [
    { v: '1', l: 'Un niveau', d: 'De plain-pied' }, { v: '2', l: 'Deux niveaux', d: 'Rez-de-chaussée et étage' }] },
  poolType: { t: 'Quel type de piscine ?', s: '', cols: 'sm:grid-cols-2', opts: [
    { v: 'concrete', l: 'Béton', d: 'Béton armé avec équipements de base' }, { v: 'shell', l: 'Coque polyester', d: 'Pose rapide' }] },
  hangarType: { t: 'Quelle structure ?', s: '', cols: 'sm:grid-cols-2', opts: [
    { v: 'metal', l: 'Charpente métallique', d: 'Hangar simple avec couverture' }, { v: 'precast', l: 'Béton préfabriqué', d: 'Plus robuste, plus cher' }] },
  fenceType: { t: 'Quel type de clôture ?', s: '', cols: 'sm:grid-cols-3', opts: [
    { v: 'mesh', l: 'Grillage', d: 'Poteaux et treillis' }, { v: 'wall', l: 'Mur en parpaings enduit', d: 'Le plus courant' }, { v: 'stone', l: 'Pierre ou béton décoratif', d: 'Soigné' }] },
  fenceHeight: { t: 'Quelle hauteur ?', s: '', cols: 'sm:grid-cols-3', opts: [
    { v: 'low', l: '1,2 m', d: 'Clôture basse' }, { v: 'medium', l: '2 m', d: 'La plus courante' }, { v: 'tall', l: '2,5 m', d: 'Haute, sur rue ou intimité' }] },
  model: { t: 'Quelle maison imaginez-vous ?', s: 'Une idée générale suffit : les plans viendront plus tard.', cols: 'sm:grid-cols-3', opts: [
    { v: 'single_storey', l: 'Villa de plain-pied', d: 'Tout sur un niveau, simple à vivre', i: 'plainpied' },
    { v: 'r1', l: 'Villa avec étage (R+1)', d: 'Nuit à l’étage, jour au rez-de-chaussée', i: 'r1' },
    { v: 'r1_flat', l: 'Maison et appartement à l’étage', d: 'Un niveau pour vous, un pour la famille ou la location', i: 'r1loc' }] },
  stage: { t: 'Où en êtes-vous ?', s: 'Cela nous dit quelles études prévoir.', cols: 'sm:grid-cols-2 lg:grid-cols-4', opts: [
    { v: 'idea', l: 'J’ai une idée', d: 'Rien n’est encore dessiné', i: 'idee' },
    { v: 'land', l: 'J’ai le terrain', d: 'Pas encore de plans', i: 'terrain' },
    { v: 'plans', l: 'J’ai les plans', d: 'Dessinés par un architecte', i: 'plans' },
    { v: 'permit', l: 'J’ai l’autorisation', d: 'Le permis de bâtir est obtenu', i: 'chantier' }] },
  dwelling: { t: 'Quel logement rénovez-vous ?', s: 'Les prix au m² publiés diffèrent entre maison et appartement.', cols: 'sm:grid-cols-2', opts: [
    { v: 'house', l: 'Une maison', d: 'Villa, maison individuelle', i: 'r1' },
    { v: 'apartment', l: 'Un appartement', d: 'Dans un immeuble ou une résidence', i: 'maison' }] },
  rooms: { t: 'Quelles pièces voulez-vous rénover ?', s: 'Plusieurs choix possibles.', multi: true, cols: 'grid-cols-2 lg:grid-cols-3', opts: [
    { v: 'kitchen', l: 'Cuisine', d: 'Meubles, faïence, sol, réseaux', i: 'cuisine' },
    { v: 'bathroom', l: 'Salle de bain', d: 'Douche, sanitaires, carrelage', i: 'sdb' },
    { v: 'living', l: 'Séjour', d: 'Sol, peinture, éclairage', i: 'sejour' },
    { v: 'bedrooms', l: 'Chambres', d: 'Sol, peinture, prises', i: 'chambre' },
    { v: 'whole', l: 'Tout le logement', d: 'Toutes les pièces', i: 'veranda' },
    { v: 'facade', l: 'Façade', d: 'Enduit, peinture extérieure', i: 'facade' }] },
  condition: { t: 'Quelle rénovation envisagez-vous ?', s: 'Votre impression suffit.', cols: 'sm:grid-cols-3', opts: [
    { v: 'refresh', l: 'Rafraîchir', d: 'Peinture, sols, petits aménagements', i: 'rafraichir' },
    { v: 'medium', l: 'Rénovation moyenne', d: 'Sols, peinture, une partie des réseaux', i: 'moderniser' },
    { v: 'full', l: 'Tout refaire', d: 'Réseaux, sanitaires, mises aux normes', i: 'refaire' }] },
  wishes: { t: 'Des envies en plus ?', s: 'Facultatif : ajoutez-les maintenant ou plus tard.', multi: true, optional: true, cols: 'grid-cols-2 lg:grid-cols-5', opts: [
    { v: 'pool', l: 'Piscine', d: 'Le grand classique', i: 'piscine' },
    { v: 'garage', l: 'Garage', d: 'Fermé ou en abri', i: 'garage' },
    { v: 'terrace', l: 'Terrasse', d: 'Pour vivre dehors', i: 'terrasse' },
    { v: 'garden', l: 'Jardin', d: 'Plantations, allées', i: 'jardin' },
    { v: 'kitchen', l: 'Cuisine équipée', d: 'Meubles et plan de travail', i: 'cuisineeq' }] },
  timing: { t: 'Quand aimeriez-vous commencer ?', s: 'Une simple indication, sans engagement.', cols: 'sm:grid-cols-2 lg:grid-cols-4', opts: [
    { v: 'asap', l: 'Dès que possible', d: 'Le projet est prêt' },
    { v: 'months_3_6', l: 'Dans 3 à 6 mois', d: 'Je prépare le dossier' },
    { v: 'months_6_12', l: 'Dans 6 à 12 mois', d: 'Je prends le temps' },
    { v: 'later', l: 'Je me renseigne', d: 'Pour voir ce que cela implique' }] },
};
/** Précisions réglées dans le rapport, jamais demandées pendant les questions. */
type DetailKey = 'bedroomCount' | 'bathroomCount' | 'kitchenCount' | 'garageCars' | 'land' | 'terrace' | 'garden';
type AreaKey = Exclude<SizeKey, DetailKey>;
const SIZES: Record<AreaKey, { l: string; i: string; vals: number[]; unit?: string; hint?: string }> = {
  surface: { l: 'Surface habitable', i: 'plainpied', vals: [120, 160, 200, 280] },
  pool: { l: 'Bassin de la piscine', i: 'piscine', vals: [24, 32, 50] },
  whole: { l: 'Tout le logement', i: 'veranda', vals: [80, 120, 180] },
  kitchen: { l: 'Cuisine', i: 'cuisine', vals: [8, 12, 16] },
  bathroom: { l: 'Salle de bain', i: 'sdb', vals: [4, 6, 9] },
  living: { l: 'Séjour', i: 'sejour', vals: [20, 30, 45] },
  bedrooms: { l: 'Chambres (au total)', i: 'chambre', vals: [12, 25, 40] },
  facade: { l: 'Façade', i: 'facade', vals: [80, 150, 250] },
  total: { l: 'Surface totale construite', i: 'chantier', vals: [400, 800, 1500, 3000], hint: 'Tous niveaux confondus' },
  extension: { l: 'Surface au sol de l’extension', i: 'agrandir', vals: [15, 25, 40, 60] },
  hangar: { l: 'Surface couverte', i: 'garage', vals: [200, 400, 800, 1500] },
  fence: { l: 'Longueur de clôture', i: 'jardin', vals: [20, 40, 80, 150], unit: 'm', hint: 'Le tour de votre terrain' },
};
const GOVS = ['Tunis', 'Ariana', 'Ben Arous', 'La Manouba', 'Nabeul', 'Zaghouan', 'Bizerte', 'Béja', 'Jendouba', 'Le Kef', 'Siliana', 'Sousse', 'Monastir', 'Mahdia', 'Sfax', 'Kairouan', 'Kasserine', 'Sidi Bouzid', 'Gabès', 'Médenine', 'Tataouine', 'Gafsa', 'Tozeur', 'Kébili'];
const TOP_GOVS: Array<[string, string]> = [['Tunis', 'Grand Tunis'], ['Ariana', 'Grand Tunis'], ['Ben Arous', 'Grand Tunis'], ['Nabeul', 'Cap Bon, Hammamet'], ['Sousse', 'Sahel'], ['Monastir', 'Sahel'], ['Sfax', 'Sud-Est'], ['Bizerte', 'Nord']];
const TIERS = [['standard', 'Standard'], ['confort', 'Confort'], ['premium', 'Premium']] as const;
const RELEVANCE = { usual: null, verify: 'À confirmer', conditional: 'Selon la situation', optional: 'Facultatif' } as const;

const OTHER_FLOWS: Record<string, StepId[]> = {
  extension: ['extLevels', 'sizes'], pool: ['poolType', 'sizes'], hangar: ['hangarType', 'sizes'], fence: ['fenceType', 'fenceHeight', 'sizes'],
};
const flow = (a: Partial<Answers>): StepId[] => !a.kind ? ['kind']
  : a.kind === 'building' ? ['kind', 'use', 'levels', 'sizes', 'base', 'place']
  : a.kind === 'other' ? ['kind', 'other', ...(a.other ? OTHER_FLOWS[a.other] : []), ...(a.other ? ['place' as StepId] : [])]
  : a.kind === 'construction' ? ['kind', 'model', 'stage', 'sizes', 'wishes', 'place', 'timing'] : ['kind', 'dwelling', 'rooms', 'condition', 'sizes', 'place', 'timing'];
const DETAILS: DetailKey[] = ['bedroomCount', 'bathroomCount', 'kitchenCount', 'garageCars', 'land', 'terrace', 'garden'];
const sizeKeys = (a: Partial<Answers>): AreaKey[] => a.kind === 'building' ? ['total']
  : a.kind === 'other' ? (a.other ? [a.other === 'fence' ? 'fence' : a.other as AreaKey] : [])
  : a.kind === 'construction' ? ['surface', ...((a.wishes ?? []).includes('pool') ? ['pool' as AreaKey] : [])]
  : (a.rooms ?? []).includes('whole') ? ['whole', ...((a.rooms ?? []).includes('facade') ? ['facade' as AreaKey] : [])] : (a.rooms ?? []) as AreaKey[];
/** Ouverture limitée de dao.tn : témoin posé par le serveur web, qui refuse lui-même tout envoi. */
const isLimited = () => document.cookie.split('; ').includes('dao_vitrine=1');
const flowFirst = (kind: string): StepId => kind === 'construction' ? 'model' : kind === 'renovation' ? 'dwelling' : kind === 'building' ? 'use' : 'other';
const kt = (millimes: number) => tnd(millimes).replace(' TND', '');

function Photo({ name, className = '' }: { name?: string; className?: string }) {
  if (!name) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={img(name)} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
}

export default function Simulator() {
  const [answers, setAnswers] = useState<Partial<Answers>>({ tier: 'confort', sizes: {}, wishes: [], rooms: [] });
  const [screen, setScreen] = useState<Screen>('kind');
  const [history, setHistory] = useState<Screen[]>([]);
  const [catalog, setCatalog] = useState<SimCatalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [tab, setTab] = useState<'cost' | 'lots' | 'duration' | 'complexity' | 'checks'>('cost');
  const [contact, setContact] = useState({ firstName: '', lastName: '', phone: '', email: '' });
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [sent, setSent] = useState<{ reference: string; email: string } | null>(null);
  const [analyseStep, setAnalyseStep] = useState(0);
  const [limited, setLimited] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const retryCatalog = useRef<() => void>(() => {});
  const [invalidSizes, setInvalidSizes] = useState<Partial<Record<AreaKey, boolean>>>({});

  useEffect(() => {
    setLimited(isLimited());
    // Projet choisi sur l'accueil : la première question est déjà répondue.
    const kind = new URLSearchParams(window.location.search).get('projet');
    if (kind && OPTIONS.kind.opts.some(option => option.v === kind)) {
      window.history.replaceState(window.history.state, '', '/simulateur');
      const fresh = { kind: kind as Answers['kind'], tier: 'confort' as const, sizes: {}, wishes: [], rooms: [] };
      const first = flow(fresh)[1] ?? flowFirst(kind);
      try { sessionStorage.setItem('dao-simulateur-session', JSON.stringify({ answers: fresh, screen: first })); } catch { /* stockage indisponible */ }
      setAnswers(fresh); setHistory(['kind']); setScreen(first);
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem('dao-simulateur-session') ?? 'null');
      if (saved?.answers?.kind) { setAnswers(saved.answers); setScreen(saved.screen === 'sent' || saved.screen === 'analyse' || (saved.screen === 'contact' && isLimited()) ? 'report' : saved.screen ?? 'kind'); }
    } catch { /* session vide */ }
  }, []);
  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      try {
        const response = await fetch('/api/public/simulator', { cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.data) throw new Error(payload.error || 'Simulateur indisponible.');
        if (active) { setCatalog(payload.data); setCatalogError(''); }
      } catch (error: any) {
        // A failed refresh must not leave a previously published price on screen.
        if (active) { setCatalog(null); setCatalogError('Le référentiel ne répond pas pour le moment. Vos réponses sont conservées. Réessayez dans un instant.'); }
      } finally { loading = false; }
    };
    retryCatalog.current = () => { void refresh(); };
    void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const timer = window.setInterval(onVisible, 15_000);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem('dao-simulateur-session', JSON.stringify({ answers, screen })); } catch { /* stockage indisponible */ }
  }, [answers, screen]);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [screen]);

  const valid = useMemo(() => { try { return answers.kind ? validateAnswers(answers) : null; } catch { return null; } }, [answers]);
  const report: Report | null = useMemo(() => { try { return catalog && valid ? simulate(catalog, valid) : null; } catch { return null; } }, [catalog, valid]);
  useEffect(() => { if (screen !== 'sizes') setInvalidSizes({}); }, [screen]);

  const go = useCallback((next: Screen) => { setHistory(h => [...h, screen]); setScreen(next); }, [screen]);
  const back = () => setHistory(h => { const copy = [...h]; const previous = copy.pop(); if (previous) setScreen(previous); return copy; });
  const steps = flow(answers);
  const nextOf = (id: StepId): Screen => { const i = steps.indexOf(id); return i < steps.length - 1 ? steps[i + 1] : 'analyse'; };

  useEffect(() => {
    if (screen !== 'analyse' || !report) return;
    setAnalyseStep(0);
    let i = 0;
    const timer = setInterval(() => { i += 1; setAnalyseStep(i); if (i > 4) { clearInterval(timer); setScreen('report'); } }, 450);
    return () => clearInterval(timer);
  }, [screen, report]);

  const set = (patch: Partial<Answers>) => setAnswers(a => ({ ...a, ...patch }));
  const choose = (id: StepId, value: string) => {
    if (id === 'kind') {
      if (answers.kind !== value) setAnswers({ kind: value as Answers['kind'], tier: answers.tier ?? 'confort', sizes: {}, wishes: [], rooms: [], governorate: answers.governorate, abroad: answers.abroad, timing: answers.timing });
      const first = flow({ kind: value as Answers['kind'] })[1] ?? flowFirst(value);
      setHistory(h => [...h, screen]); setScreen(first); return;
    }
    set({ [id]: NUMERIC_STEPS.includes(id) ? Number(value) : value } as Partial<Answers>);
    const after = flow({ ...answers, [id]: value } as Partial<Answers>);
    const target: Screen = after.indexOf(id) < after.length - 1 ? after[after.indexOf(id) + 1] : 'analyse';
    setTimeout(() => go(target), 160);
  };
  const toggle = (id: 'rooms' | 'wishes', value: string) => setAnswers(a => {
    const list = new Set<string>((a[id] as string[] | undefined) ?? []);
    if (list.has(value)) list.delete(value); else {
      // « Tout le logement » comprend déjà les pièces intérieures : jamais les deux à la fois. La façade reste à part.
      if (id === 'rooms' && value !== 'facade') for (const room of [...list]) if (room !== 'facade' && (room === 'whole' || value === 'whole')) list.delete(room);
      list.add(value);
    }
    return { ...a, [id]: [...list] };
  });
  const toggleWork = (code: string, selected: boolean) => setAnswers(a => {
    const removed = new Set(a.removed ?? []), added = new Set(a.added ?? []);
    if (selected) { removed.delete(code); added.add(code); } else { added.delete(code); removed.add(code); }
    return { ...a, removed: [...removed], added: [...added] };
  });
  const toggleWish = (wish: Wish) => setAnswers(a => {
    const work = WISH_WORKS[wish], drop = (list?: string[]) => (list ?? []).filter(v => v !== work), on = siteScope(a).wishes.includes(wish);
    return { ...a, removed: drop(a.removed), added: drop(a.added), wishes: on ? (a.wishes ?? []).filter(w => w !== wish) : [...new Set([...(a.wishes ?? []), wish])] };
  });
  const resetSizes = () => setAnswers(a => ({ ...a, sizes: { surface: a.sizes?.surface, land: a.sizes?.land } }));
  const setSize = (key: SizeKey, value: number | null) => setAnswers(a => ({ ...a, sizes: { ...(a.sizes ?? {}), [key]: value ?? undefined } }));

  async function submitContact(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    if (!contact.firstName.trim() || !contact.lastName.trim()) return setFormError('Indiquez votre prénom et votre nom.');
    if (contact.phone.replace(/\D/g, '').length < 8) return setFormError('Indiquez un numéro de téléphone valide.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact.email.trim())) return setFormError('Indiquez une adresse e-mail valide.');
    if (!consent) return setFormError('Cochez la case d’accord pour recevoir le rapport.');
    setSending(true);
    try {
      const response = await fetch('/api/public/simulator', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'report', answers: valid, contact, consent }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Le rapport n’a pas pu être envoyé.');
      setSent(payload.data);
      go('sent');
    } catch (error: any) { setFormError(error.message); } finally { setSending(false); }
  }

  function continueToAccount(target: 'register' | 'login') {
    savePendingSimulation({ answers: valid, contact: sent ? { name: `${contact.firstName} ${contact.lastName}`.trim(), email: contact.email.trim(), phone: contact.phone.trim() } : null });
    window.location.assign(target === 'register' ? '/auth/register?simulation=1' : '/auth/login?retour=%2Fapp%2Fprojects%2Fnew%2Fassistant');
  }

  const header = (label: string, step = 0, total = 0) => <header className="sticky top-0 z-30 border-b border-ink/10 bg-sand/95 backdrop-blur">
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-5 py-3 sm:gap-4 md:px-6">
      <Link href="/" aria-label="D.A.O, accueil" className={`rounded-md text-xl font-bold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
      <span className="text-sm font-semibold text-ink/70">{label}</span>
      <div className="flex items-center gap-1">{history.length ? <button onClick={back} className={`whitespace-nowrap rounded-control px-2 py-2 text-sm font-semibold text-ink hover:bg-ink/5 sm:px-3 ${focus}`}>← Retour</button> : <Link href="/" className={`whitespace-nowrap rounded-control px-2 py-2 text-sm font-semibold text-ink hover:bg-ink/5 sm:px-3 ${focus}`}>Quitter</Link>}
        {/* Sous 1280 px, l’aide s’ouvre d’ici : aucune bulle ne flotte au-dessus des boutons (même règle que la barre de l’espace connecté). */}
        <button type="button" onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))} aria-label="Aide D.A.O." aria-haspopup="dialog" className={`grid h-11 w-11 shrink-0 place-items-center rounded-control text-teal hover:bg-ink/5 xl:hidden ${focus}`}><MessageCircleQuestion aria-hidden="true" size={22} /></button></div>
    </div>
    {total ? <div className="h-1 bg-ink/10" aria-hidden="true"><div className="h-1 bg-teal transition-all" style={{ width: `${Math.round(step / total * 100)}%` }} /></div> : null}
  </header>;

  if (catalogError) return <div className="min-h-screen bg-sand text-ink">{header('Simulation')}<main className="mx-auto max-w-xl px-5 py-20 text-center"><h1 ref={heading} tabIndex={-1} className="text-3xl font-bold">Simulateur momentanément indisponible</h1><p className="mt-4 text-ink/70"><span>{catalogError}</span>{' '}<span>Aucune estimation n’est inventée en attendant.</span></p><button type="button" onClick={() => retryCatalog.current()} className={`mt-8 inline-flex w-full justify-center rounded-control bg-vif px-6 py-3 font-semibold text-white sm:w-auto ${focus}`}>Réessayer</button></main></div>;

  // ---------- Questions ----------
  if ((steps as string[]).includes(screen) || screen === 'kind') {
    const id = screen as StepId;
    const step = steps.indexOf(id) + 1, known = steps.length > 1 && (answers.kind !== 'other' || !!answers.other), total = known ? steps.length : 6;
    // Tant que le parcours n'est pas choisi, le nombre de questions n'est pas annoncé.
    const isLast = known && step === total;
    let body: React.ReactNode = null, canContinue = true, hint = '', showNext = false, optional = false;
    const title = id === 'sizes' ? 'Quelles dimensions, à peu près ?' : id === 'place' ? 'Où se trouve le chantier ?' : OPTIONS[id].t;
    const sub = id === 'sizes' ? 'Un ordre de grandeur suffit. Vous pourrez le modifier dans le rapport.' : id === 'place' ? 'Pour vous mettre en relation avec des professionnels de votre région.' : OPTIONS[id].s;
    if (id === 'sizes') {
      showNext = true; canContinue = !sizeKeys(answers).some(key => invalidSizes[key]); hint = 'Modifiable dans le rapport';
      body = <div className="space-y-4">{sizeKeys(answers).map(key => <SizeRow key={key} sizeKey={key} value={answers.sizes?.[key]} onChange={v => setSize(key, v)} onValidityChange={bad => setInvalidSizes(old => ({ ...old, [key]: bad }))} />)}</div>;
    } else if (id === 'place') {
      showNext = true; canContinue = !!answers.governorate; hint = answers.governorate ? `Chantier à ${answers.governorate}` : 'Choisissez un gouvernorat';
      body = <div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{TOP_GOVS.map(([g, r]) => <button key={g} type="button" aria-pressed={answers.governorate === g} onClick={() => set({ governorate: g })}
          className={`rounded-card border-2 bg-white px-4 py-3 text-left font-semibold ${answers.governorate === g ? 'border-teal bg-teal/5' : 'border-ink/10 hover:border-ink/30'} ${focus}`}>{g}<small className="block text-xs font-normal text-ink/60">{r}</small></button>)}</div>
        <div className="mt-5 flex flex-wrap items-center gap-3"><label htmlFor="sim-gov" className="font-semibold">Autre gouvernorat</label>
          <select id="sim-gov" value={TOP_GOVS.some(t => t[0] === answers.governorate) ? '' : answers.governorate ?? ''} onChange={e => e.target.value && set({ governorate: e.target.value })} className={`min-h-11 rounded-control border border-ink/20 bg-white px-3 ${focus}`}>
            <option value="">Choisir…</option>{GOVS.map(g => <option key={g}>{g}</option>)}</select></div>
        <label className="mt-4 flex items-center gap-3 text-ink/80"><input type="checkbox" className="h-5 w-5 accent-teal" checked={!!answers.abroad} onChange={e => set({ abroad: e.target.checked })} /> Je vis à l’étranger et suivrai le chantier à distance</label>
      </div>;
    } else {
      const q = OPTIONS[id];
      const current = q.multi ? ((answers[id as 'rooms' | 'wishes'] as string[] | undefined) ?? []) : NUMERIC_STEPS.includes(id) ? String(answers[id as keyof Answers] ?? '') : answers[id as keyof Answers];
      const on = (v: string) => q.multi ? (current as string[]).includes(v) : current === v;
      showNext = !!q.multi; optional = !!q.optional;
      if (q.multi) { const n = (current as string[]).length; canContinue = optional || n > 0; hint = n ? `${n} sélectionné${n > 1 ? 's' : ''}` : 'Touchez une ou plusieurs images'; }
      body = <div className={`grid gap-3 ${q.cols}`}>{q.opts.map(o => <button key={o.v} type="button" aria-pressed={on(o.v)} onClick={() => q.multi ? toggle(id as 'rooms' | 'wishes', o.v) : choose(id, o.v)}
        className={`group relative overflow-hidden rounded-panel border-2 bg-white text-left transition ${q.compact ? 'max-sm:grid max-sm:grid-cols-[7rem_1fr]' : ''} ${on(o.v) ? 'border-teal ring-2 ring-teal/20' : 'border-ink/10 hover:border-ink/30'} ${focus}`}>
        {o.i ? <div className={`overflow-hidden bg-ink/5 ${q.compact ? 'max-sm:h-full max-sm:min-h-24 sm:aspect-[5/2]' : 'aspect-[4/3]'}`}><Photo name={o.i} className="transition duration-300 group-hover:scale-[1.03]" /></div> : null}
        {q.multi ? <span aria-hidden="true" className={`absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 text-sm font-bold ${on(o.v) ? 'border-teal bg-teal text-white' : 'border-white bg-white/80 text-transparent'}`}>✓</span> : null}
        <div className={`${o.i ? 'p-4' : 'p-5'} ${q.compact ? 'max-sm:self-center' : ''}`}><b className="block text-base">{o.l}</b><small className="mt-1 block text-sm text-ink/65">{o.d}</small></div>
      </button>)}</div>;
    }
    return <div className="min-h-screen bg-sand pb-28 text-ink">
      {header(known ? `Question ${step} sur ${total}` : `Question ${step}`, step, total)}
      <main className="mx-auto max-w-6xl px-5 py-8 md:px-6 md:py-12">
        <Trail answers={answers} steps={steps} current={id} onEdit={s => go(s)} />
        <p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Simulation gratuite · {isLast ? 'dernière question' : `environ ${Math.max(1, Math.ceil((total - step) * 0.3))} min`}</p>
        <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-bold leading-tight outline-none md:text-4xl">{title}</h1>
        <p className="mt-3 max-w-2xl text-ink/70">{sub}</p>
        <div className="mt-8">{body}</div>
      </main>
      {showNext ? <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-white/95 backdrop-blur"><div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-5 py-3 md:px-6">
        <span className="mr-auto text-sm text-ink/60">{hint}</span>
        <button disabled={!canContinue} onClick={() => go(nextOf(id))} className={`rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-tealdark disabled:opacity-40 ${focus}`}>{optional && !answers.wishes?.length ? 'Passer' : 'Continuer'}</button>
      </div></div> : null}
    </div>;
  }

  if (screen === 'analyse' || !report) {
    const failed = !!catalog && !report;
    if (failed) return <div className="min-h-screen bg-sand text-ink">{header('Votre rapport')}<main className="mx-auto max-w-xl px-5 py-20 text-center"><h1 ref={heading} tabIndex={-1} className="text-3xl font-bold">Votre rapport n’a pas pu être calculé</h1><p className="mt-4 text-ink/70">Vos réponses sont conservées. Vous pouvez réessayer ou revenir à vos questions.</p><div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><button type="button" onClick={() => { setScreen('analyse'); retryCatalog.current(); }} className={`rounded-control bg-vif px-6 py-3 font-semibold text-white ${focus}`}>Réessayer</button><button type="button" onClick={() => { const index = steps.indexOf('sizes'); setHistory(index > 0 ? steps.slice(0, index) : []); setScreen(index >= 0 ? 'sizes' : 'kind'); }} className={`rounded-control border border-ink/20 px-6 py-3 font-semibold ${focus}`}>Revenir aux questions</button></div></main></div>;
    const lines = ['Lecture du référentiel BTP publié', 'Composition des lots de votre projet', 'Évaluation de la complexité et des durées', 'Calcul du coût avec les prix indicatifs', 'Préparation de votre rapport'];
    return <div className="min-h-screen bg-sand text-ink">{header('Votre rapport')}
      <main className="mx-auto grid max-w-5xl gap-8 px-5 py-12 md:grid-cols-2 md:items-center md:px-6">
        <div className="aspect-[4/3] overflow-hidden rounded-panel"><Photo name="analyse" /></div>
        <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Rapport en préparation</p>
          <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-bold outline-none">Nous analysons votre projet…</h1>
          <ol className="mt-6 space-y-3" aria-live="polite">{lines.map((l, i) => <li key={l} className={`flex items-center gap-3 ${i < analyseStep ? 'text-ink' : i === analyseStep ? 'font-semibold text-teal' : 'text-ink/40'}`}>
            <span aria-hidden="true" className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${i < analyseStep ? 'bg-teal text-white' : 'border-2 border-current'}`}>{i < analyseStep ? '✓' : ''}</span>{l}</li>)}</ol>
          {!catalog ? <p className="mt-6 text-sm text-ink/60" role="status">Chargement du référentiel…</p> : <button onClick={() => setScreen('report')} className={`mt-6 text-sm font-semibold text-teal underline ${focus}`}>Voir le rapport tout de suite</button>}
        </div></main></div>;
  }

  // ---------- Rapport ----------
  const selectedLots = report.lots.filter(l => l.selected);
  const hasLots = report.lots.length > 0;
  const selectedWorks = selectedLots.reduce((n, l) => n + l.works.filter(w => w.selected).length, 0);
  const fenceScenario = answers.other === 'fence' && report.cost.demo;
  const costValue = report.cost.status === 'unavailable' ? 'Sur devis'
    : report.cost.perUnit ? costRange(report.cost)
    : [report.cost.totalMin, report.cost.totalMax].map(n => kt(n).replace(/ /g, '\u202f')).join(' – ') + ' TND';
  const duration = report.schedule.status === 'unavailable' ? 'À venir' : durationLabel(report.schedule.totalMinDays, report.schedule.totalMaxDays);
  // Le prix au m² habitable ne compte que la maison, pas les options (piscine, garage…).
  const excluded = exclusions(report.cost);
  const isExtra = (code: string) => /^estimate\.(construction|renovation\.added)\./.test(code);
  const extrasPriced = report.cost.lines.some(l => isExtra(l.code));
  const houseCost = (bound: 'min' | 'max') => report.cost.lines.filter(l => !isExtra(l.code)).reduce((sum, l) => sum + l[bound], 0);
  const configurable = answers.kind === 'construction' && !!report.cost.guide && !report.cost.perUnit && !!answers.sizes?.surface && report.sources.some(s => s.code === OWN_GUIDE);
  const missingSizes = configurable ? [] : sizeKeys(answers).filter(k => !answers.sizes?.[k]);
  const kpi = (id: typeof tab, label: string, value: string, sub: string, extra?: React.ReactNode) => <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id}
    className={`rounded-panel border-2 bg-white p-4 text-left ${tab === id ? 'border-teal' : 'border-ink/10 hover:border-ink/30'} ${focus}`}>
    <span className="block text-xs font-semibold uppercase tracking-wider text-ink/60">{label}</span><span className="mt-1 block text-xl font-bold [overflow-wrap:anywhere]">{value}</span>{extra}<span className="mt-1 block text-xs text-ink/60">{sub}</span></button>;
  const meter = <span className="mt-2 flex gap-1" aria-hidden="true">{[1, 2, 3, 4, 5].map(i => <i key={i} className={`h-1.5 flex-1 rounded-full ${i <= report.complexity.level ? 'bg-clay' : 'bg-ink/10'}`} />)}</span>;

  if (screen === 'contact' || screen === 'sent') {
    return <div className="min-h-screen bg-sand text-ink">{header(screen === 'sent' ? 'Rapport envoyé' : 'Rapport complet')}
      <main className="mx-auto grid max-w-6xl gap-10 px-5 py-10 md:px-6 lg:grid-cols-[1.1fr_.9fr] [&>*]:min-w-0">
        {screen === 'sent' && sent ? <div>
          <div className="rounded-panel border border-teal/30 bg-teal/5 p-5"><h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">Votre rapport est en route, {contact.firstName} !</h1>
            <p className="mt-2 text-ink/75">Le PDF (réf. {sent.reference}) a été envoyé à <b>{sent.email}</b>. Pensez à vérifier vos courriers indésirables.</p></div>
          <div className="mt-6 rounded-panel border border-ink/10 bg-white p-6"><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Étape suivante, facultative</p>
            <h2 className="mt-2 text-2xl font-bold">Transformez votre simulation en chantier</h2>
            <p className="mt-2 text-ink/70">Créez votre espace client gratuit : {hasLots ? `vos ${selectedWorks} travaux et ${selectedLots.length} lots sont repris dans un brouillon de chantier` : 'votre simulation devient un brouillon de chantier'}, que vous complétez avant de recevoir des offres.</p>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row"><button onClick={() => continueToAccount('register')} className={`rounded-xl bg-teal px-6 py-3 font-semibold text-white hover:bg-tealdark ${focus}`}>Créer mon espace client</button>
              <button onClick={() => continueToAccount('login')} className={`rounded-xl border-2 border-ink px-6 py-3 font-semibold ${focus}`}>J’ai déjà un compte</button></div></div>
          <button onClick={() => setScreen('report')} className={`mt-6 text-sm font-semibold text-teal underline ${focus}`}>Revenir au rapport</button>
        </div> : <div>
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Rapport complet offert</p>
          <h1 ref={heading} tabIndex={-1} className="mt-2 text-3xl font-bold outline-none md:text-4xl">Où vous envoyer votre rapport ?</h1>
          <p className="mt-3 text-ink/70">Vous recevez par e-mail le PDF complet à votre nom : coût par poste et ses sources, complexité, durées, lots et points à vérifier.</p>
          <form onSubmit={submitContact} noValidate className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Prénom" autoComplete="given-name" value={contact.firstName} onChange={v => setContact(c => ({ ...c, firstName: v }))} />
              <Field label="Nom" autoComplete="family-name" value={contact.lastName} onChange={v => setContact(c => ({ ...c, lastName: v }))} />
            </div>
            <Field label="Téléphone mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder={answers.abroad ? '+33 6 12 34 56 78' : '+216 20 123 456'} value={contact.phone} onChange={v => setContact(c => ({ ...c, phone: v }))} />
            <Field label="Adresse e-mail" type="email" autoComplete="email" placeholder="vous@exemple.tn" value={contact.email} onChange={v => setContact(c => ({ ...c, email: v }))} />
            <label className="flex items-start gap-3 text-sm text-ink/80"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-teal" checked={consent} onChange={e => setConsent(e.target.checked)} />
              <span>J’accepte que D.A.O. enregistre ces informations et ma simulation pour m’envoyer ce rapport par e-mail. Elles ne sont ni revendues ni utilisées à d’autres fins.</span></label>
            {formError ? <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{formError}</p> : null}
            <button disabled={sending} className={`w-full sm:w-auto rounded-xl bg-teal px-6 py-3.5 font-semibold text-white hover:bg-tealdark disabled:opacity-50 ${focus}`}>{sending ? 'Envoi en cours…' : 'Recevoir mon rapport gratuit'}</button>
          </form>
          <button onClick={() => setScreen('report')} className={`mt-4 text-sm font-semibold text-teal underline ${focus}`}>← Revenir au rapport</button>
        </div>}
        <aside className="rounded-panel border border-ink/10 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink/60">Votre rapport</p>
          <h2 className="mt-1 text-xl font-bold">{report.title}</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-card bg-sand p-3"><dt className="text-ink/60">Coût indicatif</dt><dd className="font-bold">{costValue}</dd></div>
            <div className="rounded-card bg-sand p-3"><dt className="text-ink/60">Complexité</dt><dd className="font-bold">{report.complexity.label}</dd></div>
            <div className="rounded-card bg-sand p-3"><dt className="text-ink/60">Durée</dt><dd className="font-bold">{duration}</dd></div>
            {hasLots ? <div className="rounded-card bg-sand p-3"><dt className="text-ink/60">Lots</dt><dd className="font-bold">{selectedLots.length} lots, {selectedWorks} travaux</dd></div> : <div className="rounded-card bg-sand p-3"><dt className="text-ink/60">Points à vérifier</dt><dd className="font-bold">{report.checks.length}</dd></div>}
          </dl>
          <ul className="mt-5 space-y-2 text-sm text-ink/75">{['Coût indicatif par poste et son origine', 'Complexité et ses raisons', 'Durée par phase', 'Lots et travaux retenus', 'Points à vérifier et qui s’en charge'].map(t => <li key={t} className="flex gap-2"><span className="font-bold text-teal" aria-hidden="true">✓</span>{t}</li>)}</ul>
          <p className="mt-4 text-xs text-ink/60">Estimation indicative, non contractuelle.</p>
        </aside>
      </main></div>;
  }

  return <div className="min-h-screen bg-sand pb-24 text-ink">
    {header('Votre rapport')}
    <section className="border-b border-ink/10 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-ink/60">Référentiel {report.catalogVersion ?? 'D.A.O.'} · estimation indicative</p>
            <h1 ref={heading} tabIndex={-1} className="mt-2 text-3xl font-bold leading-tight outline-none md:text-4xl">{report.title}</h1>
            {report.summary.length ? <p className="mt-2 max-w-2xl text-ink/70">{report.summary.join(' ')}</p> : null}
            <Trail answers={answers} steps={steps} current={null} onEdit={s => go(s)} /></div>
          {limited ? <p className="hidden shrink-0 rounded-xl lg:block bg-deck-closed px-5 py-3 text-center font-semibold text-ink/70">Rapport PDF : bientôt disponible</p> : <button onClick={() => go('contact')} className={`hidden shrink-0 rounded-xl bg-teal px-6 py-3.5 lg:block font-semibold text-white hover:bg-tealdark ${focus}`}>Recevoir le rapport complet (PDF)</button>}
        </div>
        <div className={`mt-6 grid grid-cols-2 gap-3 ${hasLots ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}>
          {kpi('cost', 'Coût indicatif', costValue, report.cost.perUnit ? 'Précisez la dimension' : excluded ? excluded : report.cost.guide ? extrasPriced ? answers.kind === 'construction' ? 'Maison et options choisies' : 'Travaux ajoutés compris' : 'Repère national hors options' : fenceScenario ? 'Simulation à confirmer par devis' : report.cost.status === 'partial' ? 'Partiel : voir le détail' : report.cost.status === 'complete' ? 'Fourchette indicative' : 'Aucun prix vérifié')}
          {kpi('complexity', 'Complexité', report.complexity.label, `Niveau ${report.complexity.level} sur 5`, meter)}
          {kpi('duration', 'Durée estimée', duration, report.schedule.status === 'unavailable' ? 'Pas encore de durée vérifiée' : 'Indicative, par phase')}
          {hasLots ? kpi('lots', 'Lots de travaux', String(selectedLots.length), `${selectedWorks} travaux · un professionnel par lot`) : null}
          {kpi('checks', 'Points à vérifier', String(report.checks.length), 'Avant de démarrer')}
        </div>
      </div>
    </section>
    <main className="mx-auto grid max-w-6xl gap-8 px-5 py-8 md:px-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <div role="tablist" aria-label="Détail du rapport" className="flex gap-1 overflow-x-auto border-b border-ink/10">
          {([['cost', 'Coût'], ['lots', 'Lots et travaux'], ['duration', 'Durée'], ['complexity', 'Complexité'], ['checks', 'Points à vérifier']] as const).filter(([k]) => hasLots || k !== 'lots').map(([k, l]) =>
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold ${tab === k ? 'border-teal text-teal' : 'border-transparent text-ink/60 hover:text-ink'} ${focus}`}>{l}</button>)}
        </div>
        <div role="tabpanel" className="pt-6">
          {tab === 'cost' ? <div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Estimation indicative</p>
                <p className="mt-1 text-3xl font-bold">{report.cost.status === 'unavailable' ? 'Pas encore chiffrable' : costRange(report.cost)}</p>
                {excluded ? <p className="mt-1 font-semibold text-tealdark">{excluded}</p> : null}
                {report.cost.status !== 'unavailable' && answers.kind === 'construction' && answers.sizes?.surface ? <p className="mt-1 text-sm text-ink/60">Soit {tnd(houseCost('min') / answers.sizes.surface)} à {tnd(houseCost('max') / answers.sizes.surface)} par m² habitable{extrasPriced ? ', hors options' : ''}</p> : null}</div>
              {report.cost.tierApplies ? <div><p className="mb-1.5 text-sm font-semibold text-ink/60">Gamme de finitions</p><div role="group" aria-label="Gamme de finitions" className="inline-flex rounded-xl bg-ink/5 p-1">
                {TIERS.map(([k, l]) => <button key={k} aria-pressed={answers.tier === k} onClick={() => set({ tier: k })} className={`rounded-lg px-4 py-2 text-sm font-semibold ${answers.tier === k ? 'bg-white text-teal shadow-sm' : 'text-ink/60'} ${focus}`}>{l}</button>)}</div></div> : null}
            </div>
            {missingSizes.map(k => <div key={k} className="mt-4 rounded-card bg-teal/5 p-4"><SizeRow sizeKey={k} value={undefined} onChange={v => setSize(k, v)} compact /></div>)}
            {answers.kind === 'building' && answers.sizes?.total && answers.levels && report.cost.lines.length ? <BuildingSettings total={costValue} area={answers.sizes.total} levels={answers.levels} onArea={v => { if (v) setSize('total', v); }} onLevels={levels => set({ levels })} /> : null}
            {configurable ? <ProjectSettings answers={answers} total={costValue} onSize={setSize} onWish={toggleWish} onReset={resetSizes} /> : null}
            {report.cost.guide && <p role="note" className="mt-4 rounded-card bg-sand p-3 text-sm text-ink/85">{report.cost.notes[0]} {report.cost.perUnit && report.cost.notes[1]}</p>}
            {fenceScenario && <p className="mt-4 text-sm text-ink/80">{report.cost.notes[0]}</p>}
            {report.cost.demo ? <p role="note" className="mt-4 rounded-card border border-amber-300 bg-amber-50 p-3 text-sm text-ink/85"><b>Montants calculés par D.A.O.</b> Toutes taxes comprises, pas encore relus par un professionnel.</p> : null}
            {report.cost.status === 'unavailable' ? <p className="mt-6 rounded-card border border-ink/10 bg-white p-4 text-ink/75"><b>Estimation indisponible pour l’instant.</b> Aucun prix vérifié par D.A.O. ne couvre encore ce projet et nous ne publions pas d’estimation non sourcée. Recevez le rapport complet par e-mail : les professionnels vous répondront par devis, lot par lot.</p>
              : <CostBars report={report} />}
            {report.cost.unpriced.length ? <p className="mt-4 text-sm text-ink/70"><b>Postes à préciser sur devis :</b> {report.cost.unpriced.map(u => u.label).join(', ')}.</p> : null}
            <div className="mt-6 rounded-card border border-clay/30 bg-clay/5 p-4 text-sm text-ink/80"><b>Estimation indicative, non contractuelle.</b> {report.cost.guide ? 'Cet ordre de grandeur national est à confirmer par devis local.' : report.cost.demo ? 'Calculée à partir de vos réponses et de fourchettes calculées par D.A.O. Ce n’est pas un devis.' : 'Calculée à partir de vos réponses et de prix publics vérifiés par D.A.O. (sources citées dans le PDF). Ce n’est pas un devis.'}</div>
            {report.sources.length ? <p className="mt-3 text-xs text-ink/60">Sources : {report.sources.map((s, i) => <span key={s.code}>{i ? ' · ' : ''}{s.uri ? <a className="underline" href={s.uri} target="_blank" rel="noopener noreferrer">{s.publisher}</a> : s.publisher}</span>)}</p> : null}
          </div> : null}
          {tab === 'lots' ? <div className="space-y-3">{report.lots.map((lot, n) => <details key={lot.id} open={n < 2 && lot.selected} className="rounded-panel border border-ink/10 bg-white">
            <summary className={`flex cursor-pointer list-none items-center gap-3 p-4 ${focus}`}><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-bold ${lot.selected ? 'bg-ink text-white' : 'bg-ink/10 text-ink/50'}`}>{n + 1}</span>
              <span className="flex-1"><b className={lot.selected ? '' : 'text-ink/50'}>{lot.label}</b><small className="block text-ink/60">{lot.works.filter(w => w.selected).length} travaux retenus sur {lot.works.length}</small></span><span aria-hidden="true" className="text-ink/40">▾</span></summary>
            <ul className="border-t border-ink/10 p-2">{lot.works.map(w => <li key={w.id}><label className="flex cursor-pointer items-start gap-3 rounded-card p-3 hover:bg-sand">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-teal" checked={w.selected} onChange={e => toggleWork(w.code, e.target.checked)} />
              <span className="flex-1"><b className={w.selected ? '' : 'text-ink/60'}>{w.label}</b><small className="block text-ink/60">{w.reason}</small></span>
              {RELEVANCE[w.relevance] ? <span className="rounded-full bg-ink/5 px-2 py-1 text-xs font-semibold text-ink/70">{RELEVANCE[w.relevance]}</span> : null}</label></li>)}</ul>
          </details>)}</div> : null}
          {tab === 'duration' ? <Schedule report={report} /> : null}
          {tab === 'complexity' ? <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Complexité du projet</p>
            <div className="mt-1 flex flex-wrap items-center gap-4"><p className="text-3xl font-bold">{report.complexity.label}</p><span className="w-44">{meter}</span></div>
            <p className="mt-1 text-sm text-ink/60">Niveau {report.complexity.level} sur 5, selon les facteurs ci-dessous (règles D.A.O., indicatif).</p>
            <ul className="mt-5 space-y-3">{report.complexity.factors.map(f => <li key={f.label} className="rounded-card border border-ink/10 bg-white p-4"><b>{f.label}</b><p className="mt-1 text-sm text-ink/70">{f.detail}</p></li>)}</ul></div> : null}
          {tab === 'checks' ? <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">À vérifier avant de démarrer</p>
            <ul className="mt-4 space-y-3">{report.checks.map(c => <li key={c.title} className="flex flex-col gap-1 rounded-card border border-ink/10 bg-white p-4 sm:flex-row sm:items-start sm:justify-between"><span><b>{c.title}</b><small className="block text-sm text-ink/70">{c.detail}</small></span><span className="shrink-0 rounded-full bg-sand px-3 py-1 text-xs font-semibold text-ink/70">{c.who}</span></li>)}</ul></div> : null}
        </div>
      </div>
      <aside className="h-fit rounded-panel border border-ink/10 bg-white p-6 lg:sticky lg:top-24">
        <div className="-mx-6 -mt-6 mb-5 aspect-[16/9] overflow-hidden rounded-t-panel"><Photo name={answers.kind === 'construction' ? (answers.model === 'r1_flat' ? 'r1loc' : answers.model === 'single_storey' ? 'plainpied' : 'r1') : answers.kind === 'building' ? 'chantier' : answers.kind === 'other' ? ({ extension: 'agrandir', pool: 'piscine', hangar: 'garage', fence: 'jardin' } as Record<string, string>)[answers.other ?? ''] ?? 'exterieur' : 'renover'} /></div>
        <h2 className="text-xl font-bold">Votre rapport complet</h2>
        <p className="mt-1 text-sm text-ink/65">Un PDF à garder et à montrer aux professionnels.</p>
        <ul className="mt-4 space-y-2 text-sm">{['Coût par poste et ses sources', 'Durée par phase', 'Lots et travaux retenus', 'Points à vérifier'].map(t => <li key={t} className="flex gap-2"><span className="font-bold text-teal" aria-hidden="true">✓</span>{t}</li>)}</ul>
        {limited ? <p className="mt-5 hidden w-full rounded-xl lg:block bg-deck-closed px-5 py-3 text-center font-semibold text-ink/70">Rapport PDF : bientôt disponible</p> : <button onClick={() => go('contact')} className={`mt-5 hidden w-full rounded-xl bg-teal px-5 py-3 font-semibold text-white hover:bg-tealdark lg:block ${focus}`}>Recevoir mon rapport PDF</button>}
        {limited ? null : <p className="mt-2 hidden text-center text-xs text-ink/60 lg:block">Gratuit, par e-mail</p>}
        <button onClick={() => continueToAccount('register')} className={`mt-4 w-full rounded-xl border-2 border-ink px-5 py-3 font-semibold ${focus}`}>Créer mon chantier</button>
      </aside>
    </main>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-white/95 px-5 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">{limited ? <p className="w-full rounded-xl bg-deck-closed px-5 py-3 text-center font-semibold text-ink/70">Rapport PDF : bientôt disponible</p> : <Button type="button" onClick={() => go('contact')} className="min-h-12 w-full text-base">Recevoir le rapport complet (PDF)</Button>}</div>
  </div>;
}

function Field({ label, onChange, ...props }: { label: string; onChange: (value: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  return <label className="block text-sm font-semibold">{label}<input {...props} onChange={e => onChange(e.target.value)} className={`mt-1.5 block min-h-12 w-full rounded-control border border-ink/20 bg-white px-3 text-base font-normal ${focus}`} /></label>;
}

function dimensionValue(text: string, [min, max]: [number, number]): number | null {
  const normal = text.replace(',', '.');
  const n = Number(normal);
  return /^\d{1,5}(?:\.\d)?$/.test(normal) && n >= min && n <= max ? n : null;
}

function SizeRow({ sizeKey, value, onChange, onValidityChange, compact = false }: { sizeKey: AreaKey; value: number | undefined; onChange: (value: number | null) => void; onValidityChange?: (bad: boolean) => void; compact?: boolean }) {
  const size = SIZES[sizeKey];
  const unit = size.unit ?? 'm²';
  const [custom, setCustom] = useState<string | null>(null);
  const input = custom ?? (value != null && !size.vals.includes(value) ? String(value).replace('.', ',') : '');
  const limits = SIZE_LIMITS[sizeKey];
  const bad = input !== '' && dimensionValue(input, limits) === null;
  const select = (v: number | null) => { setCustom(null); onValidityChange?.(false); onChange(v); };
  return <div className={`flex flex-col gap-3 ${compact ? '' : 'rounded-panel border border-ink/10 bg-white p-4'} sm:flex-row sm:items-center`}>
    <div className="flex items-center gap-3 sm:w-56">{compact ? null : <span className="h-12 w-16 shrink-0 overflow-hidden rounded-card"><Photo name={size.i} /></span>}<b>{size.l}{compact ? ' : non précisée' : ''}{!compact && size.hint ? <small className="block text-sm font-normal text-ink/60">{size.hint}</small> : null}</b></div>
    <div className="flex flex-wrap items-center gap-2">
      {size.vals.map(v => <button key={v} type="button" aria-pressed={value === v} onClick={() => select(v)} className={`min-h-11 rounded-full border-2 px-4 text-sm font-semibold ${value === v ? 'border-teal bg-teal text-white' : 'border-ink/15 bg-white hover:border-ink/40'} ${focus}`}>{v} {unit}</button>)}
      <label className="flex items-center gap-1 text-sm"><span className="sr-only">Autre valeur ({unit})</span><input inputMode="decimal" placeholder="Autre" value={input} aria-invalid={bad} onChange={e => { const text = e.target.value; setCustom(text); const n = dimensionValue(text, limits); onValidityChange?.(text !== '' && n === null); if (!compact && (!text || n !== null)) onChange(n); }} onBlur={() => { if (compact && !bad && input) onChange(dimensionValue(input, limits)); }} className={`min-h-11 w-20 rounded-full border-2 border-ink/15 px-3 ${focus}`} /> {unit}</label>
      {!compact ? <button type="button" aria-pressed={value == null} onClick={() => select(null)} className={`min-h-11 rounded-full border-2 px-4 text-sm font-semibold ${value == null ? 'border-ink bg-ink text-white' : 'border-ink/15 bg-white'} ${focus}`}>Je ne sais pas</button> : null}
      {bad ? <small role="alert" className="w-full text-red-700">{`De ${limits[0]} à ${limits[1]} ${unit}, une décimale maximum.`}</small> : null}
    </div></div>;
}

const round = `grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink/20 bg-white text-xl font-semibold hover:border-ink/40 disabled:opacity-40 ${focus}`;
function Stepper({ label, value, limits: [min, max], onChange }: { label: string; value: number; limits: [number, number]; onChange: (value: number) => void }) {
  return <div role="group" aria-label={label} className="flex items-center justify-between gap-3 py-2"><span className="font-semibold">{label}</span>
    <span className="flex items-center gap-1"><button type="button" aria-label="Moins" disabled={value <= min} onClick={() => onChange(value - 1)} className={round}>−</button>
      <output className="w-9 text-center text-lg font-bold tabular-nums">{value}</output>
      <button type="button" aria-label="Plus" disabled={value >= max} onClick={() => onChange(value + 1)} className={round}>+</button></span></div>;
}
function AreaField({ label, value, limits: [min, max], onChange }: { label: string; value: number | undefined; limits: [number, number]; onChange: (value: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const bad = !!draft && dimensionValue(draft, [min, max]) === null;
  return <label className="flex items-center justify-between gap-3 py-2"><span className="font-semibold">{label}{bad ? <small role="alert" className="block font-normal text-red-700">{`De ${min} à ${max} m², une décimale maximum.`}</small> : null}</span>
    <span className="flex shrink-0 items-center gap-2 text-sm text-ink/70"><input inputMode="decimal" aria-invalid={bad} placeholder="À préciser" value={draft ?? value ?? ''}
      onChange={e => { const text = e.target.value, n = dimensionValue(text, [min, max]); setDraft(text); if (!text || n !== null) onChange(n); }}
      onBlur={() => { if (!bad) setDraft(null); }} className={`h-11 w-28 rounded-control border bg-white px-3 text-right text-base font-semibold text-ink placeholder:text-sm placeholder:font-normal ${bad ? 'border-red-600' : 'border-ink/20'} ${focus}`} /> m²</span></label>;
}

/** Réglages du projet dans le rapport : tout est déjà proposé, chaque changement recalcule le budget aussitôt. */
function ProjectSettings({ answers, total, onSize, onWish, onReset }: { answers: Partial<Answers>; total: string; onSize: (key: SizeKey, value: number | null) => void; onWish: (wish: Wish) => void; onReset: () => void }) {
  const scope = siteScope(answers), plan = sitePlan(scope), usual = usualRooms(scope.surface!, dwellingsOf(answers.model)), sizes = answers.sizes ?? {};
  const has = (wish: Wish) => scope.wishes.includes(wish);
  const stepper = (key: DetailKey, label: string, proposed: number) => <Stepper label={label} value={sizes[key] ?? proposed} limits={SIZE_LIMITS[key]} onChange={v => onSize(key, v)} />;
  const area = (key: SizeKey, label: string, value: number | undefined) => <AreaField label={label} value={value} limits={SIZE_LIMITS[key]} onChange={v => { if (key !== 'surface' || v) onSize(key, v); }} />;
  const changed = [...DETAILS, 'pool' as const].some(key => key !== 'land' && sizes[key]);
  return <section aria-labelledby="sim-reglages" className="mt-6 rounded-panel border border-ink/10 bg-white p-4 md:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4"><h2 id="sim-reglages" className="text-lg font-bold">Ajustez votre projet</h2>
      {changed ? <button type="button" onClick={onReset} className={`min-h-11 text-sm font-semibold text-teal underline ${focus}`}>Revenir aux valeurs proposées</button> : null}</div>
    <p className="text-sm text-ink/65">Tout est déjà proposé. Le prix suit chaque changement.</p>
    <div role="group" aria-label="Options" className="mt-3 flex flex-wrap gap-2">{OPTIONS.wishes.opts.map(o => { const on = has(o.v as Wish);
      return <button key={o.v} type="button" aria-pressed={on} onClick={() => onWish(o.v as Wish)} className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${on ? 'border-teal bg-teal/5 text-tealdark' : 'border-ink/20 bg-white text-ink/70 hover:border-ink/40'} ${focus}`}><span aria-hidden="true">{on ? '✓ ' : '+ '}</span><span>{o.l}</span></button>; })}</div>
    <div className="mt-3 grid gap-x-10 sm:grid-cols-2 [&>*]:border-t [&>*]:border-ink/10">
      {area('surface', 'Surface habitable', sizes.surface)}{area('land', 'Terrain', sizes.land)}
      {stepper('bedroomCount', 'Chambres', usual.bedroomCount)}{stepper('bathroomCount', 'Salles de bain', usual.bathroomCount)}
      {has('kitchen') ? stepper('kitchenCount', 'Cuisines équipées', plan.kitchens) : null}{has('garage') ? stepper('garageCars', 'Voitures au garage', plan.cars) : null}
      {has('terrace') ? area('terrace', 'Terrasse', plan.terrace) : null}{has('garden') ? area('garden', 'Jardin', plan.garden) : null}{has('pool') ? area('pool', 'Bassin de la piscine', plan.pool) : null}
    </div>
    {plan.over || plan.tight ? <p role="status" className="mt-3 rounded-card border border-amber-300 bg-amber-50 p-3 text-sm text-ink/85">{plan.over ? `La maison et ses options occupent environ ${plan.used} m² au sol, pour un terrain de ${sizes.land} m².` : `Il ne reste qu’environ ${plan.free} m² libres sur le terrain : accès et reculs à vérifier.`}</p> : null}
    <p aria-live="polite" className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 border-t border-ink/10 pt-3 text-lg font-bold"><span>Total indicatif</span><span className="whitespace-nowrap">{total}</span></p>
  </section>;
}

/** Bâtiment : la question donne un ordre de grandeur, le nombre exact de niveaux se règle ici. */
function BuildingSettings({ total, area, levels, onArea, onLevels }: { total: string; area: number; levels: number; onArea: (value: number | null) => void; onLevels: (value: number) => void }) {
  return <section aria-labelledby="sim-reglages" className="mt-6 rounded-panel border border-ink/10 bg-white p-4 md:p-5">
    <h2 id="sim-reglages" className="text-lg font-bold">Ajustez votre projet</h2>
    <p className="text-sm text-ink/65">Indiquez le nombre exact de niveaux : le prix suit chaque changement.</p>
    <div className="mt-3 grid gap-x-10 sm:grid-cols-2 [&>*]:border-t [&>*]:border-ink/10">
      <AreaField label="Surface totale construite" value={area} limits={SIZE_LIMITS.total} onChange={onArea} />
      <Stepper label="Nombre de niveaux" value={levels} limits={[1, 30]} onChange={onLevels} /></div>
    <p aria-live="polite" className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 border-t border-ink/10 pt-3 text-lg font-bold"><span>Total indicatif</span><span className="whitespace-nowrap">{total}</span></p>
  </section>;
}

function CostBars({ report }: { report: Report }) {
  const max = Math.max(1, ...report.cost.lines.map(l => l.max));
  return <ul className="mt-6 space-y-3">{report.cost.lines.map(l => <li key={l.code} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[220px_1fr_auto]">
    <span className="text-sm font-semibold sm:order-1">{l.label}<small className="block font-normal text-ink/55">{l.basis}</small></span>
    <b dir={report.cost.perUnit ? undefined : 'ltr'} className="max-w-[42vw] text-right text-sm sm:order-3">{report.cost.perUnit ? costRange(report.cost) : kt(l.min) + ' – ' + kt(l.max)}</b>
    <span className="relative col-span-2 h-3 rounded-full bg-ink/5 sm:order-2 sm:col-span-1" aria-hidden="true"><i className="absolute inset-y-0 left-0 rounded-full bg-teal/25" style={{ width: `${Math.max(0, l.max) / max * 100}%` }} /><i className="absolute inset-y-0 left-0 rounded-full bg-teal" style={{ width: `${Math.max(0, l.min) / max * 100}%` }} /></span>
  </li>)}<li className="flex flex-wrap justify-between border-t border-ink/10 pt-3 font-bold"><span>{report.cost.perUnit ? "Prix unitaire" : "Total indicatif"}</span><span>{costRange(report.cost)}</span></li></ul>;
}

function Schedule({ report }: { report: Report }) {
  const s = report.schedule;
  if (s.status === 'unavailable') return <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Durée indicative</p><p className="mt-2 text-2xl font-bold">Bientôt disponible</p><p className="mt-2 text-ink/70">{s.notes[0]}</p></div>;
  const total = Math.max(1, s.totalMaxDays);
  return <div><p className="text-sm font-semibold uppercase tracking-[.2em] text-teal">Durée indicative</p><p className="mt-1 text-3xl font-bold">{durationLabel(s.totalMinDays, s.totalMaxDays)}</p>
    <ul className="mt-6 space-y-3">{s.phases.map(p => <li key={p.label} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[200px_1fr_auto]">
      <span className="text-sm font-semibold sm:order-1">{p.label}</span>
      <b className="text-right text-sm sm:order-3">{durationLabel(p.minDays, p.maxDays)}</b>
      <span className="relative col-span-2 h-3 rounded-full bg-ink/5 sm:order-2 sm:col-span-1" aria-hidden="true"><i className="absolute inset-y-0 rounded-full bg-clay/30" style={{ insetInlineStart: `${p.startMinDays / total * 100}%`, width: `${(p.startMaxDays + p.maxDays - p.startMinDays) / total * 100}%` }} /><i className="absolute inset-y-0 rounded-full bg-clay" style={{ insetInlineStart: `${p.startMinDays / total * 100}%`, width: `${p.minDays / total * 100}%` }} /></span></li>)}</ul>
    <p className="mt-4 text-sm text-ink/60">{s.notes.join(' ')}</p></div>;
}

const TRAIL_LABELS: Partial<Record<StepId, (a: Partial<Answers>) => string | null>> = {
  kind: a => a.kind === 'construction' ? 'Construire' : a.kind === 'renovation' ? 'Rénover' : a.kind === 'building' ? 'Bâtiment' : a.kind === 'other' ? 'Autre construction' : null,
  model: a => a.model ? OPTIONS.model.opts.find(o => o.v === a.model)!.l : null,
  stage: a => a.stage ? OPTIONS.stage.opts.find(o => o.v === a.stage)!.l : null,
  dwelling: a => a.dwelling ? OPTIONS.dwelling.opts.find(o => o.v === a.dwelling)!.l : null,
  rooms: a => a.rooms?.length ? OPTIONS.rooms.opts.filter(o => a.rooms!.includes(o.v as any)).map(o => o.l).join(', ') : null,
  condition: a => a.condition ? OPTIONS.condition.opts.find(o => o.v === a.condition)!.l : null,
  wishes: a => a.wishes?.length ? OPTIONS.wishes.opts.filter(o => a.wishes!.includes(o.v as any)).map(o => o.l).join(', ') : null,
  place: a => a.governorate ?? null,
  use: a => a.use ? OPTIONS.use.opts.find(o => o.v === a.use)!.l : null,
  levels: a => a.levels ? `${a.levels} niveau${a.levels > 1 ? 'x' : ''}` : null, // le nombre utilisé par le calcul, réglable dans le rapport
  base: a => a.base ? OPTIONS.base.opts.find(o => o.v === a.base)!.l : null,
  other: a => a.other ? OPTIONS.other.opts.find(o => o.v === a.other)!.l : null,
  extLevels: a => a.extLevels ? OPTIONS.extLevels.opts.find(o => o.v === String(a.extLevels))!.l : null,
  poolType: a => a.poolType ? OPTIONS.poolType.opts.find(o => o.v === a.poolType)!.l : null,
  hangarType: a => a.hangarType ? OPTIONS.hangarType.opts.find(o => o.v === a.hangarType)!.l : null,
  fenceType: a => a.fenceType ? OPTIONS.fenceType.opts.find(o => o.v === a.fenceType)!.l : null,
  fenceHeight: a => a.fenceHeight ? OPTIONS.fenceHeight.opts.find(o => o.v === a.fenceHeight)!.l : null,
};
function Trail({ answers, steps, current, onEdit }: { answers: Partial<Answers>; steps: StepId[]; current: StepId | null; onEdit: (step: StepId) => void }) {
  const end = current ? steps.indexOf(current) : steps.length;
  const chips = steps.slice(0, end).map(s => [s, TRAIL_LABELS[s]?.(answers)] as const).filter(([, l]) => l);
  if (!chips.length) return null;
  return <div className={`mt-4 flex flex-wrap gap-2 ${current ? 'mb-6' : 'lg:mb-6'}`}>{chips.map(([s, l]) => <button key={s} onClick={() => onEdit(s)} className={`inline-flex max-w-full items-center gap-2 rounded-[1.25rem] border border-ink/15 bg-white px-3 py-1.5 text-left text-sm hover:border-ink/40 ${focus}`}><span className="min-w-0">{l}</span><Pencil aria-hidden="true" size={14} className="shrink-0 text-ink/50" /><span className="sr-only"> (modifier)</span></button>)}</div>;
}
