'use client';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import SharedReviews from '../existing-team/SharedReviews';
import LotLifecycle from '../existing-team/LotLifecycle';
import { useState } from 'react';
import { DirectOffersPanel } from '../../../../../components/private-offers/DirectOffersPanel';
import { secondaryAction } from '../../_components/ProjectUi';
import NotebookJourneyGuide from '../../../../../components/project-tabs/NotebookJourneyGuide';
import WorkspaceHelp from '../../../../../components/project-tabs/WorkspaceHelp';

export default function SharedNotesPage(){
 const {id}=useParams<{id:string}>();
 const [revision,setRevision]=useState(0);
 return <section className="mx-auto max-w-5xl space-y-4">
  <Link className={secondaryAction} href="/app/projects">Mes chantiers</Link>
  <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold text-ink">Travaux et montants partagés</h1><WorkspaceHelp /></header>
  <NotebookJourneyGuide key={revision} projectId={id} role="contractor" onRefresh={()=>setRevision(v=>v+1)} />
  <div id="notebook-reviews" tabIndex={-1} className="scroll-mt-24"><SharedReviews projectId={id} revision={revision} onChanged={()=>setRevision(v=>v+1)}/></div>
  <div id="notebook-offers" tabIndex={-1} className="scroll-mt-24"><DirectOffersPanel projectId={id} revision={revision} onChanged={()=>setRevision(v=>v+1)}/></div>
  <LotLifecycle projectId={id} revision={revision}/>
  <Link className={secondaryAction} href={`/app/projects/${id}`}>Ouvrir le suivi du chantier</Link>
 </section>;
}
