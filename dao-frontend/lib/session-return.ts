// An expired session is not a permission refusal: send the person back to the login page with the reason and
// the page to come back to. Only in-app paths are accepted as return targets (no open redirect).
export function expiredSessionLoginUrl(path: string) {
  return `/auth/login?raison=session&retour=${encodeURIComponent(path)}`;
}

export function appReturnPath(search: string): string | null {
  const value = new URLSearchParams(search).get('retour');
  return value && /^\/app(\/|\?|$)/.test(value) && !value.includes('//') && !value.includes('\\') ? value : null;
}

export function redirectToLoginAfterExpiry() {
  window.location.replace(expiredSessionLoginUrl(window.location.pathname + window.location.search));
}

// « Se déconnecter » (menu or profile) is deliberate: the login page must not then claim the session expired.
let deliberateSignOut = false;
export function noteDeliberateSignOut() { deliberateSignOut = true; }
export function wasDeliberateSignOut() { return deliberateSignOut; }

// A public professional CTA can return only to that same, valid client profile.
// Keep the target narrow so authentication parameters cannot redirect to another app area.
const PROFESSIONAL_APP_PATH = /^\/app\/professionals\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function professionalSelectionReturn(search: string): string | null {
  const params = new URLSearchParams(search);
  const value = params.get('returnTo') ?? params.get('retour');
  return value && PROFESSIONAL_APP_PATH.test(value) ? value : null;
}
