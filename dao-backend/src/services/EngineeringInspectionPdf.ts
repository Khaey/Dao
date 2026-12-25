import { PDF_THEME } from './pdfTheme.js';

const fill=(color:readonly number[])=>`${color.join(' ')} rg`;
type Photo={name:string;bytes:Uint8Array};
type Finding={position:number;description:string;method:string;reference:string|null;result:string;
  observation:string|null;location:string|null;files:string[];corrections:string[]};
export type InspectionReport={id:string;projectId:string;mission:string;scope:string;expertId:string;
  visitedAt:string|null;submittedAt:string;limits:string|null;findings:Finding[];photos:Photo[]};

const labels:Record<string,string>={satisfactory_observed:'Observé satisfaisant',adverse_observation:'Observation défavorable',
  to_check:'À contrôler',not_verifiable:'Non vérifiable',not_applicable:'Non applicable'};
const winAnsi:Record<string,number>={'€':0x80,'’':0x92,'“':0x93,'”':0x94,'–':0x96,'—':0x97,'œ':0x9c,'Œ':0x8c};
function printable(value:unknown){
  return [...String(value??'').normalize('NFC')].map(char=>{
    const byte=winAnsi[char]??(char.codePointAt(0)??63);
    return String.fromCharCode(byte<=255?byte:63);
  }).join('').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[\r\n\t]/g,' ');
}
function wrap(value:string,limit=92){
  const lines:string[]=[];
  for(const paragraph of value.split(/\r?\n/)){
    let line='';
    for(const word of paragraph.split(/\s+/).filter(Boolean)){
      if(line.length+word.length+1>limit){if(line)lines.push(line);line='';}
      if(word.length>limit){for(let start=0;start<word.length;start+=limit)lines.push(word.slice(start,start+limit));}
      else line=line?`${line} ${word}`:word;
    }
    if(line)lines.push(line);
  }
  return lines.length?lines:[''];
}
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
const asBytes=(value:string)=>Buffer.from(value,'latin1');
const date=(value:string|null)=>value?new Intl.DateTimeFormat('fr-TN',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value)):'Non renseignée';

export function renderEngineeringInspectionPdf(report:InspectionReport):Uint8Array {
  const lines=[
    `Mission : ${report.mission}`,
    `Chantier : ${report.projectId}  |  Inspection : ${report.id}`,
    `Expert mandaté : ${report.expertId}`,
    `Visite : ${date(report.visitedAt)}  |  Soumission : ${date(report.submittedAt)}`,
    ...wrap(`Périmètre : ${report.scope}`),
    ...wrap(`Limites du contrôle : ${report.limits??'Aucune limite supplémentaire renseignée.'}`),
    '', 'POINTS CONTRÔLÉS',
  ];
  for(const finding of report.findings){
    lines.push(...wrap(`${finding.position}. ${finding.description}`),
      ...wrap(`Résultat observé : ${labels[finding.result]??finding.result}`),
      ...wrap(`Méthode : ${finding.method}`));
    if(finding.reference)lines.push(...wrap(`Référence déclarée : ${finding.reference}`));
    if(finding.location)lines.push(`Emplacement enregistré : ${finding.location}`);
    if(finding.observation)lines.push(...wrap(`Observation : ${finding.observation}`));
    if(finding.files.length)lines.push(...wrap(`Pièces contrôlées : ${finding.files.join(', ')}`));
    if(finding.corrections.length)lines.push(...wrap(`Réserves du suivi existant : ${finding.corrections.join(', ')}`));
    lines.push('');
  }
  lines.push('Constat technique limité aux points renseignés. Ni certification réglementaire, ni réception juridique, ni validation financière.');
  const pages:string[][]=[];
  for(let index=0;index<lines.length;index+=58)pages.push(lines.slice(index,index+58));
  const photos=report.photos.slice(0,10).map(photo=>({...photo,size:jpegSize(photo.bytes)}))
    .filter((photo):photo is Photo&{size:{width:number;height:number;components:number}}=>photo.size!==null);
  const objects:Array<Buffer|null>=[null,null];
  const add=(value:Buffer|string)=>{objects.push(typeof value==='string'?asBytes(value):value);return objects.length;};
  const font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const imageObjects=photos.map(photo=>add(Buffer.concat([
    asBytes(`<< /Type /XObject /Subtype /Image /Width ${photo.size.width} /Height ${photo.size.height} /ColorSpace /${photo.size.components===1?'DeviceGray':'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${photo.bytes.length} >>\nstream\n`),
    Buffer.from(photo.bytes),asBytes('\nendstream')])));
  const pageObjects:number[]=[];
  const appendPage=(commands:string,xObject?:number)=>{
    const bytes=asBytes(commands);
    const stream=add(Buffer.concat([asBytes(`<< /Length ${bytes.length} >>\nstream\n`),bytes,asBytes('\nendstream')]));
    const page=add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> ${xObject?`/XObject << /Photo ${xObject} 0 R >>`:''} >> /Contents ${stream} 0 R >>`);
    pageObjects.push(page);
  };
  pages.forEach((page,index)=>{
    const commands=[`${fill(PDF_THEME.sand)} 0 760 595 82 re f ${fill(PDF_THEME.orange)} 0 757 595 3 re f ${fill(PDF_THEME.ink)}`,
      `BT /F1 17 Tf 42 790 Td (${printable('D.A.O — Rapport de visite technique')}) Tj ET`,
      `BT ${fill(PDF_THEME.muted)} /F1 8 Tf 42 770 Td (${printable(`Réf. ${report.id} · Page ${index+1}`)}) Tj ET ${fill(PDF_THEME.ink)}`];
    page.forEach((line,lineIndex)=>commands.push(`BT /F1 9 Tf 42 ${736-lineIndex*12} Td (${printable(line)}) Tj ET`));
    appendPage(commands.join('\n'));
  });
  photos.forEach((photo,index)=>{
    const ratio=Math.min(500/photo.size.width,650/photo.size.height);
    const width=Math.round(photo.size.width*ratio),height=Math.round(photo.size.height*ratio);
    appendPage(`BT /F1 11 Tf 42 790 Td (${printable(`Photo contrôlée ${index+1} : ${photo.name}`)}) Tj ET\nq ${width} 0 0 ${height} 42 ${750-height} cm /Photo Do Q`,imageObjects[index]);
  });
  objects[0]=asBytes('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1]=asBytes(`<< /Type /Pages /Kids [${pageObjects.map(id=>`${id} 0 R`).join(' ')}] /Count ${pageObjects.length} >>`);
  const chunks=[asBytes('%PDF-1.4\n%âãÏÓ\n')];
  const offsets=[0];let cursor=chunks[0].length;
  objects.forEach((object,index)=>{
    if(!object)throw new Error('PDF object missing');
    offsets.push(cursor);
    const bytes=Buffer.concat([asBytes(`${index+1} 0 obj\n`),object,asBytes('\nendobj\n')]);
    chunks.push(bytes);cursor+=bytes.length;
  });
  const xref=cursor;
  chunks.push(asBytes(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(offset=>`${String(offset).padStart(10,'0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));
  return Buffer.concat(chunks);
}
