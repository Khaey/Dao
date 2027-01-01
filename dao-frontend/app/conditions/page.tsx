import Link from 'next/link';
import LegalPage, { Fill, LegalSection } from '../../components/LegalPage';
import { legal } from '../../lib/legal';

export const metadata = { title: 'Conditions d’utilisation — D.A.O' };

export default function Terms() {
  return <LegalPage path="/conditions" title="Conditions d’utilisation" intro="Les règles entre D.A.O. et les personnes qui utilisent la plateforme, clients comme professionnels.">
    <LegalSection title="1. Ce que fait D.A.O.">
      <p>D.A.O. aide un client à décrire ses travaux par lots, à recevoir et comparer des offres, à choisir un professionnel par lot, puis à suivre le chantier avec ses documents et ses preuves.</p>
      <p>D.A.O. n’est ni entrepreneur, ni maître d’œuvre, ni bureau de contrôle, ni assureur. Le contrat de travaux se conclut directement entre le client et le professionnel : D.A.O. n’en est pas partie.</p>
    </LegalSection>
    <LegalSection title="2. Votre compte">
      <ul>
        <li>Vous devez être majeur et donner des informations exactes, tenues à jour.</li>
        <li>Votre compte est personnel. Gardez votre mot de passe secret et prévenez-nous si vous pensez qu’il est connu d’un tiers.</li>
        <li>Un professionnel déclare exercer légalement son activité et disposer des autorisations et assurances requises. Son profil peut être vérifié avant qu’il puisse répondre à une offre. Cette vérification ne garantit pas la qualité de ses travaux.</li>
      </ul>
    </LegalSection>
    <LegalSection title="3. Estimations du simulateur">
      <p>Les prix et durées affichés par le simulateur sont indicatifs et non contractuels. Ils donnent un ordre de grandeur à partir de vos réponses et de sources publiques ou, lorsque c’est signalé, de valeurs de démonstration. Ils peuvent aussi s’appuyer sur les devis reçus sur D.A.O., comme expliqué à l’article 5. Seul le devis d’un professionnel engage son auteur.</p>
    </LegalSection>
    <LegalSection title="4. Offres, choix et suivi">
      <ul>
        <li>Une offre envoyée doit être sincère. Un professionnel ne voit jamais les offres ni les prix de ses concurrents.</li>
        <li><p>Le Client peut mandater un architecte-conseil pour donner un avis sur les offres des lots concernés. L’architecte voit ces offres sans le nom de l’Artisan ; leurs prix ne lui sont visibles que si le Client l’autorise dans la mission. Les professionnels concurrents ne peuvent pas consulter les offres des autres.</p></li>
        <li><p lang="ar-TN" dir="rtl" className="text-right">ينجم الحريف يكلّف مهندس معماري مستشار باش يعطي رأيو في عروض اللّوطات المعنيّة. المهندس يشوف العروض من غير اسم الصانع؛ والأسعار ما تظهرلو كان بإذن من الحريف في المهمّة. المهنيّين المنافسين ما ينجمواش يشوفوا عروض بعضهم.</p></li>
        <li>Le client choisit librement, lot par lot. Il peut ne retenir aucune offre.</li>
        <li>Retenir une offre sur D.A.O. enregistre un choix. Cela ne remplace pas la signature du contrat ou du devis entre les parties.</li>
        <li>Le suivi, les réserves et les réceptions techniques consignés dans D.A.O. sont des informations déclarées par les participants. Ils ne valent pas réception juridique des travaux.</li>
      </ul>
    </LegalSection>
    <LegalSection title="5. Prix des devis et prix indicatifs">
      <p>À partir du 29 décembre 2026, D.A.O. peut utiliser les prix par ouvrage des devis envoyés sur la plateforme pour tenir à jour ses prix indicatifs. Les devis envoyés avant cette date ne sont pas utilisés.</p>
      <ul>
        <li>Un prix tiré des devis n’est proposé que s’il repose sur plusieurs professionnels et plusieurs chantiers. Un administrateur de D.A.O. le valide avant tout changement.</li>
        <li>D.A.O. ne montre ni le devis ni le nom d’un professionnel à ses concurrents. Les prix publiés restent indicatifs et n’obligent personne à les appliquer.</li>
        <li>Un professionnel peut refuser que ses devis servent à ce calcul, à tout moment, dans « Paramètres ». Ce refus ne change rien à ses offres.</li>
      </ul>
    </LegalSection>
    <LegalSection title="6. Paiements">
      <p>D.A.O. n’encaisse et ne reverse aucun montant lié aux travaux. Les paiements se font directement entre le client et le professionnel, sous leur responsabilité.</p>
    </LegalSection>
    <LegalSection title="7. Contenus et comportement">
      <p>Vous ne déposez que des contenus que vous avez le droit de partager. Sont interdits les contenus illicites, trompeurs ou injurieux, l’usurpation d’identité, et toute tentative d’accéder aux données d’un autre utilisateur.</p>
      <p>En cas de manquement, D.A.O. peut retirer un contenu ou suspendre un compte, en vous indiquant le motif, sauf si la loi ou la sécurité l’empêche.</p>
    </LegalSection>
    <LegalSection title="8. Disponibilité et responsabilité">
      <p>Nous faisons notre possible pour que le service soit disponible et vos données sauvegardées, sans pouvoir garantir une absence totale d’interruption. Conservez une copie de vos documents importants.</p>
      <p>D.A.O. répond de son propre service. Il ne répond pas de l’exécution, de la qualité, du prix ou du délai des travaux convenus entre les utilisateurs.</p>
    </LegalSection>
    <LegalSection title="9. Fin d’utilisation">
      <p>Vous pouvez demander la fermeture de votre compte à tout moment. Les éléments d’un chantier partagé qui servent de preuve aux autres participants peuvent être conservés, dans les limites décrites dans la page <Link className="font-semibold text-teal underline" href="/confidentialite">Confidentialité</Link>.</p>
    </LegalSection>
    <LegalSection title="10. Droit applicable">
      <p>Ces conditions sont soumises au droit tunisien. En cas de désaccord, nous cherchons d’abord une solution amiable. À défaut, le tribunal compétent est : <Fill value={legal.court} />.</p>
    </LegalSection>
  </LegalPage>;
}
