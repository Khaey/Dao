'use client';
import { readBackoffice } from '../../../../../lib/backoffice';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { Card, Input } from '../../../../../components/ui';
import { StaffButton as Button, StaffHeader } from '../../../../../components/backoffice/PageChrome';

const DEADLINE_MESSAGE = 'La date limite des offres doit être postérieure à la date de publication. Choisissez une date future ou laissez ce champ vide.';

function deadlineIsInvalid(value: string): boolean {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return !Number.isFinite(timestamp) || timestamp <= Date.now();
}

function NewPublication() {
  const params = useSearchParams();
  const router = useRouter();
  const projectId = params.get('project_id') || '';
  const [rows, setRows] = useState<any[]>([]);
  const [contractors, setContractors] = useState<any[]>([]);
  const [visibility, setVisibility] = useState('public');
  const [selected, setSelected] = useState<string[]>([]);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [deadline, setDeadline] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const invalidDeadline = deadlineIsInvalid(deadline);

  useEffect(() => {
    if (!projectId) return;
    void (async () => {
      const scope=await readBackoffice('project',{project_id:projectId}).catch(()=>null);
      if(!scope?.rows.can_manage||scope.rows.version?.status!=='approved'){setError('La dernière version doit être approuvée et affectée à votre revue.');return;}
      const supabase = supabaseBrowser();
      const [projectVersionResult, requestResult, contractorResult, eligibleResult] = await Promise.all([
        supabase.from('project_versions').select('id,status').eq('project_id', projectId).order('version_no', { ascending: false }).limit(1),
        supabase.from('project_requests').select('id,contractor_member_id').eq('project_id', projectId).eq('status', 'open'),
        supabase.from('contractor_profiles').select('id,business_name,public_trade_name,contractor_type,verification_status').eq('verification_status', 'verified').order('business_name'),
        supabase.rpc('publication_eligible_request_ids_1114',{p_project_id:projectId}),
      ]);
      const approvedVersion = projectVersionResult.data?.[0];
      if (projectVersionResult.error || requestResult.error || eligibleResult.error || !approvedVersion) {
        setRows([]); setSelected([]); setContractors(contractorResult.data ?? []); setError('Impossible de charger les lots de la version approuvée.');
        return;
      }
      const { data: links, error: linksError } = await supabase.from('project_version_requests').select('request_version_id').eq('project_version_id', approvedVersion.id);
      const requestVersionIds = [...new Set((links ?? []).map(link => link.request_version_id))];
      const { data: snapshots, error: snapshotsError } = requestVersionIds.length
        ? await supabase.from('project_request_versions').select('id,request_id,title,scope,trade_id,version_no').in('id', requestVersionIds)
        : { data: [], error: null };
      if (linksError || snapshotsError) {
        setRows([]); setSelected([]); setContractors(contractorResult.data ?? []); setError('Impossible de charger les lots de la version approuvée.');
        return;
      }
      const activeRequestIds = new Set<string>(eligibleResult.data ?? []);
      const live=await supabase.from('publications').select('id').eq('project_id',projectId).in('status',['published','suspended']);
      const liveLots=live.data?.length?await supabase.from('publication_requests').select('id,request_version_id').in('publication_id',live.data.map(p=>p.id)):{data:[],error:null};
      const withdrawn=liveLots.data?.length?await supabase.from('publication_lot_withdrawals').select('publication_request_id').in('publication_request_id',liveLots.data.map(p=>p.id)):{data:[],error:null};
      const removed=new Set(withdrawn.data?.map(w=>w.publication_request_id));
      const liveSnapshots=liveLots.data?.filter(p=>!removed.has(p.id)).map(p=>p.request_version_id)||[];
      const liveRequests=liveSnapshots.length?await supabase.from('project_request_versions').select('request_id').in('id',liveSnapshots):{data:[],error:null};
      if(live.error||liveLots.error||withdrawn.error||liveRequests.error){setError('Publications actives indisponibles.');return;}
      const alreadyPublished=new Set(liveRequests.data?.map(r=>r.request_id));
      const lots = (snapshots ?? []).filter(snapshot => activeRequestIds.has(snapshot.request_id)&&!alreadyPublished.has(snapshot.request_id)).map(snapshot => ({ ...snapshot, id: snapshot.request_id }));
      setRows(lots); setSelected(lots.filter(item => !(requestResult.data ?? []).find(request => request.id === item.id)?.contractor_member_id).map(item => item.id)); setContractors(contractorResult.data ?? []);
    })();
  }, [projectId]);

  async function submit() {
    // Re-check at click time: an initially valid deadline can expire while this page is open.
    if (deadlineIsInvalid(deadline)) {
      setDeadlineTouched(true);
      setError(DEADLINE_MESSAGE);
      return;
    }
    if (saving) return;
    setSaving(true); setError('');
    const { data } = await supabaseBrowser().auth.getSession();
    if (!data.session) { setError('Session expirée.'); setSaving(false); return; }
    const response = await fetch('/api/publications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
      body: JSON.stringify({ project_id: projectId, visibility, request_ids: selected, contractor_ids: visibility === 'public' ? null : recipients, submission_deadline: deadline ? new Date(deadline).toISOString() : null }),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error || 'Publication refusée.');
    else router.push('/app/publications/' + body.data.id);
    setSaving(false);
  }

  return <section className="mx-auto max-w-5xl space-y-5">
    <StaffHeader group="Dossiers" parents={[{ href: '/app/dao/publications', label: 'Publications' }]} title="Revoir et publier" description="Choisissez les lots et les professionnels qui pourront répondre." />
    <Card><label className="block text-sm font-semibold">Visibilité<select aria-label="Visibilité" className="mt-2 w-full rounded-xl border border-black/10 bg-white p-3" value={visibility} onChange={event => setVisibility(event.target.value)}><option value="public">Public — tous les artisans compatibles</option><option value="targeted">Ciblée — professionnels sélectionnés</option><option value="invite_only">DAO sur invitation — accès privé</option></select></label><label className="mt-4 block text-sm font-semibold">Date limite des offres (optionnelle)<Input type="datetime-local" value={deadline} aria-invalid={deadlineTouched && invalidDeadline} aria-describedby="publication-deadline-help" onChange={event => { setDeadline(event.target.value); setDeadlineTouched(true); setError(''); }} /></label><p id="publication-deadline-help" className={deadlineTouched && invalidDeadline ? 'mt-2 text-sm text-red-700' : 'mt-2 text-xs text-black/55'}>{deadlineTouched && invalidDeadline ? DEADLINE_MESSAGE : 'Facultative. La date limite doit être dans le futur.'}</p><div className="mt-6 space-y-2"><p className="text-sm font-semibold">Lots publiés</p>{rows.length === 0 && <p className="text-sm text-black/50">Aucun lot ouvert lié à la version approuvée.</p>}{rows.map((row, index) => <label key={row.id} className="flex items-start gap-3 rounded-field border border-deck-line p-3 text-sm transition hover:bg-sand has-[:checked]:border-vif has-[:checked]:bg-deck-open"><input className="mt-1 accent-vif" type="checkbox" checked={selected.includes(row.id)} onChange={event => setSelected(value => event.target.checked ? [...value, row.id] : value.filter(item => item !== row.id))} /><span><span className="block font-semibold">{row.title || 'Lot ' + (index + 1)}</span><span className="mt-1 block text-xs text-black/55">{row.scope || 'Périmètre à consulter'}</span></span></label>)}</div>{rows.length > 0 && selected.length === 0 && <p className="mt-3 text-sm text-amber-800">Sélectionnez au moins un lot pour publier.</p>}{visibility !== 'public' && <div className="mt-6 space-y-2"><p className="text-sm font-semibold">Destinataires autorisés</p>{contractors.length === 0 && <p className="text-sm text-black/50">Aucun professionnel vérifié disponible.</p>}{contractors.map(contractor => <label key={contractor.id} className="flex items-center gap-3 rounded-field border border-deck-line p-3 text-sm transition hover:bg-sand has-[:checked]:border-vif has-[:checked]:bg-deck-open"><input className="accent-vif" type="checkbox" checked={recipients.includes(contractor.id)} onChange={event => setRecipients(value => event.target.checked ? [...value, contractor.id] : value.filter(item => item !== contractor.id))} /><span><span className="block font-semibold">{contractor.public_trade_name || contractor.business_name}</span><span className="text-xs text-black/55">{contractor.contractor_type === 'company' || contractor.contractor_type === 'general_contractor' ? 'Entreprise' : 'Artisan vérifié'}</span></span></label>)}</div>}{error && <p role="alert" className="mt-5 text-sm text-red-600">{error}</p>}<Button className="mt-6" disabled={saving || invalidDeadline || selected.length === 0 || (visibility !== 'public' && recipients.length === 0)} onClick={() => void submit()}>{saving ? 'Publication…' : 'Publier le DAO'}</Button></Card>
  </section>;
}

export default function PublicationPage() {
  return <Suspense fallback={<p>Chargement…</p>}><NewPublication /></Suspense>;
}
