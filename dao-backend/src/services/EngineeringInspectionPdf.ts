import { PdfLayout } from './QuotePdfService.js';

type Photo={name:string;bytes:Uint8Array};
type Finding={position:number;description:string;method:string;reference:string|null;result:string;
  observation:string|null;location:string|null;files:string[];corrections:string[]};
export type InspectionReport={id:string;projectId:string;mission:string;scope:string;expertId:string;
  visitedAt:string|null;submittedAt:string;limits:string|null;findings:Finding[];photos:Photo[]};

const labels:Record<string,string>={satisfactory_observed:'Observé satisfaisant',adverse_observation:'Observation défavorable',
  to_check:'À contrôler',not_verifiable:'Non vérifiable',not_applicable:'Non applicable'};
function jpegSize(bytes:Uint8Array){
  if(bytes[0]!==0xff||bytes[1]!==0xd8)return null;
  let at=2;
  while(at+9<bytes.length){
    if(bytes[at]!==0xff)return null;
    while(bytes[at]===0xff)at++;
    const marker=bytes[at++];
    if(marker===0xd9||marker===0xda)break;
    if(at+2>bytes.length)break;
    const length=(bytes[at]<<8)|bytes[at+1];
    if(length<2||at+length>bytes.length)break;
    if([0xc0,0xc1,0xc2,0xc3].includes(marker)){
      const height=(bytes[at+3]<<8)|bytes[at+4],width=(bytes[at+5]<<8)|bytes[at+6];
      const components=bytes[at+7];
      return width>0&&height>0&&[1,3].includes(components)?{width,height,components}:null;
    }
    at+=length;
  }
  return null;
}
const date=(value:string|null)=>value?new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value)):'Non renseignée';

export function renderEngineeringInspectionPdf(report:InspectionReport):Uint8Array {
  const layout=new PdfLayout(report.id,{kind:'Rapport de visite technique',banner:'CONTRÔLE TECHNIQUE',
    notice:'Constat technique — ni certification réglementaire, ni réception juridique, ni validation financière.'});
  layout.heading('RAPPORT DE VISITE',`Soumis le ${date(report.submittedAt)}`);
  layout.metadata([['Chantier',report.projectId],['Expert mandaté',report.expertId],['Visite',date(report.visitedAt)]]);
  layout.section('Mission');
  layout.paragraph('MISSION',report.mission);
  layout.paragraph('PÉRIMÈTRE',report.scope);
  layout.paragraph('LIMITES DU CONTRÔLE',report.limits??'Aucune limite supplémentaire renseignée.');
  layout.section('Points contrôlés');
  for(const finding of report.findings){
    layout.paragraph(`POINT ${finding.position}`,finding.description);
    layout.keyValue('Résultat observé',labels[finding.result]??finding.result);
    layout.paragraph('MÉTHODE',finding.method);
    layout.paragraph('RÉFÉRENCE DÉCLARÉE',finding.reference);
    layout.paragraph('EMPLACEMENT ENREGISTRÉ',finding.location);
    layout.paragraph('OBSERVATION',finding.observation);
    layout.paragraph('PIÈCES CONTRÔLÉES',finding.files.join(', '));
    layout.paragraph('RÉSERVES DU SUIVI EXISTANT',finding.corrections.join(', '));
    layout.spacer(6);
  }
  layout.section('Portée du constat');
  layout.paragraph('À SAVOIR','Constat technique limité aux points renseignés. Ni certification réglementaire, ni réception juridique, ni validation financière.');
  report.photos.slice(0,10).map(photo=>({...photo,size:jpegSize(photo.bytes)}))
    .filter((photo):photo is Photo&{size:{width:number;height:number;components:number}}=>photo.size!==null)
    .forEach((photo,index)=>layout.photo(`Photo contrôlée ${index+1} : ${photo.name}`,photo.bytes,photo.size));
  return layout.finish();
}
