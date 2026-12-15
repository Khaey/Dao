import RoleNav from './RoleNav';
import ErrorJump from './ErrorJump';
import TopBar from './TopBar';
import SimulationResume from '../../components/simulator/SimulationResume';
import { DecisionNavigationProvider } from '../../components/project-tabs/decision-navigation';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <DecisionNavigationProvider><div className="min-h-screen bg-sand bg-[linear-gradient(rgba(20,33,31,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(20,33,31,.035)_1px,transparent_1px)] bg-[size:48px_48px]"><div className="flex min-h-screen"><RoleNav /><div data-app-content className="relative min-w-0 flex-1 overflow-x-clip pt-16 lg:pt-0"><span aria-hidden="true" className="pointer-events-none absolute -right-[60px] top-0 z-[9] hidden h-[340px] w-[340px] rounded-full border border-[#D9731F]/60 lg:block" /><TopBar /><main className="relative mx-auto w-full max-w-[1500px] [&_.grid>*]:min-w-0 px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pb-24 lg:pt-2.5"><ErrorJump /><SimulationResume />{children}</main></div></div></div></DecisionNavigationProvider>;
}
