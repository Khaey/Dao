// #900 — PDF du contrat Client–Artisan facultatif, produit depuis le contenu figé en base (jamais depuis le navigateur).
// D.A.O. fournit une mise en page : elle n'est pas partie au contrat, ne le garantit pas et ne donne pas de conseil juridique.
import { PdfLayout, pdfDate, pdfPrintable } from './QuotePdfService.js';

export type WorkContractContent = {
  projectTitle: string | null; clientName: string | null; contractorName: string | null; currency: 'TND';
  lots: Array<{ title: string; scope: string | null; inclusions: string | null; exclusions: string | null; durationDays: number | null; amountMillimes: string }>;
  agreedMillimes: string; changesMillimes: string; totalMillimes: string;
  terms: null | { planned_start_date?: string | null; duration_days?: number | null; execution_terms?: string | null;
    installments?: Array<{ label?: string | null; due_date?: string | null; amount_millimes?: number | null }> };
  termsVersion: number | null; clauses?: string | null;
};
export type WorkContractDocument = { reference: string; content: WorkContractContent; contentHash: string; preparedAt: string };

const BLANK = '______________________________';
/** Un texte que la police ne sait pas écrire (arabe) devient une ligne à remplir à la main, jamais des « ? ». */
const text = (value: string | null | undefined, blank = BLANK) => value?.trim() ? pdfPrintable(value) ? value.trim() : blank : '';
/** « 43 500 TND », avec les millimes seulement s'il y en a. */
const amount = (value: string | number) => {
  const total = BigInt(value); const abs = total < BigInt(0) ? -total : total; const rest = String(abs % BigInt(1000)).padStart(3, '0');
  return `${total < BigInt(0) ? '-' : ''}${String(abs / BigInt(1000)).replace(/\B(?=(\d{3})+$)/g, ' ')}${rest === '000' ? '' : `,${rest}`} TND`;
};

export function workContractPdf(input: WorkContractDocument): { bytes: Uint8Array; filename: string } {
  const c = input.content; const terms = c.terms;
  const pdf = new PdfLayout(input.reference, { kind: 'Contrat de travaux', banner: 'CLIENT – ARTISAN',
    notice: `Contrat entre le Client et l’Artisan. D.A.O. n’y est pas partie. Empreinte ${input.contentHash.slice(0, 16)}` });
  pdf.spacer(14);
  pdf.heading('CONTRAT DE TRAVAUX', `Réf. ${input.reference} — préparé le ${pdfDate(input.preparedAt)}`);
  pdf.section('1. Les parties');
  pdf.metadata([['Client', text(c.clientName) || BLANK], ['CIN / matricule', BLANK], ['Adresse', BLANK]]);
  pdf.metadata([['Artisan', text(c.contractorName) || BLANK], ['CIN / matricule', BLANK], ['Adresse', BLANK]]);
  pdf.section('2. Le chantier');
  pdf.metadata([['Chantier', text(c.projectTitle) || BLANK], ['Adresse', BLANK]]);
  pdf.section('3. Les travaux');
  c.lots.forEach((lot, index) => {
    pdf.paragraph(`LOT ${index + 1}`, text(lot.title) || BLANK);
    pdf.paragraph('PÉRIMÈTRE', text(lot.scope));
    pdf.paragraph('COMPRIS', text(lot.inclusions));
    pdf.paragraph('NON COMPRIS', text(lot.exclusions));
    if (lot.durationDays) pdf.keyValue('Durée annoncée au devis', `${lot.durationDays} jour${lot.durationDays > 1 ? 's' : ''}`);
    pdf.keyValue('Montant du lot', amount(lot.amountMillimes));
  });
  pdf.spacer(8);
  pdf.section('4. Le prix');
  if (c.changesMillimes !== '0') {
    pdf.keyValue('Devis attribué', amount(c.agreedMillimes));
    pdf.keyValue('Modifications acceptées', `${c.changesMillimes.startsWith('-') ? '' : '+'}${amount(c.changesMillimes)}`);
  }
  pdf.keyValue('Montant total', amount(c.totalMillimes), true);
  pdf.section('5. Dates et paiement');
  if (terms?.planned_start_date) pdf.keyValue('Début prévu', pdfDate(terms.planned_start_date));
  if (terms?.duration_days) pdf.keyValue('Durée convenue', `${terms.duration_days} jour${terms.duration_days > 1 ? 's' : ''}`);
  const installments = terms?.installments ?? [];
  installments.forEach((row, index) => pdf.keyValue(`${index + 1}. ${text(row.label) || 'Échéance'}${row.due_date ? ` — ${pdfDate(row.due_date)}` : ''}`,
    row.amount_millimes ? amount(row.amount_millimes) : 'Montant non précisé'));
  pdf.spacer(8);
  pdf.paragraph('MODALITÉS CONVENUES', text(terms?.execution_terms));
  if (!terms) pdf.paragraph('À COMPLÉTER', `Début des travaux : ${BLANK}\nDurée : ${BLANK}\nPaiement : ${BLANK}`);
  else if (!installments.length) pdf.paragraph('PAIEMENT', BLANK);
  pdf.section('6. Conditions particulières');
  pdf.paragraph('CONVENU ENTRE LES PARTIES', text(c.clauses) || 'Aucune condition particulière.');
  pdf.paragraph('À SAVOIR', 'Ce document est une aide à la rédaction préparée avec D.A.O. à partir du devis attribué. Relisez-le, complétez-le et faites-le vérifier si besoin avant de signer. D.A.O. n’est pas partie au contrat et n’en garantit pas l’exécution.');
  pdf.section('7. Signatures');
  pdf.signatures(['Le Client', 'L’Artisan'], 'Écrire « lu et approuvé » avant de signer');
  return { bytes: pdf.finish(), filename: `contrat-${input.reference.toLowerCase()}.pdf` };
}
