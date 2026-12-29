import { Fragment } from 'react';
import RoleNav from './RoleNav';
import ErrorJump from './ErrorJump';
import TopBar from './TopBar';
import PhoneRuntime from '../../components/site-photos/PhoneRuntime';
import AlertOffer from '../../components/site-photos/AlertOffer';
import SimulationResume from '../../components/simulator/SimulationResume';
import { DecisionNavigationProvider } from '../../components/project-tabs/decision-navigation';

// La clé garde ce Fragment jusqu'au navigateur : si la page arrive pendant la reprise du HTML, React 19.2 rejoue le
// parent direct ; rejouer <main> lui fait perdre sa place et reconstruire tout l'écran (erreur 418, #993).
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <DecisionNavigationProvider><div className="min-h-screen bg-sand bg-[linear-gradient(rgba(20,33,31,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(20,33,31,.035)_1px,transparent_1px)] bg-[size:48px_48px]"><div className="flex min-h-screen"><RoleNav /><div data-app-content className="relative min-w-0 flex-1 overflow-x-clip pt-16 lg:pt-0"><TopBar /><main className="relative mx-auto w-full max-w-[1500px] [&_.grid>*]:min-w-0 px-4 pb-24 pt-3 sm:px-6 lg:px-10 lg:pb-24 lg:pt-2.5"><ErrorJump /><SimulationResume /><PhoneRuntime /><AlertOffer /><Fragment key="page">{children}</Fragment></main></div></div></div></DecisionNavigationProvider>;
}
