import type { Snapshot as Agreement } from './precontract';
import type { WorkContractSnapshot } from './work-contract';
import type { NativeExecutionLotDTO } from '../../dao-backend/src/native-tracking/contract';

type Role = 'client' | 'contractor';
export type AwardNextStep = { text: string; label: string; href: string; optional?: { label: string; href: string } };

/** Projection des permissions renvoyées par les écrans existants ; aucune étape obligatoire n’est créée. */
export function awardNextStep(input: {
  projectId: string; awardId: string; requestId: string; role: Role;
  agreement: Agreement | null; contract: WorkContractSnapshot | null; today: string;
  lot: NativeExecutionLotDTO;
}): AwardNextStep {
  const { projectId, awardId, requestId, role, agreement, contract, today, lot } = input;
  const conditions = `/app/awards/${encodeURIComponent(awardId)}/conditions`;
  const contractLink = `/app/awards/${encodeURIComponent(awardId)}/contrat`;
  const planning = `/app/native-execution/${encodeURIComponent(projectId)}?section=planning&request_id=${encodeURIComponent(requestId)}`;
  const journal = `/app/native-execution/${encodeURIComponent(projectId)}?section=journal&request_id=${encodeURIComponent(requestId)}`;
  const optional = { label: 'Contrat facultatif', href: contractLink };
  if (agreement?.permissions.can_accept) {
    return { text: 'L’autre partie propose des conditions. Examinez la version avant de l’accepter ou de la refuser.', label: 'Répondre aux conditions', href: conditions, optional };
  }
  if (contract?.contract?.canConfirm) {
    return { text: 'Un contrat signé a été déposé. Vérifiez le document avant de le confirmer ou de le contester.', label: 'Vérifier le contrat', href: contractLink };
  }
  if (agreement?.agreement?.status === 'rejected' && agreement.permissions.can_propose) {
    return { text: 'La proposition a été refusée. Vous pouvez proposer une nouvelle version ; aucun contrat n’est imposé.', label: 'Proposer de nouvelles conditions', href: conditions, optional };
  }
  const start = lot.dates.agreed?.start ?? lot.dates.plan?.start;
  if (start && start > today) {
    return { text: `Le démarrage est ${lot.dates.agreed?.start ? 'convenu' : 'planifié'} le ${start}. Consultez les dates et l’échéancier du lot.`, label: 'Voir les dates et le planning', href: planning, optional };
  }
  if (agreement?.permissions.can_propose && !agreement.agreement) {
    return { text: 'Le lot est attribué. Vous pouvez convenir des dates et modalités avec l’autre partie ; cet accord et le contrat restent facultatifs.', label: 'Proposer des conditions', href: conditions, optional };
  }
  if (agreement?.agreement?.status === 'negotiating') {
    const accepted = agreement.acceptances.some(a => a.version_id === agreement.current_version?.id && a.party_role === role);
    return { text: accepted ? 'Votre accord est enregistré. L’autre partie doit répondre à cette version ; le suivi reste accessible.' : 'La proposition de conditions attend encore votre accord. Consultez la version avant de répondre.', label: 'Voir les conditions', href: conditions, optional };
  }
  if (!agreement) {
    return { text: 'Le lot est attribué. Les conditions n’ont pas pu être vérifiées ; consultez le planning et réessayez pour les vérifier.', label: 'Voir le planning', href: planning, optional };
  }
  if (!start && !lot.progress) {
    return { text: 'Aucune date de démarrage convenue ou planifiée n’est renseignée. Consultez le planning du lot ; vous pouvez aussi utiliser le carnet.', label: 'Voir les dates et le planning', href: planning, optional: { label: 'Ouvrir le carnet du lot', href: journal } };
  }
  if (!lot.permissions.canDeclareProgress && !lot.permissions.canReviewProgress) {
    return { text: 'Le lot est attribué. Consultez les dates et l’état du suivi selon vos accès.', label: 'Voir le planning', href: planning, optional };
  }
  return role === 'contractor'
    ? { text: 'Le lot est attribué. L’Artisan peut déclarer une intervention dans le carnet ; le Client pourra y répondre.', label: 'Ouvrir le carnet du lot', href: journal, optional }
    : { text: 'Le lot est attribué. Consultez le carnet pour répondre aux interventions déclarées par l’Artisan.', label: 'Consulter le carnet du lot', href: journal, optional };
}
