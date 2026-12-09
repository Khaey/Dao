'use client';

import { useEffect, useRef, useState } from 'react';
import { projectApi } from '../../lib/collaboration';
import { clearPendingSimulation, readPendingSimulation } from './storage';

/**
 * Reprise d'une simulation après inscription ou connexion (#601) : la simulation
 * gardée dans le navigateur devient un brouillon de l'assistant BTP, puis le
 * Client est conduit vers ce brouillon pour le compléter et créer son chantier.
 */
export default function SimulationResume() {
  const [state, setState] = useState<'idle' | 'working' | 'error'>('idle');
  const [error, setError] = useState('');
  const started = useRef(false);

  async function resume() {
    const pending = readPendingSimulation();
    if (!pending) return;
    setState('working'); setError('');
    try {
      await projectApi('/api/simulator/claim', pending.reference ? { reference: pending.reference } : { answers: pending.answers });
      clearPendingSimulation();
      window.location.replace('/app/projects/new/assistant');
    } catch (failure: any) {
      setError(failure?.message || 'La simulation n’a pas pu être reprise.');
      setState('error');
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void resume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === 'working') return <p role="status" className="mb-4 rounded-card border border-teal/30 bg-teal/5 px-4 py-3 text-sm font-semibold text-teal">Reprise de votre simulation en brouillon de chantier…</p>;
  if (state === 'error') return <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-clay/40 bg-clay/5 px-4 py-3 text-sm">
    <span className="flex-1"><b>Votre simulation n’a pas pu être reprise.</b> {error}</span>
    <button onClick={() => void resume()} className="rounded-control bg-teal px-3 py-2 font-semibold text-white">Réessayer</button>
    <button onClick={() => { clearPendingSimulation(); setState('idle'); }} className="rounded-control px-3 py-2 font-semibold text-ink/70 hover:bg-ink/5">Ignorer</button>
  </div>;
  return null;
}
