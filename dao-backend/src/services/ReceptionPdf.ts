// #911 — PDF du procès-verbal de réception d'un lot, produit depuis le contenu figé en base (jamais depuis le navigateur).
// D.A.O. fournit une mise en page : elle n'est pas partie au procès-verbal et ne donne pas de conseil juridique.
import { PdfLayout, pdfDate } from './QuotePdfService.js';
import { PDF_BLANK, pdfAmount, pdfWritable } from './WorkContractPdf.js';

export type ReceptionContent = {
  projectTitle: string | null; lotTitle: string | null; clientName: string | null; contractorName: string | null; receivedOn: string; outcome: 'with_reserves' | 'without_reserves';
  reserves: Array<{ id: string; title: string; severity: string; location: string | null; dueDate: string | null }>;
  warranties: Array<{ label: string; months: number; endsOn: string }>; notes: string | null;
  money: { revisedMillimes: string; confirmedMillimes: string; balanceMillimes: string | null };
};
export type ReceptionDocument = { reference: string; state: string; content: ReceptionContent; contentHash: string; preparedAt: string; confirmedAt: string | null };

export function receptionPdf(input: ReceptionDocument): { bytes: Uint8Array; filename: string } {
  const c = input.content;
  const pdf = new PdfLayout(input.reference, { kind: 'Réception des travaux', banner: 'CLIENT – ARTISAN',
    notice: `Procès-verbal entre le Client et l’Artisan. D.A.O. n’y est pas partie. Empreinte ${input.contentHash.slice(0, 16)}` });
  pdf.spacer(14);
  pdf.heading('PROCÈS-VERBAL DE RÉCEPTION', `Réf. ${input.reference} — préparé le ${pdfDate(input.preparedAt)}`);
  pdf.section('1. Le chantier et les parties');
  pdf.metadata([['Chantier', pdfWritable(c.projectTitle) || PDF_BLANK], ['Lot', pdfWritable(c.lotTitle) || PDF_BLANK],
    ['Client', pdfWritable(c.clientName) || PDF_BLANK], ['Artisan', pdfWritable(c.contractorName) || PDF_BLANK]]);
  pdf.section('2. La réception');
  pdf.keyValue('Date de réception', pdfDate(c.receivedOn), true);
  pdf.keyValue('Travaux reçus', c.outcome === 'with_reserves' ? `Avec ${c.reserves.length} réserve${c.reserves.length > 1 ? 's' : ''}` : 'Sans réserve');
  if (input.state === 'confirmed' && input.confirmedAt) pdf.keyValue('Accord des deux parties dans D.A.O.', pdfDate(input.confirmedAt));
  else pdf.keyValue('Accord dans D.A.O.', 'Pas encore donné');
  pdf.spacer(8);
  pdf.section('3. Les réserves à lever');
  if (!c.reserves.length) pdf.paragraph('RÉSERVES', 'Aucune.');
  c.reserves.forEach((r, index) => pdf.paragraph(`RÉSERVE ${index + 1}`, [pdfWritable(r.title) || PDF_BLANK, pdfWritable(r.location, ''), r.dueDate ? `à reprendre avant le ${pdfDate(r.dueDate)}` : ''].filter(Boolean).join(' — ')));
  pdf.section('4. Les garanties convenues');
  if (!c.warranties.length) pdf.paragraph('GARANTIES', 'Aucune durée n’est écrite dans ce document. Les garanties prévues par la loi restent applicables.');
  c.warranties.forEach(w => pdf.keyValue(`${pdfWritable(w.label) || PDF_BLANK} (${w.months} mois)`, `jusqu’au ${pdfDate(w.endsOn)}`));
  pdf.spacer(8);
  pdf.section('5. Le solde à cette date');
  pdf.keyValue('Montant du lot, modifications comprises', pdfAmount(c.money.revisedMillimes));
  pdf.keyValue('Versements confirmés dans D.A.O.', pdfAmount(c.money.confirmedMillimes));
  pdf.keyValue('Solde', c.money.balanceMillimes === null ? 'À préciser par les parties' : pdfAmount(c.money.balanceMillimes), true);
  pdf.section('6. Remarques');
  pdf.paragraph('REMARQUES DES PARTIES', pdfWritable(c.notes) || 'Aucune remarque.');
  pdf.paragraph('À SAVOIR', 'Ce document est une aide préparée avec D.A.O. Relisez-le et faites-le vérifier si besoin avant de signer. D.A.O. n’est pas partie à cette réception, ne la certifie pas et ne déclenche aucun paiement.');
  pdf.section('7. Signatures');
  pdf.signatures(['Le Client', 'L’Artisan'], 'Écrire « lu et approuvé » avant de signer');
  return { bytes: pdf.finish(), filename: `reception-${input.reference.toLowerCase()}.pdf` };
}
