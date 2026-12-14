import RoleNav from './RoleNav';
import ErrorJump from './ErrorJump';
import TopBar from './TopBar';
import SimulationResume from '../../components/simulator/SimulationResume';
import { DecisionNavigationProvider } from '../../components/project-tabs/decision-navigation';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <DecisionNavigationProvider><div className="min-h-screen bg-sand"><div className="flex min-h-screen"><RoleNav /><div data-app-content className="min-w-0 flex-1 pt-16 lg:pt-0"><TopBar /><main className="relative mx-auto w-full max-w-[1500px] [&_.grid>*]:min-w-0 px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pb-24 lg:pt-2.5"><ErrorJump /><SimulationResume />{children}</main></div></div></div></DecisionNavigationProvider>;
}
