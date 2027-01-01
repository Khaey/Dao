'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, DraftingCompass, HardHat, House, RotateCcw } from 'lucide-react';
import { PageHeader } from '../../components/ui';
import { chooseLanguage } from '../../lib/i18n/language';

const roles = [
  { id:'client', title:'Client', Icon:House, photo:'r1', action:'Suivez vos chantiers, comparez les offres reçues et gardez le budget sous contrôle.' },
  { id:'contractor', title:'Artisan', Icon:HardHat, photo:'chantier', action:'Répondez aux demandes, suivez vos offres et déclarez votre avancement.' },
  { id:'engineering', title:'Architecte', Icon:DraftingCompass, photo:'plans', action:'Consultez vos mandats, vos études, vos contrôles et les paiements de vos missions.' },
] as const;
type Role = typeof roles[number]['id'];

// An opaque document never inherits access to our cookies, local storage or API.
// Only the three public identities and a bounded synthetic state (entries typed during this visit) cross this boundary.
const escaped = (value:string) => value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
async function workspace(role:Role, state:string) {
  const origin = location.origin;
  let styles = [...document.styleSheets].map(sheet=>{
    try { return '<style>'+[...sheet.cssRules].map(rule=>rule.cssText).join('\n')+'</style>'; }
    catch { return ''; }
  }).join('');
  // Same Next font files as the connected layout, copied into the isolated origin.
  const fonts=new Set([...styles.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map(m=>m[1]));
  await Promise.all([...fonts].map(async src=>{
    const url=new URL(src,location.href);
    if(url.origin!==origin || !url.pathname.startsWith('/_next/static/media/')) return;
    const res=await fetch(url,{credentials:'omit'});
    if(!res.ok)return;
    const bytes=new Uint8Array(await res.arrayBuffer());
    let binary='';
    for(const byte of bytes) binary+=String.fromCharCode(byte);
    styles=styles.replaceAll(src,'data:font/woff2;base64,'+btoa(binary));
  }));
  return `<!doctype html><html lang="${document.documentElement.lang}" dir="${document.documentElement.dir || 'ltr'}" class="${document.documentElement.className}">
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${origin}/demo/runtime; style-src 'unsafe-inline' ${origin}/_next/; font-src data: ${origin}/_next/; img-src data: blob: ${origin}/simulateur/; connect-src 'none'; form-action 'none'; base-uri 'none'">
    ${styles}</head><body><div id="root" data-role="${role}" data-state="${escaped(state)}"></div>
    <script src="/demo/runtime"></script></body></html>`;
}

export default function Demo() {
  const [session, reset] = useState(0);
  const [doc, setDoc] = useState('');
  const generation=useRef(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const state = useRef('');
  function restart() {
    generation.current++;
    state.current='';
    setDoc('');
    reset(n=>n+1);
  }
  useEffect(()=>{
    const deadline = Date.now()+900000;
    const timer = setTimeout(restart,900000);
    const check = () => { if (Date.now()>=deadline) restart(); };
    function receive(event:MessageEvent) {
      if (!frame.current || event.source!==frame.current.contentWindow || event.origin!=='null') return;
      if (event.data==='demo-exit') { restart(); return; }
      if (event.data?.language==='fr' || event.data?.language==='ar') { chooseLanguage(event.data.language); return; }
      const next = event.data?.state;
      if (typeof next==='string' && next.length<100000) state.current=next;
    }
    window.addEventListener('message',receive);
    window.addEventListener('pageshow',check);
    document.addEventListener('visibilitychange',check);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      window.removeEventListener('pageshow',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[session]);
  return <div className="flex h-dvh flex-col bg-sand text-ink">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 bg-[#FFE7D8] px-3 py-1 text-xs font-semibold text-ink sm:px-6 sm:text-sm">
      <span className="flex min-h-9 items-center gap-2"><span className="h-2 w-2 rounded-full bg-vif"/><span className="sm:hidden">Démo</span><span className="hidden sm:inline">Mode démonstration</span></span>
      <button className="flex min-h-10 items-center gap-2" aria-label="Recommencer" onClick={restart}><RotateCcw size={14}/><span className="hidden sm:inline">Recommencer</span></button>
      {doc && <button className="min-h-10 underline underline-offset-4" aria-label="Changer de rôle" onClick={()=>setDoc('')}><span className="sm:hidden">Rôle</span><span className="hidden sm:inline">Changer de rôle</span></button>}
      <a className="inline-flex min-h-10 items-center underline underline-offset-4" href="/auth/register">Créer mon vrai projet</a>
    </div>
    {doc ? <iframe key={session} ref={frame} title="Application D.A.O." sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" srcDoc={doc} className="min-h-0 w-full flex-1 border-0"/> :
      <main className="mx-auto min-h-0 w-full max-w-5xl space-y-7 overflow-y-auto px-5 py-7">
        <a href="/" className="text-2xl font-bold">D.A.O<span className="text-vif">.</span></a>
        <PageHeader eyebrow="Plusieurs chantiers, offres et professionnels fictifs" title="Quel rôle voulez-vous essayer ?" description="Données fictives. Ce que vous saisissez reste visible en changeant de rôle. Aucun envoi réel. Réinitialisation après 15 minutes ou au rechargement." />
        <div className="grid gap-5 md:grid-cols-3">{roles.map(({id,title,Icon,photo,action})=>
          <button key={id} onClick={async()=>{const token=++generation.current;const html=await workspace(id,state.current);if(token===generation.current)setDoc(html);}} className="overflow-hidden rounded-panel border border-deck-line bg-deck-card text-left hover:border-teal">
            <img className="h-32 w-full object-cover md:h-48" src={'/simulateur/'+photo+'.webp'} alt=""/>
            <span className="block p-5"><span className="flex items-center gap-2 text-xl font-bold"><Icon className="text-teal" size={21}/>{title}<ArrowRight className="ml-auto text-teal" size={20}/></span>
            <span className="mt-2 block text-sm text-ink/75">{action}</span></span>
          </button>)}</div>
      </main>}
  </div>;
}
