import './globals.css';
import { Outfit } from 'next/font/google';
import AssistantWidget from '../components/assistant/AssistantWidget';
export const metadata={title:'D.A.O — Transparence, précision, confiance'};
// Outfit (police géométrique du deck, #612), servie par l'application elle-même ; chiffres tabulaires dans globals.css.
const outfit=Outfit({subsets:['latin','latin-ext'],display:'swap',variable:'--font-outfit'});
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="fr" className={outfit.variable}><body>{children}<AssistantWidget /></body></html>}
