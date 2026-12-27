// Dernier secours, écrit dans la page elle-même : il marche quand les fichiers de l'application manquent.
// Cas réel : une page ouverte avant une mise en ligne demande des fichiers disparus. Elle restait blanche ou figée,
// ou montrait le message anglais de Next.js, car nos pages d'erreur sont dans ces mêmes fichiers.
export const RECOVERY_KEY = 'dao:relance';

/** Même texte et même dessin que `ErrorCard`, sans feuille de style ni composant : eux aussi peuvent manquer. */
const screen = `<main data-testid="page-recovery" style="min-height:100vh;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:32px 20px;font-family:var(--font-outfit),var(--font-arabic),system-ui,sans-serif;color:#101b1a"><div style="box-sizing:border-box;width:100%;max-width:448px;padding:20px;border:1px solid #e7ded2;border-radius:12px;background:#fbf8f4"><p translate="no" style="margin:0;font-size:14px;line-height:20px;font-weight:600;color:#b84e0b">D.A.O</p><h1 style="margin:8px 0 0;font-size:30px;line-height:36px;font-weight:700;letter-spacing:-.025em">#0</h1><p role="alert" style="margin:16px 0 0;font-size:14px;line-height:1.625;opacity:.7">#1</p><div style="margin-top:24px;display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px"><button type="button" onclick="location.reload()" style="min-height:44px;padding:10px 20px;border:0;border-radius:6px;background:#b84e0b;color:#fff;font:inherit;font-size:14px;font-weight:600;cursor:pointer">#2</button><a href="/" style="font-size:14px;font-weight:600;color:#b84e0b;text-decoration:none">#3</a></div></div></main>`;
const texts = {
  fr: ['Cet écran n’a pas pu s’afficher', 'Une erreur est survenue. Réessayez. Si elle revient, rechargez la page ou revenez en arrière.', 'Réessayer', 'Retour à l’accueil'],
  ar: ['الشاشة هاذي ما نجّمتش تظهر', 'صار مشكل. عاود جرّب. كان عاود، عاود حلّ الصفحة ولا ارجع لتالي.', 'عاود جرّب', 'ارجع للرئيسية'],
};
const inline = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

/**
 * Script posé avant tout autre. `daoReload()` recharge une seule fois par version de l'application (nom de son premier
 * fichier) et répond `false` si c'est déjà fait, hors connexion ou sans stockage : jamais de boucle.
 * Le message brut n'est reconnu que s'il remplace toute la page de Next.js, jamais dans un contenu de D.A.O.
 * Un fichier manquant ne recharge pas une page déjà utilisable : la saisie en cours serait perdue.
 */
export const recoveryBoot = `(function(){
var k='${RECOVERY_KEY}',done=false,screen=${inline(screen)},texts=${inline(texts)};
window.daoReload=function(){try{
var f=document.querySelector('script[src*="/webpack-"],link[href*="/webpack-"]'),v=f?(f.src||f.href).split('/').pop():'inconnue',seen=(sessionStorage.getItem(k)||'').split(' ');
if(navigator.onLine===false||seen.indexOf(v)>=0)return false;
sessionStorage.setItem(k,seen.concat(v).slice(-9).join(' '));if((sessionStorage.getItem(k)||'').indexOf(v)<0)return false;
location.reload();return true}catch(e){return false}};
function recover(){if(done)return;done=true;if(!window.daoReload())show()}
function show(){if(!document.body){document.addEventListener('DOMContentLoaded',show);return}
var h=document.documentElement,t=texts[h.lang==='ar-TN'?'ar':'fr'];h.removeAttribute('data-langue');document.body.innerHTML=screen.replace(/#(\\d)/g,function(m,i){return t[i]})}
function raw(){var h=document.documentElement;return Boolean(h&&h.id==='__next_error__'&&document.body&&/^\\s*Application error:/.test(document.body.textContent))}
function broken(){return !document.body||!document.body.innerText.trim()||raw()}
addEventListener('error',function(e){var t=e.target;if(!t||t.tagName!=='SCRIPT'||!/\\/_next\\/static\\//.test(t.src)||navigator.onLine===false)return;
if(window.next&&window.next.router)setTimeout(function(){if(broken())recover()},1000);else recover()},true);
function check(){if(raw())recover()}
var o=new MutationObserver(check);o.observe(document,{childList:true});o.observe(document.documentElement,{attributes:true,attributeFilter:['id']});
})();`;

/** Un fichier de l'application n'a pas pu être chargé, le plus souvent après une mise en ligne. */
export const isMissingFile = (error: Error) => error.name === 'ChunkLoadError' || /Loading (CSS )?chunk .+ failed/i.test(error.message);

declare global { interface Window { daoReload?: () => boolean } }
