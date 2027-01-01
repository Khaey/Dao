import LegalPage, { Fill, LegalSection } from '../../components/LegalPage';
import { legal } from '../../lib/legal';

export const metadata = { title: 'Confidentialité — D.A.O' };

export default function Privacy() {
  return <LegalPage path="/confidentialite" title="Confidentialité" intro="Quelles données D.A.O. utilise, pourquoi, qui les voit et comment exercer vos droits.">
    <LegalSection title="Responsable du traitement">
      <p><Fill value={legal.publisher} />, <Fill value={legal.address} />. Contact pour vos données : <Fill value={legal.email} />.</p>
      <p>Le traitement relève de la loi organique n° 2004-63 du 27 juillet 2004. Déclaration à l’Instance nationale de protection des données à caractère personnel (INPDP) : <Fill value={legal.inpdpDeclaration} />.</p>
    </LegalSection>
    <LegalSection title="Données utilisées et raisons">
      <ul>
        <li><b>Compte</b> : nom, e-mail, mot de passe chiffré, type de compte et, si vous le donnez, téléphone. Obligatoires pour ouvrir votre espace, sauf le téléphone.</li>
        <li><b>Profil professionnel</b> : activité, métiers, zones d’intervention. Nécessaires pour répondre à des offres.</li>
        <li><b>Justificatifs du professionnel</b> : pièce d’identité du représentant, extrait RNE ou patente, attestation d’assurance, diplôme. Ils servent à accorder le statut « Vérifié par D.A.O. ». Seuls le professionnel et l’équipe D.A.O. (gestionnaires et administrateurs) peuvent les ouvrir ; ils ne sont jamais montrés aux clients ni aux autres professionnels.</li>
        <li><b>Chantier</b> : adresse, description, plans, photos, offres, messages, décisions, preuves de suivi. Nécessaires pour préparer et suivre les travaux.</li>
        <li><b>Prix des devis</b> : à partir du 29 décembre 2026, pour tenir à jour ses prix indicatifs, D.A.O. peut utiliser le prix par ouvrage, la quantité, la gamme, la date du devis et le gouvernorat du chantier. Il tient aussi compte du fait que le devis a été retenu, puis que les travaux ont été réceptionnés et un versement confirmé. Pour compter chaque professionnel une seule fois et écarter les comptes liés, D.A.O. compare les numéros de téléphone, les matricules fiscaux et les numéros de registre ; le téléphone du client sert aussi à cette vérification. Les devis envoyés avant cette date ne sont pas utilisés.</li>
        <li><b>Rapport du simulateur</b> : nom, e-mail, téléphone et réponses, seulement si vous demandez le rapport et cochez votre accord. Sans cette demande, votre simulation reste dans votre navigateur.</li>
        <li><b>Journaux techniques</b> : adresse IP, date et page demandée, pour la sécurité et le dépannage.</li>
        <li><b>Nombre de visites</b> : un total par jour et par page, pour savoir si le site est utilisé. Ce total ne contient ni nom, ni adresse IP, ni cookie et ne permet pas de vous reconnaître.</li>
        <li><b>Dernière visite d’un compte</b> : date d’inscription et date de dernière activité, visibles par l’administrateur de D.A.O. seulement.</li>
      </ul>
      <p>D.A.O. n’affiche pas de publicité, ne vend pas vos données et n’utilise aucun traceur publicitaire ni outil de mesure d’audience extérieur.</p>
    </LegalSection>
    <LegalSection title="Qui voit vos données">
      <ul>
        <li>Les participants d’un chantier, chacun selon son rôle. Un professionnel ne voit jamais les offres, les prix ou les documents d’un concurrent.</li>
        <li><p>Si le Client mandate un architecte-conseil pour examiner certaines offres, celui-ci reçoit les informations utiles sur les offres des lots concernés, sans le nom de l’Artisan. Les prix et totaux ne sont partagés avec lui que si le Client active cette autorisation dans la mission. Les autres professionnels ne reçoivent pas les offres concurrentes.</p></li>
        <li><p lang="ar-TN" dir="rtl" className="text-right">كان الحريف يكلّف مهندس معماري مستشار باش يراجع عروض معيّنة، يوصلو المعطيات اللازمة على عروض اللّوطات المعنيّة من غير اسم الصانع. الأسعار والمجاميع ما تتشاركش معاه كان إذا الحريف فعّل الإذن هذا في المهمّة. المهنيّين الآخرين ما يوصلهموش عروض المنافسين.</p></li>
        <li>Tout le monde, sans compte, pour la fiche d’un professionnel qui a donné son accord : nom commercial, métiers, ville et zones, réalisations et photos approuvées, note et avis. Ses coordonnées et ses justificatifs n’y figurent jamais, l’auteur d’un avis n’y est pas nommé, et le professionnel peut retirer sa fiche à tout moment.</li>
        <li>Les prix indicatifs calculés à partir des devis peuvent apparaître dans le simulateur et les estimations. Ils ne mentionnent ni le professionnel, ni le client, ni le chantier.</li>
        <li>L’équipe D.A.O. habilitée, pour vérifier les demandes et vous aider.</li>
        <li>Les personnes à qui vous envoyez vous-même un lien de partage, jusqu’à son expiration ou sa révocation.</li>
        <li>Nos prestataires techniques, uniquement pour faire fonctionner le service : OVH (France), Supabase (région <Fill value={legal.dataRegion} />) et Resend (États-Unis) pour les e-mails.</li>
      </ul>
    </LegalSection>
    <LegalSection title="Transfert hors de Tunisie">
      <p>Ces prestataires conservent ou traitent les données hors de Tunisie. Autorisation de transfert de l’INPDP : <Fill value={legal.inpdpTransfer} />.</p>
    </LegalSection>
    <LegalSection title="Durée de conservation">
      <ul>
        <li>Compte et chantiers : <Fill value={legal.accountRetention} />.</li>
        <li>Demandes de rapport du simulateur : <Fill value={legal.simulationRetention} />.</li>
        <li>Sauvegardes chiffrées : 14 jours, puis suppression automatique. Les trois plus récentes sont toujours gardées.</li>
      </ul>
    </LegalSection>
    <LegalSection title="Sécurité">
      <p>Les échanges sont chiffrés, les fichiers sont privés, les accès sont vérifiés pour chaque chantier et les sauvegardes sont chiffrées.</p>
    </LegalSection>
    <LegalSection title="Cookies">
      <p>D.A.O. utilise uniquement les cookies nécessaires à votre connexion et, pendant la phase d’essai, à votre invitation. Vos réponses au simulateur et quelques préférences d’affichage restent dans votre navigateur.</p>
    </LegalSection>
    <LegalSection title="Vos droits">
      <p>Vous pouvez consulter vos données, en obtenir une copie, les faire corriger ou effacer, vous opposer à leur traitement et revenir sur votre accord. Écrivez à <Fill value={legal.email} /> : nous répondons dans un délai d’un mois.</p>
      <p>Un professionnel peut refuser que les prix de ses devis servent aux prix indicatifs de D.A.O. : Paramètres, « Prix indicatifs de D.A.O. ».</p>
      <p>Si la réponse ne vous convient pas, vous pouvez saisir l’INPDP.</p>
    </LegalSection>
  </LegalPage>;
}
