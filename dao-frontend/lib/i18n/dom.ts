import type { Translate } from './translate';

const ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt', 'aria-description', 'aria-valuetext'];
const SKIPPED = 'script,style,textarea,code,[translate="no"],[contenteditable="true"]';

/**
 * Traduit la page affichée et la garde traduite quand React la met à jour.
 * Seul le contenu des nœuds de texte change : aucun nœud n'est créé, déplacé ou supprimé, React garde donc la main.
 * Les valeurs saisies, les textes marqués `translate="no"` et les données inconnues du dictionnaire ne changent pas.
 */
export function translatePage(document: Document, translate: Translate) {
  const sources = new WeakMap<Text, { source: string; shown: string }>();
  const attributes = new WeakMap<Element, Map<string, { source: string; shown: string }>>();

  function source(node: Text) {
    const known = sources.get(node);
    if (known && known.shown === node.data) return known.source;
    return node.data;
  }
  function write(node: Text, original: string, shown: string) {
    sources.set(node, { source: original, shown });
    if (node.data !== shown) node.data = shown;
  }
  /** React découpe « 6 lots » en plusieurs nœuds voisins : la phrase entière est traduite d'un seul tenant. */
  function group(parent: Element) {
    let run: Text[] = [];
    const flush = (next: Node | null) => {
      if (run.length) {
        const originals = run.map(source);
        const whole = originals.join('');
        const shown = translate(whole);
        if (shown === null) run.forEach((node, index) => write(node, originals[index], originals[index]));
        else {
          if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.setAttribute('value', whole.trim());
          // Une lettre arabe se lierait au premier mot de la balise suivante : ce caractère invisible les sépare.
          const separated = next && /[\u0621-\u064a\u0651]$/.test(shown) ? `${shown}\u200c` : shown;
          run.forEach((node, index) => write(node, originals[index], index === 0 ? separated : ''));
        }
      }
      run = [];
    };
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) run.push(child as Text);
      else if (child.nodeType !== 8) flush(child);
    }
    flush(null);
  }
  function attribute(element: Element, name: string) {
    const value = element.getAttribute(name);
    if (!value) return;
    let known = attributes.get(element);
    if (!known) attributes.set(element, known = new Map());
    if (known.get(name)?.shown === value) return;
    const shown = translate(value);
    if (shown === null) { known.delete(name); return; }
    known.set(name, { source: value, shown });
    element.setAttribute(name, shown);
  }
  /** Un nom en lettres latines trop long se coupe à la fin (« Appartement… »), pas au début. */
  function latin(element: Element) {
    if (!element.classList.contains('truncate') || element.firstElementChild) return;
    const text = element.textContent ?? '';
    const wanted = /[A-Za-zÀ-ÿ]/.test(text) && !/[\u0600-\u06ff]/.test(text);
    if (wanted !== (element.getAttribute('data-latin') === '')) element.toggleAttribute('data-latin', wanted);
  }
  function visit(root: Element) {
    if (root.closest(SKIPPED) && !root.matches('textarea')) return;
    const elements = [root, ...root.querySelectorAll('*')];
    for (const element of elements) {
      for (const name of ATTRIBUTES) if (element.hasAttribute(name)) attribute(element, name);
      if (!element.closest(SKIPPED)) group(element);
      latin(element);
    }
  }

  visit(document.body);
  const title = document.querySelector('title');
  if (title) group(title);
  const observer = new MutationObserver(records => {
    const parents = new Set<Element>();
    for (const record of records) {
      if (record.type === 'attributes') { attribute(record.target as Element, record.attributeName!); continue; }
      if (record.type === 'characterData') {
        const node = record.target as Text;
        if (sources.get(node)?.shown !== node.data && node.parentElement) parents.add(node.parentElement);
        continue;
      }
      parents.add(record.target as Element);
      record.addedNodes.forEach(node => { if (node.nodeType === 1 && node.isConnected) visit(node as Element); });
    }
    parents.forEach(parent => { if (parent.isConnected && parent.nodeType === 1 && !parent.closest(SKIPPED)) group(parent); });
  });
  const options = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRIBUTES };
  observer.observe(document.body, options);
  if (title) observer.observe(document.head, { childList: true, characterData: true, subtree: true });
  return () => observer.disconnect();
}
