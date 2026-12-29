// #900 — PDF du contrat Client–Artisan facultatif, produit depuis le contenu figé en base (jamais depuis le navigateur).
// À deux parties, D.A.O. fournit une mise en page : elle n'est pas partie au contrat et ne donne pas de conseil juridique. À trois, elle signe en dernier.
import { PdfLayout, pdfDate, pdfPrintable } from './QuotePdfService.js';
import { contractAmendmentPdf } from './ContractAmendmentPdf.js';
import { threePartyContractPdf } from './ThreePartyContractPdf.js';

export type WorkContractContent = {
  projectTitle: string | null; clientName: string | null; contractorName: string | null; currency: 'TND';
  lots: Array<{ title: string; scope: string | null; inclusions: string | null; exclusions: string | null; durationDays: number | null; amountMillimes: string }>;
  agreedMillimes: string; changesMillimes: string; totalMillimes: string;
  terms: null | { planned_start_date?: string | null; duration_days?: number | null; execution_terms?: string | null;
    settlement_mode?: string | null; installments?: Array<{ label?: string | null; due_date?: string | null; amount_millimes?: number | null }> };
  termsVersion: number | null; clauses?: string | null;
  /** Contrat à trois : société et représentant de D.A.O., figés à la préparation. */
  dao?: { name: string; quality: string; company: string; taxId: string; address: string } | null;
  /** Avenant : modifie un contrat signé, nommé ici par sa référence. */
  amendment?: { number: number; changes: string; extraDays: number | null; previousMillimes: string; contractReference: string; contractSignedAt: string } | null;
};
export type WorkContractDocument = { reference: string; content: WorkContractContent; contentHash: string; preparedAt: string };

export const PDF_BLANK = '______________________________';
/** Un texte que la police ne sait pas écrire (arabe) devient une ligne à remplir à la main, jamais des « ? ». */
export const pdfWritable = (value: string | null | undefined, blank = PDF_BLANK) => value?.trim() ? pdfPrintable(value) ? value.trim() : blank : '';
/** « 43 500 TND », avec les millimes seulement s'il y en a. */
export const pdfAmount = (value: string | number) => {
  const total = BigInt(value); const abs = total < BigInt(0) ? -total : total; const rest = String(abs % BigInt(1000)).padStart(3, '0');
  return `${total < BigInt(0) ? '-' : ''}${String(abs / BigInt(1000)).replace(/\B(?=(\d{3})+$)/g, ' ')}${rest === '000' ? '' : `,${rest}`} TND`;
};

export function workContractPdf(input: WorkContractDocument): { bytes: Uint8Array; filename: string } {
  if (input.content.amendment) return contractAmendmentPdf(input);
  if (input.content.dao) return threePartyContractPdf(input);
  const c = input.content; const terms = c.terms;
  const pdf = new PdfLayout(input.reference, { kind: 'Contrat de travaux', banner: 'CLIENT – ARTISAN',
    notice: `Contrat entre le Client et l’Artisan. D.A.O. n’y est pas partie. Empreinte ${input.contentHash.slice(0, 16)}` });
  pdf.spacer(14);
  pdf.heading('CONTRAT DE TRAVAUX', `Réf. ${input.reference} — préparé le ${pdfDate(input.preparedAt)}`);
  pdf.section('1. Les parties');
  pdf.metadata([['Client', pdfWritable(c.clientName) || PDF_BLANK], ['CIN / matricule', PDF_BLANK], ['Adresse', PDF_BLANK]]);
  pdf.metadata([['Artisan', pdfWritable(c.contractorName) || PDF_BLANK], ['CIN / matricule', PDF_BLANK], ['Adresse', PDF_BLANK]]);
  pdf.section('2. Le chantier');
  pdf.metadata([['Chantier', pdfWritable(c.projectTitle) || PDF_BLANK], ['Adresse', PDF_BLANK]]);
  pdf.section('3. Les travaux');
  c.lots.forEach((lot, index) => {
    pdf.paragraph(`LOT ${index + 1}`, pdfWritable(lot.title) || PDF_BLANK);
    pdf.paragraph('PÉRIMÈTRE', pdfWritable(lot.scope));
    pdf.paragraph('COMPRIS', pdfWritable(lot.inclusions));
    pdf.paragraph('NON COMPRIS', pdfWritable(lot.exclusions));
    if (lot.durationDays) pdf.keyValue('Durée annoncée au devis', `${lot.durationDays} jour${lot.durationDays > 1 ? 's' : ''}`);
    pdf.keyValue('Montant du lot', pdfAmount(lot.amountMillimes));
  });
  pdf.spacer(8);
  pdf.section('4. Le prix');
  if (c.changesMillimes !== '0') {
    pdf.keyValue('Devis attribué', pdfAmount(c.agreedMillimes));
    pdf.keyValue('Modifications acceptées', `${c.changesMillimes.startsWith('-') ? '' : '+'}${pdfAmount(c.changesMillimes)}`);
  }
  pdf.keyValue('Montant total', pdfAmount(c.totalMillimes), true);
  pdf.section('5. Dates et paiement');
  if (terms?.planned_start_date) pdf.keyValue('Début prévu', pdfDate(terms.planned_start_date));
  if (terms?.duration_days) pdf.keyValue('Durée convenue', `${terms.duration_days} jour${terms.duration_days > 1 ? 's' : ''}`);
  const installments = terms?.installments ?? [];
  installments.forEach((row, index) => pdf.keyValue(`${index + 1}. ${pdfWritable(row.label) || 'Échéance'}${row.due_date ? ` — ${pdfDate(row.due_date)}` : ''}`,
    row.amount_millimes ? pdfAmount(row.amount_millimes) : 'Montant non précisé'));
  if (terms?.settlement_mode === 'checked') pdf.keyValue('Moyen de paiement', 'Virement après vérification technique de l’étape');
  if (terms?.settlement_mode === 'held') pdf.keyValue('Moyen de paiement', 'Argent confié à un intermédiaire, puis versé à l’Artisan après vérification de l’étape');
  if (terms?.settlement_mode === 'card') pdf.keyValue('Moyen de paiement', 'Carte bancaire, par le lien de l’Artisan');
  pdf.spacer(8);
  pdf.paragraph('MODALITÉS CONVENUES', pdfWritable(terms?.execution_terms));
  if (!terms) pdf.paragraph('À COMPLÉTER', `Début des travaux : ${PDF_BLANK}\nDurée : ${PDF_BLANK}\nPaiement : ${PDF_BLANK}`);
  else if (!installments.length) pdf.paragraph('PAIEMENT', PDF_BLANK);
  pdf.section('6. Conditions particulières');
  pdf.paragraph('CONVENU ENTRE LES PARTIES', pdfWritable(c.clauses) || 'Aucune condition particulière.');
  pdf.paragraph('À SAVOIR', 'Ce document est une aide à la rédaction préparée avec D.A.O. à partir du devis attribué. Relisez-le, complétez-le et faites-le vérifier si besoin avant de signer. D.A.O. n’est pas partie au contrat et n’en garantit pas l’exécution.');
  pdf.section('7. Signatures');
  pdf.signatures(['Le Client', 'L’Artisan'], 'Écrire « lu et approuvé » avant de signer');
  return { bytes: pdf.finish(), filename: `contrat-${input.reference.toLowerCase()}.pdf` };
}
