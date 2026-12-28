// Contrat de travaux à trois parties (décision d'Ahmed, 28/12/2026) : le Client et l'Artisan signent, puis D.A.O. vérifie et signe.
// Texte du modèle remis à l'architecte et au juriste (28/12/2026). Les valeurs entre crochets sont des propositions, jamais des règles
// légales : leur avis se reporte ici. Une valeur connue de D.A.O. vient du contenu figé ; le reste se remplit à la main.
import { PdfLayout, pdfDate } from './QuotePdfService.js';
import { PDF_BLANK, pdfAmount, pdfWritable, type WorkContractDocument } from './WorkContractPdf.js';

const LINE = '____________________';

export function threePartyContractPdf(input: WorkContractDocument): { bytes: Uint8Array; filename: string } {
  const c = input.content; const dao = c.dao!; const terms = c.terms; const blank = (value: string | null | undefined) => pdfWritable(value) || PDF_BLANK;
  const pdf = new PdfLayout(input.reference, { kind: 'Contrat de travaux', banner: 'CLIENT – ARTISAN – D.A.O.',
    notice: `Contrat entre le Client, l’Artisan et D.A.O. Modèle à faire relire par un juriste. Empreinte ${input.contentHash.slice(0, 16)}` });
  const days = (n: number) => `${n} jour${n > 1 ? 's' : ''}`;
  pdf.spacer(14);
  pdf.heading('CONTRAT À TROIS PARTIES', `Réf. ${input.reference} — préparé le ${pdfDate(input.preparedAt)}`);
  pdf.paragraph('AVANT DE SIGNER', 'Ce modèle est à faire relire par un juriste. Les valeurs entre crochets sont des propositions, pas des règles légales : confirmez-les ou corrigez-les à la main, puis paraphez. Remplissez chaque ligne vide ou barrez-la.');

  pdf.section('Article 1. Les trois parties');
  for (const [who, name] of [['Le Client', c.clientName], ['L’Artisan', c.contractorName]] as const)
    pdf.metadata([[who, blank(name)], ['CIN / matricule fiscal', PDF_BLANK], ['Représenté par', PDF_BLANK], ['Adresse', PDF_BLANK], ['Téléphone et e-mail', PDF_BLANK]]);
  pdf.metadata([['D.A.O.', blank(dao.company)], ['Matricule fiscal', blank(dao.taxId)], ['Représentée par', `${blank(dao.name)}, ${pdfWritable(dao.quality) || LINE}`]]);
  pdf.paragraph('ADRESSE DE D.A.O.', blank(dao.address));
  pdf.clauses(['Le Client est le maître de l’ouvrage. L’Artisan est l’entreprise ou le professionnel qui réalise les travaux. D.A.O. est la société qui exploite la plateforme dao.tn. Elle suit les étapes du chantier.']);

  pdf.section('Article 2. Le rôle de chacun');
  pdf.clauses([
    '2.1. Le Client donne accès au chantier et les autorisations nécessaires. Il consulte les avis, y répond, paie les étapes vérifiées et reçoit les travaux.',
    '2.2. L’Artisan réalise les travaux et en répond. Il déclare chaque étape terminée avec des photos, confirme chaque somme reçue et corrige les réserves.',
    '2.3. D.A.O. donne un avis sur chaque étape : vérifiée ou à corriger. Elle conserve le procès-verbal et aide à trouver un accord en cas de désaccord, sans juger.',
    '2.4. D.A.O. ne réalise pas et ne dirige pas les travaux. Elle ne reçoit et ne garde jamais l’argent des travaux.',
    '2.5. D.A.O. ne remplace ni l’architecte, ni l’ingénieur, ni le bureau de contrôle. Elle ne garantit ni le paiement par le Client, ni l’exécution par l’Artisan.']);

  pdf.section('Article 3. Le chantier et les travaux');
  pdf.metadata([['Chantier', blank(c.projectTitle)], ['Adresse', PDF_BLANK]]);
  c.lots.forEach((lot, index) => {
    pdf.paragraph(`LOT ${index + 1}`, blank(lot.title));
    pdf.paragraph('TRAVAUX À RÉALISER', pdfWritable(lot.scope));
    pdf.paragraph('COMPRIS', pdfWritable(lot.inclusions));
    pdf.paragraph('NON COMPRIS', pdfWritable(lot.exclusions));
    if (lot.durationDays) pdf.keyValue('Durée annoncée au devis', days(lot.durationDays));
    pdf.keyValue('Prix du lot', pdfAmount(lot.amountMillimes));
  });
  pdf.spacer(8);
  pdf.clauses([
    '3.1. Les travaux sont décrits dans le devis accepté et les plans joints. En cas de contradiction, l’ordre suivant s’applique : ce contrat, les modifications signées, le devis accepté, puis les plans.',
    '3.2. Le Client obtient le permis de bâtir et les autres autorisations avant le début des travaux, sauf accord écrit différent.',
    '3.3. L’Artisan signale par écrit, avant de commencer, toute erreur ou tout manque qu’il constate dans les plans ou le devis.']);

  pdf.section('Article 4. Le prix');
  if (c.changesMillimes !== '0') {
    pdf.keyValue('Devis attribué', pdfAmount(c.agreedMillimes));
    pdf.keyValue('Modifications acceptées', `${c.changesMillimes.startsWith('-') ? '' : '+'}${pdfAmount(c.changesMillimes)}`);
  }
  pdf.keyValue('Montant total', pdfAmount(c.totalMillimes), true);
  pdf.clauses([
    `Dont TVA : ${LINE}`,
    '4.1. Le prix est ferme pour les travaux décrits à l’article 3.',
    '4.2. Tout travail en plus ou en moins fait l’objet d’un accord écrit du Client et de l’Artisan avant d’être réalisé. L’accord indique le nouveau prix et l’effet sur les délais. Sans cet accord, le travail en plus n’est pas dû.',
    // Le montant reste hors du contrat : l'Artisan ne voit jamais la commission du Client.
    '4.3. Si D.A.O. est rémunérée pour ce chantier, le Client la paie directement, par un virement séparé. Le montant est fixé dans un accord écrit entre le Client et D.A.O. Il n’est pas retiré du prix de l’Artisan, qui ne doit rien à D.A.O. au titre de ce contrat.']);

  pdf.section('Article 5. Les délais');
  pdf.keyValue('Début des travaux', terms?.planned_start_date ? pdfDate(terms.planned_start_date) : '____ / ____ / ________');
  pdf.keyValue('Durée', terms?.duration_days ? days(terms.duration_days) : '________ jours');
  pdf.spacer(6);
  pdf.clauses([
    '5.1. Le délai est prolongé en cas d’intempéries empêchant le travail, de travaux ajoutés, de retard de paiement ou d’accès, ou de force majeure. L’Artisan prévient par écrit dans les [5] jours et indique le nombre de jours demandés.',
    '5.2. Si l’Artisan est en retard sans raison valable, le Client lui envoie un rappel écrit. Après [8] jours sans reprise du planning, une pénalité de [0,1 %] du prix du lot est due par jour de retard. Elle ne dépasse pas [10 %] du prix du lot.',
    '5.3. Si le Client paie en retard une étape vérifiée, l’Artisan lui envoie un rappel écrit. Après [8] jours sans paiement, l’Artisan peut suspendre les travaux et le délai est prolongé d’autant.']);

  pdf.section('Article 6. Le paiement par étapes');
  const installments = terms?.installments ?? [];
  if (installments.length) installments.forEach((row, index) => pdf.keyValue(`${index + 1}. ${pdfWritable(row.label) || 'Étape'}${row.due_date ? ` — ${pdfDate(row.due_date)}` : ''}`,
    row.amount_millimes ? pdfAmount(row.amount_millimes) : 'Montant à écrire'));
  else for (const step of ['Avance, [30 %] au maximum', 'Étape 1', 'Étape 2', 'Étape 3', 'Solde, procès-verbal de réception signé']) pdf.keyValue(step, `${LINE} TND`);
  pdf.spacer(6);
  pdf.paragraph('MODALITÉS CONVENUES', pdfWritable(terms?.execution_terms));
  pdf.clauses([
    '6.1. L’Artisan déclare l’étape terminée sur D.A.O. et joint des photos claires et datées.',
    `6.2. D.A.O. donne son avis dans les [5] jours ouvrables : « vérifiée » ou « à corriger », avec les raisons. D.A.O. s’appuie sur les photos et les documents reçus. Une visite n’a lieu que si elle est prévue ici : ${LINE}.`,
    '6.3. L’avis porte sur l’avancement visible. Il ne porte pas sur la solidité, les parties cachées ou le respect des normes. Il ne vaut pas réception des travaux.',
    '6.4. Le Client et l’Artisan peuvent contester l’avis par écrit dans les [5] jours. Si D.A.O. ne répond pas dans le délai, ils décident ensemble si l’étape est terminée.']);
  pdf.paragraph('CIRCUIT DE L’ARGENT', 'Les parties cochent une seule option.');
  pdf.choice('Option A. Paiement direct. Le Client paie l’Artisan par virement dans les [5] jours qui suivent la vérification de l’étape. L’argent ne passe pas par D.A.O.', terms?.settlement_mode === 'checked');
  pdf.choice('Option B. Argent gardé par un intermédiaire agréé. Le Client dépose le montant de l’étape avant son début. L’intermédiaire paie l’Artisan lorsque l’étape est vérifiée et n’est plus contestée.', terms?.settlement_mode === 'held');
  pdf.clauses([
    `Pour l’option B, intermédiaire : ${LINE} Numéro et date de son agrément : ${LINE} Compte de dépôt : ${LINE} Frais et personne qui les paie : ${LINE}`,
    '6.5. L’option B ne s’applique que si l’intermédiaire a signé une convention de dépôt, jointe à ce contrat. Sans cette convention, l’option A s’applique.',
    '6.6. Avec l’option B, l’Artisan n’est pas tenu de commencer une étape dont le montant n’est pas déposé. Une somme contestée reste chez l’intermédiaire. Elle revient au Client avec l’accord écrit de l’Artisan ou sur décision de justice.',
    '6.7. L’Artisan confirme sur D.A.O. chaque somme reçue. Cette confirmation ne vaut pas réception des travaux.',
    '6.8. Retenue de garantie, versée à l’Artisan lorsque toutes les réserves sont levées :']);
  pdf.choice('aucune'); pdf.choice('[5 %] du prix');

  pdf.section('Article 7. Qualité, sécurité et assurances');
  pdf.clauses([
    '7.1. L’Artisan travaille selon les règles de l’art, avec les matériaux convenus. Il remplace un matériau seulement avec l’accord écrit du Client.',
    '7.2. L’Artisan est responsable de la sécurité de son équipe et déclare ses salariés. Il protège les travaux et laisse le chantier propre.',
    '7.3. L’Artisan peut confier une partie des travaux à un sous-traitant avec l’accord écrit du Client. Il reste responsable de ces travaux.',
    `7.4. L’Artisan remet avant le début des travaux son attestation d’assurance de responsabilité civile. Assureur et numéro : ${LINE}.`,
    '7.5. Assurance décennale du chantier. Les parties cochent la situation qui correspond :']);
  pdf.choice(`L’assurance est obligatoire. Le Client la souscrit avant l’ouverture du chantier. Assureur et numéro : ${LINE}.`);
  pdf.choice('Le Client est un particulier qui construit un logement pour lui-même ou sa famille proche (article 99 du Code des assurances) et choisit de la souscrire.');
  pdf.choice('Le Client est ce même particulier et choisit de ne pas la souscrire.');
  pdf.choice(`Les travaux n’entrent pas dans le champ de cette assurance. Raison : ${LINE}.`);

  pdf.section('Article 8. La réception et les garanties');
  pdf.clauses([
    '8.1. À la fin des travaux, l’Artisan demande la réception. Le Client et l’Artisan visitent le chantier ensemble dans les [15] jours.',
    '8.2. Ils signent un procès-verbal avec la date, les réserves et le délai pour les corriger. Le Client peut refuser la réception si un défaut grave empêche d’utiliser l’ouvrage. Il en donne la raison par écrit.',
    '8.3. La réception est décidée par le Client et l’Artisan. D.A.O. conserve le procès-verbal et ne prononce pas la réception.',
    '8.4. Les garanties commencent à la date de réception. Réserves : [30] jours, sauf autre délai au procès-verbal. Bon fonctionnement : [12] mois, pour les défauts signalés par écrit, hors usure et mauvais usage. Responsabilité décennale : 10 ans, pour les dommages graves à la solidité prévus par la loi n° 94-9 du 31 janvier 1994.',
    '8.5. Aucune clause de ce contrat ne réduit la responsabilité décennale prévue par la loi.',
    '8.6. Si l’Artisan ne corrige pas un défaut garanti dans les [15] jours qui suivent un rappel écrit, le Client peut le faire corriger par un autre professionnel. L’Artisan rembourse le coût justifié.']);

  pdf.section('Article 9. L’arrêt du chantier');
  pdf.clauses([
    '9.1. Le Client ou l’Artisan peut mettre fin au contrat si l’autre manque gravement à ses obligations. Il envoie d’abord un rappel écrit et laisse [15] jours pour corriger.',
    '9.2. Exemples de manquement grave : chantier abandonné, étape vérifiée non payée, danger non corrigé, travaux confiés à un tiers sans accord.',
    '9.3. En cas d’arrêt, le Client et l’Artisan constatent ensemble les travaux réalisés, avec photos. Si l’un d’eux est absent, un expert ou un huissier-notaire fait le constat.',
    '9.4. Le Client paie les travaux bien réalisés et les matériaux laissés sur le chantier avec son accord. Les sommes déjà payées sont déduites.',
    '9.5. Avec l’option B, l’argent restant est partagé selon l’accord écrit du Client et de l’Artisan, ou selon une décision de justice.',
    '9.6. D.A.O. peut arrêter son rôle avec un préavis écrit de [30] jours. Le Client et l’Artisan peuvent aussi y mettre fin ensemble, avec le même préavis. Le contrat de travaux continue alors entre eux, et ils vérifient eux-mêmes les étapes.']);

  pdf.section('Article 10. Les protections de chaque partie');
  pdf.subheading('Protection de D.A.O.');
  pdf.clauses([
    '10.1. Missions limitées. D.A.O. répond seulement de ses propres missions : donner son avis dans le délai, l’expliquer, conserver l’historique et protéger les documents reçus.',
    '10.2. Travaux et paiements. D.A.O. ne répond pas des défauts des travaux, des parties cachées, d’un retard de l’Artisan ou d’un non-paiement du Client.',
    '10.3. Informations reçues. Le Client et l’Artisan répondent de l’exactitude de leurs photos, documents et déclarations. D.A.O. ne répond pas d’un avis faussé par une information fausse ou cachée.',
    '10.4. Usage de l’avis. L’avis de D.A.O. n’est ni un certificat de conformité, ni une garantie. Personne ne peut le présenter ainsi à un acheteur, une banque ou un assureur.',
    '10.5. Plafond. Si D.A.O. commet une faute dans ses missions, l’indemnité ne dépasse pas [____________ TND]. Ce plafond ne s’applique pas en cas de fraude, de faute lourde, de dommage corporel ou lorsque la loi l’interdit.',
    '10.6. Réclamation d’un tiers. Si une faute du Client ou de l’Artisan entraîne une réclamation contre D.A.O., la partie fautive rembourse les frais justifiés de D.A.O. Cette règle ne couvre pas la part due à une faute de D.A.O.',
    '10.7. Suspension. D.A.O. peut suspendre ses avis en cas de faux document, de fraude, de menace ou de danger sur le chantier. Elle l’écrit aussitôt aux deux autres parties, avec la raison.',
    '10.8. Panne. Si la plateforme ne fonctionne pas, les parties échangent par e-mail. Les délais qui dépendent de la plateforme sont prolongés de la durée de la panne.',
    `10.9. Neutralité et assurance. D.A.O. reste neutre et signale par écrit tout lien d’intérêt. Son assurance de responsabilité professionnelle : ${LINE}.`]);
  pdf.subheading('Protection du Client');
  pdf.clauses([
    '10.10. Paiement. Le Client ne paie aucune étape avant sa vérification, sauf l’avance prévue à l’article 6.',
    '10.11. Avance. L’Artisan justifie l’utilisation de l’avance si le Client le demande. S’il ne commence pas dans les [15] jours après la date prévue, sans raison valable, il rembourse la part non utilisée pour le chantier.',
    '10.12. Chantier abandonné. Une absence de [10] jours ouvrables sans raison écrite permet au Client de lancer la procédure de l’article 9.',
    '10.13. Dommages. L’Artisan répare les dommages que lui, son équipe ou ses sous-traitants causent au chantier ou aux voisins.',
    '10.14. Documents. À la réception, l’Artisan remet les factures des matériaux, les notices et les garanties des fabricants.']);
  pdf.subheading('Protection de l’Artisan');
  pdf.clauses([
    '10.15. Paiement assuré. Avant chaque étape, l’Artisan peut demander au Client de confirmer par écrit que le montant est disponible. Avec l’option B, le dépôt vaut confirmation.',
    '10.16. Retard de paiement. Après le rappel prévu à l’article 5.3, le Client doit une indemnité de [0,1 %] du montant en retard par jour. Elle ne dépasse pas [10 %] de ce montant.',
    '10.17. Matériaux. Les matériaux livrés, non posés et non payés restent la propriété de l’Artisan. Le Client ne les utilise pas et ne les déplace pas sans son accord.',
    '10.18. Travaux dangereux ou non prévus. L’Artisan peut refuser, par écrit et avec ses raisons, un travail dangereux, interdit ou ajouté sans accord.',
    '10.19. Réception bloquée. Si le Client ne répond pas à une demande de réception dans les [15] jours, l’Artisan peut faire constater l’état des travaux par un expert ou un huissier-notaire.']);
  pdf.subheading('Protections communes');
  pdf.clauses([
    '10.20. Identité et pouvoirs. Chaque partie déclare que ses informations sont exactes et que la personne qui signe en a le pouvoir.',
    '10.21. Confidentialité. Les prix, plans, coordonnées et documents du chantier ne sont pas transmis à d’autres personnes, sauf accord, besoin du chantier ou obligation légale.',
    '10.22. Force majeure. Aucune partie ne répond d’un retard causé par un événement imprévisible qu’elle ne pouvait pas éviter. Elle prévient les autres dans les [5] jours.',
    '10.23. Avantages interdits. Aucune partie n’offre d’argent ou d’avantage pour obtenir un avis favorable ou cacher un défaut.',
    '10.24. Droits prévus par la loi. Ce contrat ne retire aucun droit obligatoire, en particulier ceux d’un particulier. Si une clause est annulée, les autres restent valables.']);

  pdf.section('Article 11. Les désaccords');
  pdf.clauses([
    '11.1. La partie concernée écrit sa demande sur D.A.O., avec ses preuves. L’autre répond dans les [8] jours.',
    '11.2. D.A.O. propose un échange pour trouver un accord dans les [15] jours. D.A.O. ne prend pas de décision à la place des parties.',
    '11.3. Si le désaccord est technique, le Client et l’Artisan choisissent un expert indépendant. Ils partagent son coût à parts égales, sauf accord différent.',
    `11.4. Sans accord, le tribunal compétent est saisi : ${LINE}. Le droit tunisien s’applique.`,
    '11.5. Ces étapes n’empêchent aucune partie de demander une mesure urgente au juge.']);

  pdf.section('Article 12. Les échanges et les données');
  pdf.clauses([
    '12.1. Les messages, photos, avis et confirmations enregistrés sur D.A.O. peuvent servir de preuve entre les parties, dans les limites de la loi.',
    '12.2. Les rappels des articles 5, 8, 9 et 10 sont envoyés par un moyen qui prouve leur réception.',
    '12.3. D.A.O. utilise les données personnelles pour suivre ce contrat, selon sa politique de confidentialité et la loi n° 2004-63.']);

  pdf.section('Article 13. Documents joints et signatures');
  for (const file of ['Devis accepté', 'Plans', 'Attestations d’assurance', 'Convention de dépôt signée par l’intermédiaire (option B)', `Autre : ${LINE}`]) pdf.choice(file);
  pdf.paragraph('CONDITIONS PARTICULIÈRES', pdfWritable(c.clauses) || 'Aucune condition particulière.');
  pdf.keep(200);
  pdf.clauses(['Le contrat prend effet lorsque les trois parties ont signé. D.A.O. signe en dernier, après avoir vérifié le contrat. Il est établi en trois exemplaires, un pour chaque partie. Toute modification est signée par les parties qu’elle concerne.']);
  pdf.signatures(['Le Client', 'L’Artisan', 'D.A.O.'], '« lu et approuvé »', [null, null, pdfWritable(dao.name) || null]);
  return { bytes: pdf.finish(), filename: `contrat-${input.reference.toLowerCase()}.pdf` };
}
