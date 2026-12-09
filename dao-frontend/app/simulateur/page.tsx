import type { Metadata } from 'next';
import Simulator from '../../components/simulator/Simulator';

export const metadata: Metadata = {
  title: 'Simuler mon projet — D.A.O',
  description: 'Simulation gratuite et sans compte : lots, coût indicatif, complexité, durée et points à vérifier pour votre projet de construction ou de rénovation en Tunisie.',
};

export default function Page() {
  return <Simulator />;
}
