import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createProfessionalHandler,createWebProfessionalsHandler,inspectProfessionalBytes,normalizeProfessionalPhone } from '../src/server/professionalHandler.js';
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const request=(action:string,input:any)=>new Request('https://dao.invalid/api/professionals',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify({action,input})});
test('PRO inspector rejects spoofed formats, size mismatches, active PDFs and SVG',()=>{
  assert.match(inspectProfessionalBytes(png,'image/png',png.length),/^[a-f0-9]{64}$/);
  for(const [bytes,mime,size] of [[png,'image/jpeg',png.length],[png,'image/png',1],[Buffer.from('%PDF-1.7 /JavaScript()'),'application/pdf',26],[Buffer.from('<svg/>'),'image/svg+xml',6]])
    assert.throws(()=>inspectProfessionalBytes(bytes as Buffer,mime as string,size as number));
});
test('PRO unauthenticated/unauthorized downloads never instantiate privileged Storage',async()=>{
  let calls=0; const admin=()=>{calls++;throw Error('Unexpected Storage');};
  const unauth=createProfessionalHandler({},async()=>null,admin);
  assert.equal((await unauth(request('download',{kind:'professional',id:'private'}))).status,401);
  const denied=createProfessionalHandler({rpc:async()=>({error:{code:'42501',message:'Privé'}})},async()=>({id:'pro'}),admin);
  assert.equal((await denied(request('download',{kind:'professional',id:'private'}))).status,403);assert.equal(calls,0);
});
test('PRO mediated download never exposes signed read URL and rechecks revoked access',async()=>{
  let revoked=false; const file={id:'photo',object_path:'portfolio/project/photo',mime_type:'image/png',original_name:'photo.png',size_bytes:png.length,status:'approved',revision:2,content_sha256:createHash('sha256').update(png).digest('hex')};
  const db={rpc:async()=>revoked?{error:{code:'42501',message:'Retiré'}}:{data:file}};
  delete (file as any).object_path;
  let pathLookups=0;
  const admin=()=>({from:()=>({select:()=>({eq:()=>({single:async()=>{pathLookups++;return {data:{object_path:'portfolio/project/photo'}};}})})}),storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://storage.invalid/private-capability'}})})}});
  const handler=createProfessionalHandler(db,async()=>({id:'client'}),admin,async()=>new Response(png));
  const response=await handler(request('download',{kind:'portfolio',id:'photo'}));
  assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
  assert.equal(pathLookups,1);revoked=true; assert.equal((await handler(request('download',{kind:'portfolio',id:'photo'}))).status,403);assert.equal(pathLookups,1);
  revoked=false;const racing=createProfessionalHandler(db,async()=>({id:'client'}),admin,async()=>{revoked=true;return new Response(png);});
  assert.equal((await racing(request('download',{kind:'portfolio',id:'photo'}))).status,403);
});
test('PRO finalize computes hash on the server; a tampered approved object is refused',async()=>{
  let confirmation:any;const file={object_path:'professional/pro/logo',mime_type:'image/png',size_bytes:png.length,status:'quarantined'};
  const db={rpc:async()=>({data:file})};
  const admin=()=>({storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://storage.invalid/file'}})})},rpc:async(name:string,input:any)=>{confirmation={name,input};return {};}});
  const handler=createProfessionalHandler(db,async()=>({id:'owner'}),admin,async()=>new Response(png));
  assert.equal((await handler(request('finalize_upload',{kind:'professional',id:'logo',sha256:'forged'}))).status,200);
  assert.equal(confirmation.input.p_actor,'owner');assert.equal(confirmation.input.p_sha256,createHash('sha256').update(png).digest('hex'));
  Object.assign(file,{status:'approved',content_sha256:'a'.repeat(64),revision:2});
  assert.equal((await handler(request('download',{kind:'professional',id:'logo'}))).status,403);
});

test('PRO contact phones normalize global E.164 safely and reject ambiguous national input',async()=>{
  for(const [raw,expected] of [
    ['+216 20 000 003','+21620000003'],
    ['+33 (6) 12-34-56-78','+33612345678'],
    ['+225 07.07.07.07.07','+2250707070707'],
    ['+226 70 12 34 56','+22670123456'],
    ['+1 (202) 555-0101','+12025550101'],
    ['', ''],
  ]) assert.equal(normalizeProfessionalPhone(raw,'Téléphone'),expected);
  for(const raw of ['20 000 003','0033 6 12 34 56 78','+33 (0)6 12 34 56 78','+12','+1234567890123456','+33 ext 12','+33 <script>','+33 (6 12']) {
    assert.throws(()=>normalizeProfessionalPhone(raw,'Téléphone'));
  }
  let captured:any;
  const handler=createProfessionalHandler({rpc:async (_name:string,params:any)=>{captured=params;return {data:{id:'ok'}};}},async()=>({id:'owner'}),()=>{throw Error('Unexpected admin Storage');});
  assert.equal((await handler(request('details',{professional_phone:'+33 (6) 12-34-56-78',whatsapp_phone:'+225 07.07.07.07.07'}))).status,200);
  assert.equal(captured.p_input.professional_phone,'+33612345678');
  assert.equal(captured.p_input.whatsapp_phone,'+2250707070707');
  assert.equal((await handler(request('details',{professional_phone:'0033-612'}))).status,400);
  assert.equal((await handler(request('details',{whatsapp_phone:'+1 extension 22'}))).status,400);
});

test('WEB fiches sans compte : lecture seule, photo toujours nettoyée, chemin jamais révélé, retrait respecté',async()=>{
  const id='70000000-0000-4000-8000-000000000001',calls:string[]=[];let consent=true;
  const file={object_path:'portfolio/secret/path',mime_type:'image/png',size_bytes:png.length,content_sha256:createHash('sha256').update(png).digest('hex')};
  const db={rpc:async(name:string)=>{calls.push(name);return {data:name==='web_professionals'?[{id}]:consent?{id}:null};}};
  const admin=()=>({rpc:async()=>({data:consent?file:null}),storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://storage.invalid/file'}})})}});
  const cleaned=new Uint8Array([1,2,3]),handler=createWebProfessionalsHandler(db,admin,async()=>cleaned,async()=>new Response(png));
  const get=(query:string,method='GET')=>handler(new Request('https://dao.invalid/api/public/professionals'+query,{method}));
  assert.deepEqual(await (await get('')).json(),{data:[{id}]});assert.equal((await get(`?id=${id}`)).status,200);
  const photo=await get(`?photo=${id}`);assert.deepEqual(new Uint8Array(await photo.arrayBuffer()),cleaned);assert.equal(photo.headers.get('Content-Type'),'image/webp');
  assert.equal((await get('?id=1%20or%201')).status,404);assert.equal((await get('','POST')).status,405);assert.deepEqual(calls,['web_professionals','web_professional']);
  consent=false;for(const query of [`?id=${id}`,`?photo=${id}`])assert.equal((await get(query)).status,404);
  consent=true;const broken=createWebProfessionalsHandler(db,admin,async()=>{throw Error('sharp');},async()=>new Response(png));
  const failed=await broken(new Request(`https://dao.invalid/api/public/professionals?photo=${id}`));assert.equal(failed.status,503);assert.equal((await failed.text()).includes('secret'),false);
  file.content_sha256='b'.repeat(64);assert.equal((await get(`?photo=${id}`)).status,503);
});


test('PRO #1098: invalid founding year and unsupported uploads have actionable messages without RPC or Storage', async()=>{
  const calls:any[]=[];
  const handler=createProfessionalHandler({rpc:async (_name:string,params:any)=>{calls.push(params);return {data:{id:'ok'}};}},async()=>({id:'owner'}),()=>{throw Error('Unexpected Storage');});
  for(const founded_year of [1200,1899,2201,2026.5,'2026']) {
    const result=await handler(request('details',{founded_year}));
    assert.equal(result.status,400);
    assert.equal((await result.json()).error,"Année de création : saisissez une année entière entre 1900 et 2200 ou laissez le champ vide.");
  }
  const txt=await handler(request('prepare_upload',{kind:'professional',purpose:'identity',mime_type:'text/plain',size_bytes:10,original_name:'piece.txt'}));
  assert.equal(txt.status,400);assert.equal((await txt.json()).error,"Format de fichier refusé. Choisissez un PDF, JPEG, PNG ou WebP de 20 Mo maximum.");
  const pdfLogo=await handler(request('prepare_upload',{kind:'professional',purpose:'logo',mime_type:'application/pdf',size_bytes:10,original_name:'logo.pdf'}));
  assert.equal(pdfLogo.status,400);assert.equal((await pdfLogo.json()).error,"Pour le logo, choisissez une image JPEG, PNG ou WebP de 20 Mo maximum.");
  assert.equal(calls.length,0);
  for(const founded_year of [1900,2200,null]) assert.equal((await handler(request('details',{founded_year}))).status,200);
  assert.equal(calls.length,3);
});
