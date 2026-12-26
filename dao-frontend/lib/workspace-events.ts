/** Espace Client ou Artisan changé : l'accueil déjà affiché se recharge, car revenir sur /app ne le remonte pas (#915). */
export const WORKSPACE_CHANGED_EVENT = 'dao:workspace-changed';
export const announceWorkspaceChange = () => window.dispatchEvent(new Event(WORKSPACE_CHANGED_EVENT));
