'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeCheck, Lock, MapPin, ShieldCheck } from 'lucide-react';
import { Card, StatCard } from '../ui';
import ProjectHero from '../project-tabs/ProjectHero';
import { Stars } from '../reviews/ReviewStars';
import { plural, professionalTypeNames } from '../professional-display';
import { formatRating } from '../../lib/reviews';
import { webPhoto, type WebPage } from '../../lib/web-professional-types';
import PublicShell from './PublicShell';

const month = (value: string) => new Date(`${value}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const action = 'inline-flex min-h-11 items-center justify-center rounded-field bg-vif px-4 text-sm font-bold text-white transition hover:bg-teal';
const back = { href: '/professionnels', label: 'Tous les professionnels' };

function Photo({ id, alt }: { id: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  return broken ? null : <a href={webPhoto(id)} target="_blank" rel="noopener"><img src={webPhoto(id)} alt={alt} loading="lazy" onError={() => setBroken(true)} className="aspect-[4/3] w-full rounded-field object-cover" /></a>;
}

export default function WebProfessional({ id, initial }: { id: string; initial?: WebPage }) {
  const [page, setPage] = useState<WebPage | null>(initial ?? null), [error, setError] = useState('');
  useEffect(() => {
    if (initial) return;
    let live = true;
    fetch(`/api/public/professionals?id=${encodeURIComponent(id)}`, { cache: 'no-store' }).then(async r => {
      if (!live) return;
      if (r.ok) setPage((await r.json()).data);
      else setError(r.status === 404 ? 'Cette fiche n’est pas ou plus visible.' : 'Cette fiche est momentanément indisponible.');
    }).catch(() => { if (live) setError('Cette fiche est momentanément indisponible.'); });
    return () => { live = false; };
  }, [id, initial]);

  if (!page) return <PublicShell><ProjectHero slim as="h1" photo="/simulateur/chantier.webp" title="Professionnel" back={back} />
    <Card><p role={error ? 'alert' : 'status'} className="text-sm">{error || 'Chargement de la fiche…'}</p></Card></PublicShell>;
  const registrationHref = `/auth/register?returnTo=${encodeURIComponent(`/app/professionals/${id}`)}`;
  const type = professionalTypeNames[page.type ?? ''] ?? 'Professionnel';
  return <PublicShell>
    <ProjectHero slim as="h1" photo={page.photo_id ? webPhoto(page.photo_id) : '/simulateur/chantier.webp'} title={page.name} back={back} aside={<Link href={registrationHref} className={action}>Demander une offre</Link>}>
      <span className="inline-flex flex-wrap items-center gap-x-3"><span className="inline-flex items-center gap-1 font-semibold"><BadgeCheck aria-hidden="true" size={15} />Vérifié par D.A.O.</span><span>{type}</span>{page.city && <span className="inline-flex items-center gap-1"><MapPin aria-hidden="true" size={14} />{page.city}</span>}</span>
    </ProjectHero>
    <div className="grid grid-cols-4 gap-2 sm:gap-3">
      <StatCard compact label="Avis vérifiés" shortLabel="Avis" value={page.reviews ? `${formatRating(page.rating)} / 5` : 'Aucun'} hint={page.reviews ? `${page.reviews} avis` : undefined} />
      <StatCard compact label="Expérience" value={page.years == null ? '—' : `${page.years} ${plural(page.years, 'an')}`} />
      <StatCard compact label="Réalisations" shortLabel="Travaux" value={String(page.works)} />
      <StatCard compact label="Zones" value={String(page.areas.length)} hint={page.areas.slice(0, 3).join(', ') || undefined} />
    </div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_330px]"><div className="min-w-0 space-y-4">
      {page.trades.length > 0 && <Card><h2 className="text-lg font-bold">Métiers et zones</h2><ul className="mt-3 flex flex-wrap gap-2">{page.trades.map(t => <li key={t} className="rounded-chip border border-deck-line px-3 py-1.5 text-[12.5px] font-semibold">{t}</li>)}</ul>
        {page.areas.length > 0 && <p className="mt-3 flex gap-1.5 text-sm text-black/65"><MapPin aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-vif" />{page.areas.join(', ')}</p>}</Card>}
      <Card><h2 className="text-lg font-bold">Réalisations</h2>
        {page.portfolio.length ? <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{page.portfolio.map((work, i) => <figure key={i} className="min-w-0 space-y-2">
          {work.photos.slice(0, 3).map(photo => <Photo key={photo} id={photo} alt={work.title} />)}
          <figcaption className="text-sm font-semibold"><span className="block break-words">{work.title}</span><span className="block text-xs font-normal text-black/55">{[work.place, work.year].filter(Boolean).join(' · ')}</span></figcaption></figure>)}</div>
          : <p className="mt-2 text-sm text-black/55">Aucune réalisation publiée pour le moment.</p>}</Card>
      <Card><h2 className="text-lg font-bold">Avis de clients</h2>
        {page.comments.length ? page.comments.map((item, i) => <div key={i} className="mt-3 border-t border-deck-line pt-3 text-sm"><Stars value={item.rating} size={14} />{item.comment && <p className="mt-1 whitespace-pre-wrap break-words">{item.comment}</p>}<p className="text-xs text-black/55">Client D.A.O. · {month(item.month)}</p>
          {item.response && <p className="mt-2 border-s-2 border-vif ps-3 text-black/70"><b className="block text-xs">Réponse du professionnel</b>{item.response}</p>}</div>)
          : <p className="mt-2 text-sm text-black/55">Pas encore d’avis.</p>}</Card>
    </div><div className="space-y-4">
      <Card><h2 className="text-lg font-bold">Ce que D.A.O. a contrôlé</h2><ul className="mt-3 space-y-2.5 text-sm">{['Le dossier privé du professionnel', 'La fiche et les photos publiées ici', 'Les avis : seuls de vrais clients D.A.O. peuvent en laisser'].map(t => <li key={t} className="flex gap-2"><ShieldCheck aria-hidden="true" size={18} className="shrink-0 text-deck-green" />{t}</li>)}</ul></Card>
      <Card><h2 className="text-lg font-bold">Le contacter</h2><p className="mt-2 flex gap-2 text-sm text-black/65"><Lock aria-hidden="true" size={18} className="shrink-0" />Ses coordonnées ne sont pas affichées ici. Créez un compte gratuit pour lui demander une offre.</p><Link href={registrationHref} className={`mt-3 w-full ${action}`}>Créer mon compte</Link></Card>
    </div></div>
  </PublicShell>;
}
