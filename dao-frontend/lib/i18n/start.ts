import { currentLanguage } from './language';

/** Charge le dictionnaire et traduit la page. Sans effet, et sans téléchargement, quand la langue est le français. */
export async function startLanguage() {
  if (currentLanguage() !== 'ar') return () => undefined;
  const root = document.documentElement;
  try {
    const [{ createTranslator }, { translatePage }, dictionary, directDictionary] = await Promise.all([import('./translate'), import('./dom'), import('./ar-tn.json'), import('./direct-offers-ar.json')]);
    const translate = createTranslator({ ...dictionary.default, ...directDictionary.default } as Record<string, string>);
    const stop = translatePage(document, translate);
    const { confirm, alert } = window;
    window.confirm = message => confirm.call(window, translate(String(message ?? '')) ?? message);
    window.alert = message => alert.call(window, translate(String(message ?? '')) ?? message);
    return () => { stop(); window.confirm = confirm; window.alert = alert; };
  } catch {
    // Dictionnaire indisponible : la page reste utilisable en français.
    root.lang = 'fr'; root.dir = 'ltr';
    return () => undefined;
  } finally {
    root.removeAttribute('data-langue');
  }
}
