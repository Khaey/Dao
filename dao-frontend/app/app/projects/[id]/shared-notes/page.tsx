'use client';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import SharedReviews from '../existing-team/SharedReviews';
import LotLifecycle from '../existing-team/LotLifecycle';
import { useState } from 'react';
import { DirectOffersPanel } from '../../../../../components/private-offers/DirectOffersPanel';
import { secondaryAction } from '../../_components/ProjectUi';

export default function SharedNotesPage(){
 const {id}=useParams<{id:string}>();
 const [revision,setRevision]=useState(0);
 return <section className="mx-auto max-w-5xl space-y-4">
  <Link className={secondaryAction} href="/app/projects">Mes chantiers</Link>
  <h1 className="text-2xl font-bold text-ink">Travaux et montants partagés</h1>
  <SharedReviews projectId={id}/>
  <DirectOffersPanel projectId={id} onChanged={()=>setRevision(v=>v+1)}/>
  <LotLifecycle projectId={id} revision={revision}/>
  <Link className={secondaryAction} href={`/app/projects/${id}`}>Ouvrir le suivi du chantier</Link>
 </section>;
}
