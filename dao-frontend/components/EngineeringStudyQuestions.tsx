'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../lib/supabase-browser';
import { completeRfiDocument, downloadRfiDocument, prepareRfiDocument } from '../lib/rfi-client';

type Question={id:string;author_id:string;body:string;status:string;created_at:string};
type Answer={id:string;question_id:string;author_id:string;body:string;version_no:number};
type Attachment={id:string;question_id:string;clarification_id:string|null;original_name:string};

export default function EngineeringStudyQuestions({studyId}:{studyId:string}){
  const [questions,setQuestions]=useState<Question[]>([]);
  const [answers,setAnswers]=useState<Answer[]>([]);
  const [attachments,setAttachments]=useState<Attachment[]>([]);
  const [actor,setActor]=useState('');
  const [demo,setDemo]=useState(false);
  useEffect(()=>{setDemo(window.origin==='null');},[]);
  const [draft,setDraft]=useState('');
  const [responses,setResponses]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function load(){
    const db=supabaseBrowser();
    const {data:user}=await db.auth.getUser();setActor(user.user?.id??'');
    const {data:rows,error:queryError}=await db.from('technical_questions')
      .select('id,author_id,body,status,created_at').eq('engineering_study_id',studyId)
      .order('created_at',{ascending:true});
    if(queryError){setError('Questions techniques indisponibles.');return;}
    const visible=(rows??[]) as Question[];setQuestions(visible);
    if(!visible.length){setAnswers([]);setAttachments([]);return;}
    const ids=visible.map(row=>row.id);
    const [{data:replies},{data:files}]=await Promise.all([
      db.from('technical_clarifications').select('id,question_id,author_id,body,version_no').in('question_id',ids).order('version_no'),
      db.from('technical_rfi_documents').select('id,question_id,clarification_id,original_name').in('question_id',ids).eq('status','approved'),
    ]);
    setAnswers((replies??[]) as Answer[]);setAttachments((files??[]) as Attachment[]);
  }
  useEffect(()=>{void load();},[studyId]);
  async function command(action:'ask'|'answer',questionId:string|null,body:string){
    if(!body.trim())return;
    setBusy(true);setError('');
    const {error:commandError}=await supabaseBrowser().rpc('engineering_study_question_command',{
      p_action:action,p_study_id:studyId,p_question_id:questionId,p_body:body.trim(),p_idempotency_key:crypto.randomUUID(),
    });
    if(commandError)setError('Action refusée. Vérifiez le mandat et le périmètre de l’étude.');
    else {if(action==='ask')setDraft('');else setResponses(value=>({...value,[questionId!]:''}));await load();}
    setBusy(false);
  }
  async function upload(questionId:string,clarificationId:string|null,file:File){
    setBusy(true);setError('');
    try{
      if(file.size<1||file.size>20*1024*1024||!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type))
        throw new Error('PDF ou image de 20 Mo maximum.');
      const prepared=await prepareRfiDocument({question_id:questionId,clarification_id:clarificationId,
        original_name:file.name,mime_type:file.type,size_bytes:file.size});
      const sent=await supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(prepared.path,prepared.token,file,{contentType:file.type});
      if(sent.error)throw sent.error;
      await completeRfiDocument(prepared.document.id);await load();
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  async function download(id:string){
    try{const file=await downloadRfiDocument(id);window.open(file.url,'_blank','noopener,noreferrer');}
    catch(cause){setError((cause as Error).message);}
  }
  return <section className="mt-4 border-t border-black/10 pt-3 text-sm">
    <h4 className="font-semibold">Questions techniques de l’étude</h4>
    {demo&&<p className="mt-1 text-xs text-ink/75">Questions fictives : pièces jointes personnelles désactivées.</p>}
    {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
    <ul className="mt-2 space-y-3">{questions.map(question=>{
      const replies=answers.filter(answer=>answer.question_id===question.id);
      const files=attachments.filter(file=>file.question_id===question.id);
      return <li key={question.id} id={`engineering-question-${question.id}`} className="rounded-lg border border-black/10 p-3">
        <p><strong>{question.author_id===actor?'Votre question':'Question reçue'} :</strong> {question.body}</p>
        {replies.map(reply=><p key={reply.id} className="mt-2 pl-3"><strong>Réponse v{reply.version_no} :</strong> {reply.body}</p>)}
        {files.length>0&&<div className="mt-2 flex flex-wrap gap-2">{files.map(file=><button type="button" key={file.id} onClick={()=>void download(file.id)} className="underline">{file.original_name}</button>)}</div>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!demo&&question.author_id===actor&&<label className="cursor-pointer rounded-lg border px-2 py-1">Joindre un fichier<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(question.id,null,file);event.target.value='';}} /></label>}
          {!demo&&question.author_id!==actor&&replies.some(reply=>reply.author_id===actor)&&<label className="cursor-pointer rounded-lg border px-2 py-1">Joindre à la réponse<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={event=>{const file=event.target.files?.[0];const last=replies.filter(reply=>reply.author_id===actor).at(-1);if(file&&last)void upload(question.id,last.id,file);event.target.value='';}} /></label>}
        </div>
        {question.author_id!==actor&&<div className="mt-2 flex gap-2"><input aria-label="Réponse technique" value={responses[question.id]??''} onChange={event=>setResponses(value=>({...value,[question.id]:event.target.value}))} maxLength={4000} className="min-h-11 min-w-0 flex-1 rounded-field border border-deck-line px-2" /><button disabled={busy||!responses[question.id]?.trim()} onClick={()=>void command('answer',question.id,responses[question.id])} className="rounded-lg border px-3 disabled:opacity-50">Répondre</button></div>}
      </li>;
    })}</ul>
    <div className="mt-3 flex gap-2"><input aria-label="Nouvelle question technique" value={draft} onChange={event=>setDraft(event.target.value)} maxLength={4000} className="min-h-11 min-w-0 flex-1 rounded-field border border-deck-line px-2" placeholder="Votre question" /><button disabled={busy||!draft.trim()} onClick={()=>void command('ask',null,draft)} className="rounded-lg border px-3 disabled:opacity-50">Envoyer</button></div>
  </section>;
}
