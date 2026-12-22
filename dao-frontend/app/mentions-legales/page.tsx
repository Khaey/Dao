import LegalPage, { Fill, LegalSection } from '../../components/LegalPage';
import { legal } from '../../lib/legal';

export const metadata = { title: 'Mentions légales — D.A.O' };

export default function LegalNotice() {
  return <LegalPage path="/mentions-legales" title="Mentions légales" intro="Qui édite D.A.O., qui l’héberge et comment nous joindre.">
    <LegalSection title="Éditeur">
      <ul>
        <li>Nom ou raison sociale : <Fill value={legal.publisher} /></li>
        <li>Forme juridique : <Fill value={legal.legalForm} /></li>
        <li>Identifiant unique au registre national des entreprises : <Fill value={legal.registration} /></li>
        <li>Adresse : <Fill value={legal.address} /></li>
        <li>Téléphone : <Fill value={legal.phone} /></li>
        <li>E-mail : <Fill value={legal.email} /></li>
        <li>Responsable de la publication : <Fill value={legal.director} /></li>
      </ul>
    </LegalSection>
    <LegalSection title="Hébergement">
      <ul>
        <li>Application : OVH SAS, 2 rue Kellermann, 59100 Roubaix, France.</li>
        <li>Base de données, comptes et fichiers : Supabase, région <Fill value={legal.dataRegion} />.</li>
        <li>Envoi des e-mails : Resend, États-Unis.</li>
      </ul>
    </LegalSection>
    <LegalSection title="Contenus">
      <p>Le nom D.A.O., l’interface et les textes du site appartiennent à l’éditeur. Les plans, photos, devis et documents déposés sur un chantier restent la propriété des personnes qui les déposent.</p>
      <p>Les gouvernorats, délégations et localités proviennent de l’Institut National de la Statistique (Tunisie), publiés par OCHA sous licence CC BY-IGO.</p>
    </LegalSection>
    <LegalSection title="Signaler un contenu">
      <p>Pour signaler un contenu illicite ou une erreur, écrivez à <Fill value={legal.email} /> en indiquant l’adresse de la page et le motif.</p>
    </LegalSection>
  </LegalPage>;
}
