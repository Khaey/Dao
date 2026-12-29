import { useEffect, useState } from 'react';
import { supabaseBrowser } from './supabase-browser';

/** Ce que l'Admin laisse ouvert (Paramètres). Une lecture impossible n'enlève rien à l'écran : la base refuse elle-même ce qui est fermé. */
export type OpenServices = { engineering: boolean; reviews: boolean };
export function useOpenServices(): OpenServices {
  const [open, setOpen] = useState<OpenServices>({ engineering: true, reviews: true });
  useEffect(() => { let live = true;
    void supabaseBrowser().rpc('open_services_v1').then(({ data }) => { const now = data as Partial<OpenServices> | null; if (live && now) setOpen({ engineering: now.engineering !== false, reviews: now.reviews !== false }); }, () => undefined);
    return () => { live = false; };
  }, []);
  return open;
}
