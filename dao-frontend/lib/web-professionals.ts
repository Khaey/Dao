import { createWebProfessionalsApi } from '../../dao-backend/src/server/runtime';
import type { WebCard, WebPage } from './web-professional-types';

/** Lecture côté serveur, pour les moteurs de recherche. `undefined` : indisponible, le navigateur réessaie ; `null` : fiche absente ou retirée. */
async function read<T>(query: string): Promise<T | null | undefined> {
  try {
    const response = await createWebProfessionalsApi(async () => { throw new Error('photo'); })(new Request(`http://dao.local/api/public/professionals${query}`));
    return response.ok ? (await response.json()).data : response.status === 404 ? null : undefined;
  } catch { return undefined; }
}
export const readWebProfessionals = () => read<WebCard[]>('');
export const readWebProfessional = (id: string) => read<WebPage>(`?id=${encodeURIComponent(id)}`);
