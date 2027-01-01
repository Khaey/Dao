import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Layout from '../app/app/layout';
import { Card, ToolButton } from '../components/ui';
import { router, usePathname, useSearchParams, setParams } from './router';
import { start } from './data';
import { engineeringRoute } from './engineering';
import { matchRoute } from './match-route.cjs';
import { startLanguage } from '../lib/i18n/start';

const pages = require.context('../app/app',true,/^\.\/(?!dao\/|engineering\/(?!mandates\/page\.tsx$|controls\/page\.tsx$|studies\/page\.tsx$|offers\/page\.tsx$|payments\/page\.tsx$|qualifications\/page\.tsx$)|execution\/)(?:.*\/)?page\.tsx$/);
const routes = pages.keys().map(key=>{
  const names=[];
  const path='/app'+key.slice(1,-9).replace(/\[([^\]]+)\]/g,(_,name)=>{names.push(name);return '([^/]+)';});
  return {key,names,pattern:new RegExp('^'+path+'/?$')};
}).sort((a,b)=>a.names.length-b.names.length);
// Une page serveur asynchrone est résolue avant d'être affichée : il n'y a pas de serveur dans la démonstration.
function ServerPage({page,params}){
  const [content,show]=useState(null);
  useEffect(()=>{let live=true;void page({params:Promise.resolve(params)}).then(value=>{if(live)show(value);});return()=>{live=false;};},[]);
  return content;
}
function Application(){
  const path=usePathname();
  const search=useSearchParams();
  const resolved=matchRoute(routes,path);
  if(!resolved || !engineeringRoute(path,document.getElementById('root')?.dataset.role==='engineering')) {
    const arabic=document.documentElement.lang.startsWith('ar');
    return <main data-app-content className="min-h-screen bg-sand p-4 text-ink sm:p-8"><Card className="space-y-3 p-4"><p role="status">{arabic?'الصفحة هاذي موش متوفّرة في الديمو.':'Cette page de démonstration est indisponible.'}</p><ToolButton onClick={()=>router.replace('/app')}>{arabic?'ارجع للاستقبال':'Retour à l’accueil'}</ToolButton></Card></main>;
  }
  const {route,params}=resolved;
  setParams(params);
  const Page=pages(route.key).default;
  if(Page.constructor.name==='AsyncFunction')return <Layout><ServerPage key={path} page={Page} params={params}/></Layout>;
  return <Layout><Page key={path} params={params} searchParams={Object.fromEntries(search)}/></Layout>;
}
if(window.parent!==window && window.origin==='null'){
  document.addEventListener('click',event=>{
    const a=event.target.closest?.('a');
    if(!a || event.defaultPrevented) return;
    event.preventDefault();
    const href=a.getAttribute('href');
    if(href?.startsWith('/app'))router.push(href);
  });
  document.addEventListener('submit',event=>event.preventDefault());
  start();
  createRoot(document.getElementById('root')).render(<Application/>);
  void startLanguage();
}
