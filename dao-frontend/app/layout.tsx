import './globals.css';
import { Fragment } from 'react';
import { Outfit } from 'next/font/google';
import localFont from 'next/font/local';
import LanguageRuntime from '../components/i18n/LanguageRuntime';
import { languageBoot } from '../lib/i18n/language';
import { recoveryBoot } from '../lib/page-recovery';
import AssistantWidget from '../components/assistant/AssistantWidget';
import VisitSignal from '../components/VisitSignal';
export const metadata={title:'D.A.O — Transparence, précision, confiance',appleWebApp:{capable:true,title:'D.A.O.',statusBarStyle:'default' as const}};
export const viewport={themeColor:'#f2ece4'};
// Outfit (police géométrique du deck, #612), servie par l'application elle-même ; chiffres tabulaires dans globals.css.
const outfit=Outfit({subsets:['latin','latin-ext'],display:'swap',variable:'--font-outfit'});
// Lettres arabes de la version tunisienne, au dessin proche d'Outfit ; téléchargées seulement si la page en affiche.
const arabic=localFont({src:'./fonts/readex-pro-arabic-wght-normal.woff2',weight:'160 700',display:'swap',preload:false,adjustFontFallback:false,variable:'--font-arabic',
  declarations:[{prop:'unicode-range',value:'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF'}]});
// En-tête mobile Client/Artisan supposé dès l'ouverture, avant que le rôle soit connu (RoleNav confirme) : sinon le bandeau remonte de 17 px sous les yeux.
const chromeBoot=`if(/^\\/app(?!\\/dao)/.test(location.pathname))document.documentElement.dataset.chrome='tabbar';`;
// Fragment à clé : voir app/app/layout.tsx (#993).
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="fr" className={`${outfit.variable} ${arabic.variable}`} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:recoveryBoot+languageBoot+chromeBoot}} /></head><body><LanguageRuntime /><VisitSignal /><Fragment key="page">{children}</Fragment><AssistantWidget /></body></html>}
