'use client';

import { useEffect, useState } from 'react';
import { chooseLanguage, currentLanguage, type Language } from '../../lib/i18n/language';

/** Lien discret : affiche l'autre langue, écrite dans cette langue. `compact` : « FR » / « ع » sur téléphone. */
export default function LanguageSwitch({ className = '', compact = false, icon }: { className?: string; compact?: boolean; icon?: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>('fr');
  useEffect(() => setLanguage(currentLanguage()), []);
  const target = language === 'ar' ? { id: 'fr' as const, code: 'fr', label: 'Français', short: 'FR' } : { id: 'ar' as const, code: 'ar-TN', label: 'تونسي', short: 'ع' };
  return <button type="button" lang={target.code} translate="no" aria-label={target.id === 'ar' ? 'تونسي — afficher en arabe tunisien' : 'Français'} onClick={() => chooseLanguage(target.id)} className={`whitespace-nowrap ${className}`}>
    {icon}{compact ? <><span className="sm:hidden">{target.short}</span><span className="hidden sm:inline">{target.label}</span></> : target.label}
  </button>;
}
