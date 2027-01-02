import React, { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const trail = ['/app'];
let index = 0;
let current = new URL('/app', location.href.startsWith('http') ? location.href : 'https://demo.invalid');
let params: Record<string,string> = {};
let revision = 0;
Object.assign(window,{__demoSearch:current.search,__demoHash:current.hash});
export function setParams(value:Record<string,string>) { params = value; }
function update() {
  current = new URL(trail[index],current);
  Object.assign(window,{__demoSearch:current.search,__demoHash:current.hash});
  revision++;
  listeners.forEach(fn=>fn());
  window.scrollTo(0,0);
}
function visit(href:string, replace=false) {
  const url = new URL(href,current);
  if(url.origin !== current.origin || !/^\/app(\/|$)/.test(url.pathname)) {
    if(url.pathname.startsWith('/auth/')) parent.postMessage('demo-exit','*');
    return;
  }
  if(!replace) trail.splice(++index);
  trail[index] = url.pathname + url.search + url.hash;
  update();
}
export const router = {
  push:(url:string)=>visit(url), replace:(url:string)=>visit(url,true),
  back:()=>{if(index>0){index--;update();}}, forward:()=>{if(index+1<trail.length){index++;update();}},
  refresh:update, prefetch:()=>Promise.resolve(),
};
const subscribe = (fn:()=>void) => {listeners.add(fn);return ()=>{listeners.delete(fn);};};
export const useRevision = () => useSyncExternalStore(subscribe,()=>revision);
export const useRouter = () => router;
export function usePathname(){useRevision(); return current.pathname;}
export function useParams(){useRevision(); return params;}
export function useSearchParams(){useRevision(); return current.searchParams;}
export function redirect(url:string){queueMicrotask(()=>router.replace(url));}
export default function Link({href,children,onClick,replace,scroll,prefetch,...rest}:React.AnchorHTMLAttributes<HTMLAnchorElement> & {replace?:boolean;scroll?:boolean;prefetch?:boolean}) {
  return <a {...rest} href={href} onClick={event=>{
    onClick?.(event);
    if(event.defaultPrevented) return;
    event.preventDefault();
    if(href)visit(href,replace);
  }}>{children}</a>;
}
