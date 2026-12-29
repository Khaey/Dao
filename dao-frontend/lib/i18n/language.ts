export type Language = 'fr' | 'ar';
export const LANGUAGE_KEY = 'dao:langue';
/** Émis juste avant le rechargement : voir `keep-input.ts`. */
export const LANGUAGE_CHANGE = 'dao:changement-langue';
export const ARABIC = 'ar-TN';

/**
 * Exécuté avant le premier affichage : pose la langue et le sens de lecture, et masque la page le temps de la traduire.
 * L'attente est bornée : si le dictionnaire ne se charge pas, la page s'affiche en français.
 */
export const languageBoot = `try{if(localStorage.getItem('${LANGUAGE_KEY}')==='ar'){var h=document.documentElement;h.lang='${ARABIC}';h.dir='rtl';h.setAttribute('data-langue','attente');setTimeout(function(){h.removeAttribute('data-langue')},4000)}}catch(e){}`;

/** React reconstruit parfois toute la page au démarrage et remet `<html lang="fr">` : la langue choisie est alors reposée. */
export function restoreLanguage() {
  try { if (localStorage.getItem(LANGUAGE_KEY) !== 'ar') return; } catch { return; }
  document.documentElement.lang = ARABIC; document.documentElement.dir = 'rtl';
}
export function currentLanguage(): Language {
  return typeof document !== 'undefined' && document.documentElement.lang === ARABIC ? 'ar' : 'fr';
}
/** Changer de langue recharge la page : l'écran entier repart d'un état propre. */
export function chooseLanguage(language: Language) {
  try { localStorage.setItem(LANGUAGE_KEY, language); } catch {
    // Démonstration isolée : elle n'a pas accès au stockage, la page qui l'accueille change la langue.
    if (window.parent !== window) window.parent.postMessage({ language }, '*');
    return;
  }
  window.dispatchEvent(new Event(LANGUAGE_CHANGE));
  window.location.reload();
}
