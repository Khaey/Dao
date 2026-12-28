'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { visitPage } from '../lib/visit-page';

/** Compte une page ouverte, sans cookie ni identifiant. Un navigateur piloté (tests, robots) n'est pas compté. */
export default function VisitSignal() {
  const pathname = usePathname() ?? '/';
  useEffect(() => {
    const page = visitPage(pathname);
    if (page && !navigator.webdriver) navigator.sendBeacon?.('/api/public/visit', page);
  }, [pathname]);
  return null;
}
