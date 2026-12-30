// Avenant à un contrat de travaux signé (décision d'Ahmed, 29/12/2026) : ce qui change, le prix et le délai, puis les mêmes signatures.
// Produit depuis le contenu figé en base ; le contrat d'origine n'est jamais réécrit.
import { PdfLayout, pdfDate } from './QuotePdfService.js';
import { PDF_BLANK, pdfAmount, pdfWritable, type WorkContractDocument } from './WorkContractPdf.js';

export function contractAmendmentPdf(input: WorkContractDocument): { bytes: Uint8Array; filename: string } {
  const c = input.content; const a = c.amendment!; const dao = c.dao; const blank = (value: string | null | undefined) => pdfWritable(value) || PDF_BLANK;
  const gap = BigInt(c.totalMillimes) - BigInt(a.previousMillimes);
  const pdf = new PdfLayout(input.reference, { kind: 'Avenant au contrat de travaux', banner: dao ? 'CLIENT – ARTISAN – D.A.O.' : 'CLIENT – ARTISAN',
    notice: `Avenant n° ${a.number} au contrat ${a.contractReference}. ${dao ? '' : 'D.A.O. n’y est pas partie. '}Modèle à faire relire par un juriste. Empreinte ${input.contentHash.slice(0, 16)}` });
  pdf.spacer(14);
  pdf.heading(`AVENANT N° ${a.number}`, `Réf. ${input.reference} — préparé le ${pdfDate(input.preparedAt)}`);
  pdf.section('1. Le contrat modifié');
  pdf.metadata([['Contrat', a.contractReference], ['Signé le', pdfDate(a.contractSignedAt)], ['Chantier', blank(c.projectTitle)], [c.lots.length > 1 ? 'Lots' : 'Lot', blank(c.lots.map(lot => lot.title).join(', '))]]);
  pdf.section('2. Les parties');
  pdf.metadata([['Client', blank(c.clientName)], ['Artisan', blank(c.contractorName)]]);
  if (dao) pdf.metadata([['D.A.O.', blank(dao.company)], ['Matricule fiscal', blank(dao.taxId)], ['Représentée par', [blank(dao.name), pdfWritable(dao.quality)].filter(Boolean).join(', ')]]);
  pdf.section('3. Ce qui change');
  pdf.paragraph('CONVENU ENTRE LES PARTIES', blank(a.changes));
  pdf.section('4. Le prix');
  if (gap === BigInt(0)) pdf.keyValue('Montant total, inchangé', pdfAmount(c.totalMillimes), true);
  else {
    pdf.keyValue('Montant avant cet avenant', pdfAmount(a.previousMillimes));
    pdf.keyValue(gap > BigInt(0) ? 'En plus' : 'En moins', `${gap > BigInt(0) ? '+' : ''}${pdfAmount(gap.toString())}`);
    pdf.keyValue('Nouveau montant total', pdfAmount(c.totalMillimes), true);
  }
  pdf.section('5. Le délai');
  pdf.keyValue('Jours ajoutés à la durée du contrat', a.extraDays ? `${a.extraDays} jour${a.extraDays > 1 ? 's' : ''}` : 'Aucun');
  pdf.spacer(8);
  pdf.section('6. Le reste du contrat');
  pdf.clauses([
    '6.1. Tout ce que cet avenant ne change pas reste valable, comme dans le contrat signé.',
    `6.2. L’avenant prend effet lorsque ${dao ? 'les trois parties ont signé. D.A.O. signe en dernier, après l’avoir vérifié' : 'le Client et l’Artisan ont signé'}. Il est joint au contrat.`,
    ...(dao ? [] : ['6.3. D.A.O. fournit ce modèle. Elle n’est pas partie à l’avenant et n’en garantit pas l’exécution.'])]);
  pdf.keep(200);
  pdf.section('7. Signatures');
  pdf.signatures(dao ? ['Le Client', 'L’Artisan', 'D.A.O.'] : ['Le Client', 'L’Artisan'], dao ? '« lu et approuvé »' : 'Écrire « lu et approuvé » avant de signer', ...(dao ? [[null, null, pdfWritable(dao.name) || null]] : []));
  return { bytes: pdf.finish(), filename: `avenant-${input.reference.toLowerCase()}.pdf` };
}
