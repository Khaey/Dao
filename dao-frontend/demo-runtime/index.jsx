import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Layout from '../app/app/layout';
import { router, usePathname, useSearchParams, setParams } from './router';
import { start } from './data';
import { startLanguage } from '../lib/i18n/start';

const pages = require.context('../app/app',true,/^\.\/(?!dao\/|engineering\/|execution\/)(?:.*\/)?page\.tsx$/);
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
  const route=routes.find(item=>item.pattern.test(path)) ?? routes.find(item=>item.key==='./page.tsx');
  const match=path.match(route.pattern);
  // Une route absente ne possède pas de paramètres de la page d’accueil.
  if(!match) return <Layout><main><p>Cette page de démonstration est indisponible.</p><button onClick={()=>router.replace('/app')}>Retour à l’accueil</button></main></Layout>;
  const params=Object.fromEntries(route.names.map((name,i)=>[name,match[i+1]]));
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
