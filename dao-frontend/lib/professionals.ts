import { timedFetch } from './timed-fetch';
import { projectApi } from './collaboration';
import { supabaseBrowser } from './supabase-browser';
export const professionalApi=(action:string,input:Record<string,unknown>)=>projectApi('/api/professionals',{action,input});
export const professionalRead=(query:Record<string,string>={})=>projectApi('/api/professionals?'+new URLSearchParams(query));
export const professionalStatus:Record<string,string>={draft:'Brouillon',pending_review:'En revue',approved:'Approuvé',rejected:'Corrections demandées',hidden:'Masqué',published:'Publié',quarantined:'Upload à finaliser',ready:'À contrôler',withdrawn:'Retiré'};
// Matches the publication prerequisites in professional_directory and professional_public_profile.
// The actual RPC remains authoritative for access; this is an informational label only.
export function professionalClientVisibility(input: {
  verification_status?: string | null;
  public_identity_status?: string | null;
  review_status?: string | null;
  account_status?: string | null;
}): string {
  if (!input.review_status || input.review_status === 'draft') return 'Non publiée — dossier non soumis';
  if (input.review_status === 'pending_review') return 'Non publiée — dossier en attente de validation';
  if (input.review_status !== 'approved') return 'Non publiée — dossier non approuvé';
  if (input.verification_status !== 'verified') return 'Non publiée — vérification professionnelle requise';
  if (input.public_identity_status !== 'approved') return 'Non publiée — identité publique non approuvée';
  if (input.account_status && input.account_status !== 'active') return 'Non publiée — compte inactif';
  return input.account_status === 'active'
    ? 'Conditions de visibilité Client réunies — accès soumis aux droits'
    : 'Dossier approuvé — visibilité sous réserve du compte actif';
}

export const purposeLabels:Record<string,string>={logo:'Logo',tax:'Patente / justificatif fiscal',registration:'Immatriculation / RNE',insurance:'Assurance déclarée',diploma:'Diplôme / qualification',identity:'Identité du représentant'};
// Règle appliquée par la base (require_verification_pieces, réglage Admin moderation.badge_pieces) ; ici pour l'affichage.
export type PieceState='approved'|'ready'|'rejected'|'missing';
const badgePieces=[
  {key:'identity',label:'Pièce d’identité du représentant',purposes:['identity']},
  {key:'activity',label:'Preuve d’activité : RNE ou patente',purposes:['registration','tax']},
  {key:'insurance',label:'Attestation d’assurance',purposes:['insurance']},
];
export function verificationPieces(dossier:{files?:any[];badge_required?:string[]}) {
  const required=dossier.badge_required??['identity','activity'];
  return badgePieces.map(piece=>{
    const own=(dossier.files??[]).filter(f=>piece.purposes.includes(f.purpose));
    const state=(['approved','ready','rejected'] as const).find(s=>own.some(f=>f.status===s))??'missing';
    return {...piece,required:required.includes(piece.key),state:state as PieceState};
  });
}
/** Raison du blocage du badge, ou null si toutes les pièces exigées sont approuvées. */
export function badgeBlocker(dossier:{files?:any[];badge_required?:string[]}) {
  const missing=verificationPieces(dossier).filter(p=>p.required&&p.state!=='approved').map(p=>p.label);
  return missing.length?`Badge impossible pour l’instant. À approuver d’abord : ${missing.join(' ; ')}.`:null;
}
export async function uploadProfessional(file:File,input:Record<string,unknown>) {
  const prepared=await professionalApi('prepare_upload',{...input,original_name:file.name,mime_type:file.type,size_bytes:file.size});
  const {error}=await supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(prepared.path,prepared.token,file,{contentType:file.type,upsert:false});
  if(error) throw new Error('Upload impossible. Retirez le fichier incomplet puis réessayez.');
  return professionalApi('finalize_upload',{id:prepared.id,kind:input.kind});
}
export async function professionalBlob(kind:string,id:string) {
  const {data}=await supabaseBrowser().auth.getSession(); if(!data.session) throw new Error('Session expirée.');
  const response=await timedFetch('/api/professionals',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'download',input:{kind,id}}),cache:'no-store'});
  if(!response.ok) throw new Error((await response.json()).error||'Fichier inaccessible.');
  return response.blob();
}

/** Le badge « Vérifié par D.A.O. » est facultatif : même règle que la base pour répondre aux chantiers. */
export const canRespond=(status?:string|null)=>status==='verified'||status==='pending';
