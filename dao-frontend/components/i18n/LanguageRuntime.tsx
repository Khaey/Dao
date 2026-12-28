'use client';

import { useEffect } from 'react';
import { restoreLanguage } from '../../lib/i18n/language';
import { startLanguage } from '../../lib/i18n/start';

export default function LanguageRuntime() {
  useEffect(() => {
    restoreLanguage();
    let stop: (() => void) | undefined;
    let active = true;
    void startLanguage().then(end => { if (active) stop = end; else end(); });
    return () => { active = false; stop?.(); };
  }, []);
  return null;
}
