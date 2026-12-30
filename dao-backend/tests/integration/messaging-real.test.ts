import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

test('messaging: live memberships, idempotence, notifications and revocation',async()=>{
 const url=process.env.DAO_SUPABASE_URL!; assert.equal(url,'http://127.0.0.1:54321');
 const pub=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!; const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}}); const password='M!sg-'+randomUUID();
 async function actor(label:string,roles:string[]){const email=`msg-${label}-${randomUUID()}@example.invalid`;const created=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(created.error);const id=created.data.user!.id;assert.ifError((await admin.from('profiles').insert({user_id:id,display_name:label})).error);for(const role of roles)assert.ifError((await admin.from('user_roles').insert({user_id:id,role})).error);const auth=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false}});const signed=await auth.auth.signInWithPassword({email,password});assert.ifError(signed.error);return{id,db:createClient(url,pub,{global:{headers:{Authorization:`Bearer ${signed.data.session!.access_token}`}},auth:{persistSession:false,autoRefreshToken:false}})};}
 const owner=await actor('Client',['client']),pro=await actor('Artisan',['contractor']),other=await actor('Concurrent',['contractor']),staff=await actor('Gestionnaire',['dao_reviewer']);
 const cp=await admin.from('contractor_profiles').insert({user_id:pro.id,business_name:'Atelier messages',verification_status:'verified',contractor_type:'artisan',public_identity_status:'approved'}).select('id').single();assert.ifError(cp.error);
 const otherCp=await admin.from('contractor_profiles').insert({user_id:other.id,business_name:'Concurrent',verification_status:'verified',contractor_type:'artisan',public_identity_status:'approved'}).select('id').single();assert.ifError(otherCp.error);
 const project=await admin.from('projects').insert({client_id:owner.id,initiator_id:owner.id,project_origin:'client_existing_team'}).select('id').single();assert.ifError(project.error);
 const gov=await admin.from('governorates').select('id').limit(1).single();assert.ifError(gov.error);assert.ifError((await admin.from('project_versions').insert({project_id:project.data!.id,version_no:1,title:'Chantier messages',description:'',governorate_id:gov.data!.id})).error);
 const member=await admin.from('project_members').insert({project_id:project.data!.id,user_id:pro.id,participation_role:'contractor'}).select('id').single();assert.ifError(member.error);
 const openArgs={p_project_id:project.data!.id,p_contractor_id:cp.data!.id};
 const opened=await owner.db.rpc('open_project_conversation',openArgs);assert.ifError(opened.error);const replay=await pro.db.rpc('open_project_conversation',openArgs);assert.ifError(replay.error);assert.equal(replay.data,opened.data);
 for(const db of [other.db,staff.db]){const denied=await db.rpc('open_project_conversation',openArgs);assert.ok(denied.error);assert.equal(denied.error.code,'42501');}
 const competitor=await other.db.rpc('open_project_conversation',{p_project_id:project.data!.id,p_contractor_id:otherCp.data!.id});assert.ok(competitor.error);
 const dualRole=await admin.from('user_roles').insert({user_id:owner.id,role:'contractor'});assert.ifError(dualRole.error);
 const selfProfile=await admin.from('contractor_profiles').insert({user_id:owner.id,business_name:'Double rôle test',verification_status:'verified',contractor_type:'artisan',public_identity_status:'approved'}).select('id').single();assert.ifError(selfProfile.error);
 const self=await owner.db.rpc('open_project_conversation',{p_project_id:project.data!.id,p_contractor_id:selfProfile.data!.id});assert.ok(self.error);assert.equal(self.error.code,'42501');

 const direct=await pro.db.from('messages').insert({conversation_id:opened.data,author_id:owner.id,body:'usurpation'});assert.ok(direct.error);
 const key=randomUUID(),sendArgs={p_conversation_id:opened.data,p_body:' Bonjour chantier ',p_idempotency_key:key};const sent=await owner.db.rpc('send_conversation_message',sendArgs);assert.ifError(sent.error);const sentAgain=await owner.db.rpc('send_conversation_message',sendArgs);assert.ifError(sentAgain.error);assert.equal(sentAgain.data.id,sent.data.id);
 const stored=await admin.from('messages').select('id,author_id,body').eq('conversation_id',opened.data);assert.ifError(stored.error);assert.deepEqual(stored.data,[{id:sent.data.id,author_id:owner.id,body:'Bonjour chantier'}]);
 const notification=await admin.from('notifications').select('user_id,kind,payload,read_at').eq('kind','project_message').eq('payload->>message_id',sent.data.id);assert.ifError(notification.error);assert.equal(notification.data!.length,1);assert.equal(notification.data![0].user_id,pro.id);assert.equal(notification.data![0].read_at,null);assert.equal(notification.data![0].payload.body,undefined);
 const visible=await pro.db.rpc('list_conversation_messages',{p_conversation_id:opened.data,p_before:null,p_limit:30});assert.ifError(visible.error);assert.equal(visible.data.length,1);const hidden=await other.db.rpc('list_conversation_messages',{p_conversation_id:opened.data,p_before:null,p_limit:30});assert.ok(hidden.error);
 const marked=await pro.db.rpc('mark_conversation_read',{p_conversation_id:opened.data});assert.ifError(marked.error);assert.equal(marked.data,1);

 const paginationMember=await admin.from('project_members').insert({project_id:project.data!.id,user_id:other.id,participation_role:'contractor'}).select('id').single();assert.ifError(paginationMember.error);
 const paginationOpened=await owner.db.rpc('open_project_conversation',{p_project_id:project.data!.id,p_contractor_id:otherCp.data!.id});assert.ifError(paginationOpened.error);const paginationConversation=paginationOpened.data;
 async function addUnread(count:number,createdAt:string){
  const messages=Array.from({length:count},(_,index)=>({conversation_id:paginationConversation,author_id:owner.id,body:`Pagination ${index}`,created_at:createdAt}));
  const inserted=await admin.from('messages').insert(messages).select('id,created_at');assert.ifError(inserted.error);
  const notices=inserted.data!.map((message:any)=>({user_id:other.id,kind:'project_message',payload:{conversation_id:paginationConversation,project_id:project.data!.id,message_id:message.id}}));
  assert.ifError((await admin.from('notifications').insert(notices)).error);
  return inserted.data as {id:string;created_at:string}[];
 }
 async function pageBefore(cursor?:{id:string;created_at:string}){
  const result=await other.db.rpc('list_conversation_messages_page',{p_conversation_id:paginationConversation,p_before:cursor?.created_at??null,p_before_id:cursor?.id??null,p_limit:50});assert.ifError(result.error);return result.data as {id:string;created_at:string}[];
 }
 async function acknowledge(ids:string[]){
  const result=await other.db.rpc('mark_conversation_messages_read',{p_conversation_id:paginationConversation,p_message_ids:ids});assert.ifError(result.error);return result.data as number;
 }
 async function unreadCount(){
  const result=await admin.from('notifications').select('id',{count:'exact',head:true}).eq('user_id',other.id).eq('kind','project_message').eq('payload->>conversation_id',paginationConversation).is('read_at',null);assert.ifError(result.error);return result.count??0;
 }
 const at=(minutes:number)=>new Date(Date.now()+minutes*60_000).toISOString();
 const first49=await addUnread(49,at(1));assert.equal((await pageBefore()).length,49);assert.equal(await acknowledge(first49.map(message=>message.id)),49);assert.equal(await unreadCount(),0);
 await addUnread(1,at(2));const page50=await pageBefore();assert.equal(page50.length,50);const unreadBefore50=await unreadCount();assert.equal(await acknowledge(page50.map(message=>message.id)),unreadBefore50);assert.equal(await unreadCount(),0);
 const sameTimestamp=at(3);await addUnread(51,sameTimestamp);const page1=await pageBefore();assert.equal(page1.length,50);
 assert.deepEqual(page1.map(message=>message.id),[...page1].sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id)).map(message=>message.id));
 const late=await addUnread(1,at(4));const page2=await pageBefore(page1[0]);assert.equal(page2.length,50);assert.equal(new Set([...page1,...page2].map(message=>message.id)).size,100);
 assert.equal(await acknowledge(page1.map(message=>message.id)),50);assert.equal(await unreadCount(),2);
 const unreadBeforePage2=await unreadCount();assert.equal(await acknowledge(page2.map(message=>message.id)),unreadBeforePage2-1);assert.equal(await unreadCount(),1);
 const remaining=await admin.from('notifications').select('payload').eq('user_id',other.id).eq('kind','project_message').eq('payload->>conversation_id',paginationConversation).is('read_at',null);assert.ifError(remaining.error);assert.deepEqual(remaining.data!.map((notice:any)=>notice.payload.message_id),[late[0].id]);
 const deniedPage=await staff.db.rpc('list_conversation_messages_page',{p_conversation_id:paginationConversation,p_before:null,p_before_id:null,p_limit:50});assert.ok(deniedPage.error);assert.equal(deniedPage.error.code,'42501');
 const deniedAck=await staff.db.rpc('mark_conversation_messages_read',{p_conversation_id:paginationConversation,p_message_ids:late.map(message=>message.id)});assert.ok(deniedAck.error);assert.equal(deniedAck.error.code,'42501');
 const tooLong=await owner.db.rpc('send_conversation_message',{p_conversation_id:opened.data,p_body:'x'.repeat(4001),p_idempotency_key:randomUUID()});assert.ok(tooLong.error);assert.equal(tooLong.error.code,'22023');
 assert.ok((await admin.from('messages').update({body:'changed'}).eq('id',sent.data.id)).error);assert.ok((await admin.from('messages').delete().eq('id',sent.data.id)).error);
 assert.ifError((await admin.from('project_members').update({status:'revoked',revoked_at:new Date().toISOString()}).eq('id',member.data!.id)).error);
 for(const db of [owner.db,pro.db]){const revoked=await db.rpc('list_conversation_messages',{p_conversation_id:opened.data,p_before:null,p_limit:30});assert.ok(revoked.error);assert.equal(revoked.error.code,'42501');const rows=await db.from('conversations').select('id').eq('id',opened.data);assert.ifError(rows.error);assert.deepEqual(rows.data,[]);}
});
