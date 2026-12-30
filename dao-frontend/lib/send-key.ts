/** Clé d'un envoi : la même tant que le même contenu n'est pas confirmé, pour qu'un nouvel essai après une réponse perdue ne crée pas de doublon. */
export function createSendKey() {
  let content = '';
  let key = '';
  return {
    for(next: string) {
      if (!key || next !== content) { content = next; key = crypto.randomUUID(); }
      return key;
    },
    done() { key = ''; },
  };
}
