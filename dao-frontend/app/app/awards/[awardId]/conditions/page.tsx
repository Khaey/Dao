'use client';
import { useParams } from 'next/navigation';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import AgreementPanel from '../../../../../components/precontract/AgreementPanel';

export default function AwardConditionsPage() {
  const { awardId } = useParams<{ awardId: string }>();
  return <section className="mx-auto w-full max-w-4xl space-y-4">
    <ProjectHero slim back={{ href: '/app/projects', label: 'Mes chantiers' }} photo="/simulateur/analyse.webp" title="Conditions et calendrier" titleId="conditions-title" as="h1">Facultatif, avant le contrat : dates, paiement et échéances convenus à deux.</ProjectHero>
    {awardId && <AgreementPanel awardId={awardId} />}
  </section>;
}
