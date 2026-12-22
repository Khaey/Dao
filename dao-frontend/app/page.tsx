import Link from 'next/link';
import StaffInviteRedirect from '../components/StaffInviteRedirect';
import { HeroStages, SimTeaser } from '../components/HomeDemos';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
const focusDark = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

// Photos déjà publiées avec le simulateur public ; accueil et connexion partagent la même identité (#619).
const steps = [
  { n: '01', label: 'Préparer', title: 'Donnez forme à votre projet.', text: 'Décrivez vos besoins avec le référentiel BTP et organisez vos travaux en lots.', image: '/simulateur/idee.webp', alt: 'Plans de construction' },
  { n: '02', label: 'Choisir', title: 'Entourez-vous des bonnes personnes.', text: 'Consultez les profils, comparez les offres par lot et choisissez les intervenants.', image: '/simulateur/analyse.webp', alt: 'Équipe sur un chantier, vue du dessus' },
  { n: '03', label: 'Suivre', title: 'Gardez la maîtrise.', text: 'Consultez l’avancement, les documents et les constats. Vos décisions restent les vôtres.', image: '/simulateur/maison.webp', alt: 'Intérieur lumineux aménagé' },
];

const distancePoints = ['Suivi des intervenants et travaux', 'Photos, documents et preuves', 'Décisions, planning et budget'];

export default function Home() {
  return (
    <div className="min-h-screen bg-sand text-ink">
      <StaffInviteRedirect />
      <a href="#contenu" className={`sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white ${focusDark}`}>Aller au contenu</a>

      <header className="sticky top-0 z-20 border-b border-line bg-sand/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1390px] items-center justify-between gap-4 px-5 py-4 md:px-10 lg:px-14">
          <Link href="/" aria-label="D.A.O, accueil" className={`rounded-md text-2xl font-extrabold tracking-tight ${focus}`}>D.A.O<span className="text-vif" aria-hidden="true">.</span></Link>
          <nav aria-label="Navigation principale" className="hidden items-center gap-7 text-sm font-medium text-ink/80 md:flex">
            <a className={`rounded-md hover:text-teal ${focus}`} href="#comment-ca-marche">Comment ça marche</a>
            <a className={`rounded-md hover:text-teal ${focus}`} href="#distance">Suivre à distance</a>
            <a className={`rounded-md hover:text-teal ${focus}`} href="#professionnels">Pour les pros</a>
          </nav>
          <div className="flex items-center gap-4 text-sm font-semibold sm:gap-5">
            <Link className={`rounded-md py-2 hover:text-teal ${focus}`} href="/auth/login">Se connecter</Link>
            <Link className={`rounded-md py-2 hover:text-teal ${focus}`} href="/auth/register">Créer mon compte</Link>
          </div>
        </div>
      </header>

      <main id="contenu" className="mx-auto max-w-[1390px] px-5 md:px-10 lg:px-14">
        <section aria-labelledby="titre-hero" className="grid gap-3 pb-4 pt-3 md:pt-12 lg:grid-cols-[.94fr_1.06fr] lg:items-center lg:gap-12">
          <div className="py-1">
            <p className="hidden items-center gap-2 text-[11px] sm:flex font-extrabold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Construire et rénover en Tunisie</p>
            <h1 id="titre-hero" className="mt-4 text-[2.15rem] font-bold leading-[1.04] tracking-[-.03em] sm:text-6xl lg:text-[4.4rem]">Votre chantier.<br />Vos décisions.<br /><span className="text-teal">Où que vous soyez.</span></h1>
            <p className="mt-3 text-base leading-6 text-ink/70 sm:hidden">Préparez, comparez, suivez vos travaux.</p>
            <p className="mt-5 hidden max-w-[480px] text-lg leading-7 text-ink/70 sm:block">Préparez vos travaux, comparez les offres et suivez votre chantier à distance. Un seul espace pour vous et vos professionnels.</p>
            <div className="mt-5 flex flex-col gap-3 sm:mt-7 sm:flex-row sm:items-center">
              <Link href="/simulateur" className={`inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-xl bg-teal px-6 py-3 text-sm font-semibold text-white hover:bg-tealdark ${focus}`}>Simuler mon projet <span aria-hidden="true" className="ml-1.5 sm:ml-3">→</span></Link>
              <Link href="/auth/register" className={`inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-center text-sm font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink sm:min-h-12 sm:border sm:border-ink/25 sm:px-6 sm:py-3 sm:no-underline sm:hover:border-ink ${focus}`}>Je suis professionnel</Link>
            </div>
            <Link href="/demo" className={`mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold text-teal underline underline-offset-4 hover:text-tealdark ${focus}`}>Découvrir la démo <span aria-hidden="true">→</span></Link>
            <p className="mt-2 hidden items-center gap-2 text-xs text-ink/60 sm:mt-4 sm:flex"><span aria-hidden="true" className="font-bold text-teal">✓</span>Simulation sans compte · Sans engagement</p>
          </div>
          <div className="order-first lg:order-last"><HeroStages /></div>
        </section>

        <section id="comment-ca-marche" aria-labelledby="titre-parcours" className="scroll-mt-24 py-10 md:py-20">
          <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Le parcours D.A.O.</p>
              <h2 id="titre-parcours" className="mt-3 text-4xl font-bold leading-tight tracking-tight md:text-5xl">De l’idée aux clés.</h2>
            </div>
            <p className="hidden max-w-sm text-[15px] leading-7 text-ink/65 md:block">Un projet peut commencer par une petite rénovation ou une maison entière. D.A.O. s’adapte à son périmètre.</p>
          </div>
          <ol className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0">
            {steps.map(step => (
              <li key={step.n} className="w-[78%] shrink-0 snap-start overflow-hidden md:w-auto rounded-xl border border-line bg-[#fffdf9]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={step.image} alt={step.alt} loading="lazy" className="h-40 w-full object-cover md:h-48" />
                <div className="p-5">
                  <p className="text-[11px] font-bold uppercase tracking-[.14em] text-teal">{step.n} — {step.label}</p>
                  <h3 className="mt-3 text-[1.4rem] font-semibold leading-snug">{step.title}</h3>
                  <p className="mt-2.5 hidden text-sm leading-6 text-ink/65 sm:block">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="distance" aria-labelledby="titre-distance" className="grid scroll-mt-24 items-center gap-6 rounded-tile bg-ink p-5 text-[#fffdf9] sm:p-8 md:grid-cols-2 md:gap-12 md:p-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/simulateur/terrasse.webp" alt="Villa avec terrasse et piscine, illustration" loading="lazy" className="h-56 w-full rounded-xl object-cover md:order-2 md:h-[365px]" />
          <div>
            <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em] text-[#ffb27b]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Près de votre chantier, même de loin</p>
            <h2 id="titre-distance" className="mt-3 text-3xl font-bold leading-tight tracking-tight md:text-5xl">La distance ne doit pas vous faire perdre le fil.</h2>
            <p className="mt-4 hidden leading-7 text-[#d0d9ce] sm:block">Depuis la Tunisie ou l’étranger, retrouvez les informations utiles dans le dossier du chantier.</p>
            <ul className="my-6 space-y-3 text-sm">{distancePoints.map(point => <li key={point} className="flex items-center gap-2.5"><span aria-hidden="true" className="font-bold text-[#ffb27b]">✓</span>{point}</li>)}</ul>
            <Link href="/auth/login" className={`inline-flex min-h-12 items-center justify-center rounded-xl bg-[#fffdf9] px-6 py-3 text-sm font-semibold text-ink hover:bg-sand ${focusDark}`}>Accéder à mon espace <span aria-hidden="true" className="ml-3">→</span></Link>
          </div>
        </section>

        <section id="simulation" aria-labelledby="titre-simulation" className="scroll-mt-24 py-14 md:py-20">
          <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Essayez avant de vous inscrire</p>
              <h2 id="titre-simulation" className="mt-3 text-4xl font-bold leading-tight tracking-tight md:text-5xl">Quel est votre projet ?</h2>
            </div>
            <p className="hidden max-w-sm text-[15px] leading-7 text-ink/65 md:block">Un premier aperçu de votre périmètre, avant de préciser les ouvrages et quantités.</p>
          </div>
          <SimTeaser />
        </section>

        <section id="professionnels" aria-labelledby="titre-roles" className="scroll-mt-24 pb-14 md:pb-16">
          <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.18em]"><span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-vif" />Un même espace, plusieurs métiers</p>
          <h2 id="titre-roles" className="mb-7 mt-3 text-4xl font-bold leading-tight tracking-tight md:text-5xl">Construire ensemble.</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { id: 'maitres-ouvrage', title: 'Vous avez un projet', text: 'Propriétaire ou maître d’ouvrage, préparez vos travaux, comparez les offres lot par lot et gardez la main sur les choix.', image: '/simulateur/etage.webp', href: '/simulateur', cta: 'Préparer mon chantier' },
              { id: 'artisans', title: 'Vous êtes professionnel', text: 'Artisan, entreprise ou intervenant technique : présentez votre activité et soumettez une offre sur un ou plusieurs lots, dans votre périmètre.', image: '/simulateur/chantier.webp', href: '/auth/register', cta: 'Créer mon espace professionnel' },
            ].map(role => (
              <article key={role.id} id={role.id} className="relative flex min-h-[270px] items-end overflow-hidden rounded-xl bg-ink text-white md:min-h-[300px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={role.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#101b1a10] via-[#101b1a99] via-50% to-[#101b1af0]" />
                <div className="relative p-6 md:p-7">
                  <h3 className="text-2xl font-semibold">{role.title}</h3>
                  <p className="mt-3 hidden max-w-md text-sm leading-6 text-white/85 sm:block">{role.text}</p>
                  <Link href={role.href} className={`mt-4 inline-block border-b border-[#ffb27b]/40 pb-0.5 text-sm font-bold text-[#ffb27b] hover:text-white ${focusDark}`}>{role.cta} →</Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="titre-final" className="flex flex-col items-start justify-between gap-6 border-t border-line py-12 md:flex-row md:items-center">
          <h2 id="titre-final" className="max-w-xl text-3xl font-bold leading-tight tracking-tight md:text-5xl">Construisez avec plus de clarté.</h2>
          <Link href="/auth/register" className={`inline-flex min-h-12 items-center justify-center rounded-xl bg-teal px-6 py-3 text-sm font-semibold text-white hover:bg-tealdark ${focus}`}>Commencer mon projet <span aria-hidden="true" className="ml-3">→</span></Link>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1390px] flex-col gap-4 px-5 py-6 text-xs text-ink/60 md:flex-row md:items-center md:justify-between md:px-10 lg:px-14">
          <p className="text-xl font-extrabold text-ink">D.A.O<span className="text-vif" aria-hidden="true">.</span></p>
          <p>Construction et rénovation · Tunisie</p>
          <nav aria-label="Informations utiles" className="flex flex-wrap gap-x-5 gap-y-2 font-medium">
            <a className={`rounded-md hover:text-ink ${focus}`} href="#comment-ca-marche">Comment ça marche</a>
            <Link className={`rounded-md hover:text-ink ${focus}`} href="/auth/login">Se connecter</Link>
            <Link className={`rounded-md hover:text-ink ${focus}`} href="/auth/forgot-password">Mot de passe oublié</Link>
            <Link className={`rounded-md hover:text-ink ${focus}`} href="/mentions-legales">Mentions légales</Link>
            <Link className={`rounded-md hover:text-ink ${focus}`} href="/conditions">Conditions</Link>
            <Link className={`rounded-md hover:text-ink ${focus}`} href="/confidentialite">Confidentialité</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
