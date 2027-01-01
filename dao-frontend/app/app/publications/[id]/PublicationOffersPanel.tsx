'use client';
import { formatMillimes } from '../../../../lib/money';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Coins, Info, ListChecks, Package, ReceiptText, Trophy, Undo2 } from 'lucide-react';
import { Badge, Button, StatusBadge, useConfirm } from '../../../../components/ui';
import { ToolButton } from '../../../../components/ui/layout';
import { StaffButton } from '../../../../components/backoffice/PageChrome';
import { Chips, LotTitle } from '../../../../components/referential/DeckTools';
import { average, byWork, missingWorks, OfferFact, offerLeaders, OfferSummary, lowestPrice, offerTerm, partialPrice, PriceBar, sortOffers, Trend, WorkPrices, WorksGauge, type ComparedOffer, type OfferSort } from '../../../../components/offers/OfferComparison';
import { LockedAnalysis, OfferAnalysis, readAnalysis } from '../../../../components/offers/OfferAnalysis';
import type { AnalysisState } from '../../../../lib/offer-analysis';
import type { Commission } from '../../../../lib/commission';
import ArchitectOpinion from '../../../../components/offers/ArchitectOpinion';
import { readRequestedOpinions, type RequestedOpinion } from '../../../../lib/offer-opinions';
import { cn } from '../../../../lib/utils';
import { commandBackoffice } from '../../../../lib/backoffice';
import { projectApi } from '../../../../lib/collaboration';
import { professionalRead } from '../../../../lib/professionals';
import { supabaseBrowser } from '../../../../lib/supabase-browser';
import AwardCancellation, { cancellationReasons } from './AwardCancellation';
import AgreementLinks from '../../../../components/precontract/AgreementLinks';
import { settingAvailable, useMySettings } from '../../../../lib/settings';
import { PRICE_TAX, quoteLineNotes, type QuotePrecision } from '../../../../../dao-backend/src/lib/quote-line';
import { publicationLotOptions } from '../../../../../dao-backend/src/project-journey/presentation';
import WithdrawLot from '../../../../components/backoffice/WithdrawLot';

type CounterState = {allowed:boolean;status?:'pending'|'accepted'|'declined'|null;amount_millimes?:number|null};
const parseTnd = (input:string):number|null=>{
  const match=input.trim().replace(',','.').match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if(!match)return null;
  const val=Number(match[1])*1000+Number((match[2]||'').padEnd(3,'0'));
  return Number.isSafeInteger(val)&&val>0?val:null;
};
type Lot = { id: string; request_version_id: string; safe_title: string; works_scope?: Array<{ id: string; label: string }> | null };
type Offer = {
  itemId: string;
  contractorId: string;
  versionId: string;
  versionNo: number;
  requestId: string;
  requestVersionId: string;
  priceMillimes: number;
  durationDays: number;
  inclusions: string;
  exclusions: string | null;
  submittedAt: string;
  groupId: string | null;
  result: string;
};
type Award = { id: string; award_id: string; request_id: string; bid_item_id: string; agreed_millimes: number; active: boolean };
type QuoteDocument = { id:string; bid_version_id:string; original_name:string; size_bytes:number; status:string };
type SubLotView = { bid_item_id:string; bid_version_id:string; node_key:string; position:number; title:string; scope:string|null; start_date:string|null; end_date:string|null; duration_days:number|null; budget_millimes:number|null };
type SubLotLinkView = { bid_version_id:string; pred_kind:string; pred_ref:string; succ_kind:string; succ_ref:string };
type QuoteLine = { id:string; bid_item_id:string; section:string; designation:string; unit:string; quantity_milli:number; unit_price_millimes:number; total_millimes:number; position:number; work_item_id?:string|null } & QuotePrecision;

const field = 'mt-1.5 w-full rounded-field border border-deck-line bg-white px-3.5 py-3 text-sm text-ink outline-none transition focus:border-teal focus:ring-4 focus:ring-teal/10';
const ghost = 'bg-white text-ink ring-1 ring-inset ring-black/10 hover:bg-sand';
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

const formatTnd = (value: number) => formatMillimes(value);

function VerifiedBadge({ verified }: { verified: boolean }) {
  return <StatusBadge vivid tone={verified ? 'success' : 'waiting'}>{verified ? 'Vérifié par D.A.O.' : 'Non vérifié par D.A.O.'}</StatusBadge>;
}

function Lead({ tone = 'clay', children }: { tone?: 'clay' | 'success'; children: ReactNode }) {
  return <Badge vivid tone={tone}><Trophy aria-hidden="true" size={12} className="me-1" />{children}</Badge>;
}

export default function PublicationOffersPanel({ projectId, publicationId, publicationStatus, lots, onWithdraw, canManage=true, assisted=false }: { projectId: string; publicationId: string; publicationStatus: string; lots: Lot[]; onWithdraw: () => void; canManage?:boolean; assisted?:boolean }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [counterOptions,setCounterOptions]=useState<Record<string,CounterState>>({});
  const [counterDraft,setCounterDraft]=useState<string|null>(null);
  const [counterAmount,setCounterAmount]=useState('');
  const [counterMessage,setCounterMessage]=useState('');
  const [counterBusy,setCounterBusy]=useState(false);
  // Staff (assisted) views are not gated here; the server checks the Client's settings.
  const settings=useMySettings(assisted?undefined:'client',projectId);
  const [verified, setVerified] = useState<Set<string> | null>(null);
  const [accessibleProfiles, setAccessibleProfiles] = useState<Set<string>>(new Set());
  const [awards, setAwards] = useState<Award[]>([]);
  const [availability, setAvailability] = useState<Record<string, string>>({});
  const [lotStatuses, setLotStatuses] = useState<Record<string, string>>({});
  const [deferredLots, setDeferredLots] = useState<Set<string>>(new Set());
  const [cancellations, setCancellations] = useState<any[]>([]);
  const [cancelling, setCancelling] = useState<Award | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [justAwarded, setJustAwarded] = useState<string | null>(null);
  const [ask, confirmDialog] = useConfirm();
  const [sorts, setSorts] = useState<Record<string, OfferSort>>({});
  // Les cartes glissent vers leur nouvelle place quand le navigateur le permet.
  const sortLot = (lotId: string, by: OfferSort) => {
    const apply = () => setSorts(current => ({ ...current, [lotId]: by }));
    if (!('startViewTransition' in document) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    document.startViewTransition(() => flushSync(apply));
  };
  const [opinions, setOpinions] = useState<RequestedOpinion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [assistanceReason,setAssistanceReason]=useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [documents, setDocuments] = useState<Record<string,QuoteDocument[]>>({});
  const [quoteLines, setQuoteLines] = useState<Record<string,QuoteLine[]>>({});
  const [subLotsByItem, setSubLotsByItem] = useState<Record<string,SubLotView[]>>({});
  const [subLotLinksByVersion, setSubLotLinksByVersion] = useState<Record<string,SubLotLinkView[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setAccessibleProfiles(new Set());
    setError('');
    const supabase = supabaseBrowser();
    const bidsResult = await supabase.from('bids').select('id,contractor_id').eq('project_id', projectId);
    if (bidsResult.error) throw new Error('Les offres ne sont pas disponibles.');
    const bidIds = (bidsResult.data ?? []).map((bid: { id: string }) => bid.id);
    const contractorByBid = new Map((bidsResult.data ?? []).map((bid: { id: string; contractor_id: string }) => [bid.id, bid.contractor_id]));
    const awardResult = await supabase
      .from('award_items')
      .select('id,award_id,request_id,bid_item_id,agreed_millimes,active,bid_items!award_items_bid_item_id_fkey(bid_version_id)')
      .eq('project_id', projectId);
    if (awardResult.error) throw new Error('Les attributions ne sont pas disponibles.');
    setAwards((awardResult.data ?? []).filter((row) => row.active) as Award[]);
    const availabilityResult = await supabase.rpc('publication_lot_availability', { p_publication_id: publicationId });
    if (availabilityResult.error) throw new Error('Disponibilité des lots indisponible.');
    setAvailability(Object.fromEntries((availabilityResult.data ?? []).map((row: any) => [row.publication_request_id, row.request_id])));
    setLotStatuses(Object.fromEntries((availabilityResult.data ?? []).map((row: any) => [row.publication_request_id, row.status])));
    // Mention d’information : une lecture indisponible n’empêche jamais de comparer les offres.
    const verifiedResult = await supabase.rpc('publication_verified_contractors', { p_publication_id: publicationId });
    setVerified(verifiedResult.error ? null : new Set((verifiedResult.data ?? []) as string[]));
    const awardIds = (awardResult.data ?? []).map(row => row.id);
    const cancellationResult = awardIds.length ? await supabase.from('award_cancellations').select('id,award_item_id,created_at,actor_id,reason,comment').in('award_item_id', awardIds).order('created_at', { ascending: false }) : { data: [], error: null };
    if (cancellationResult.error) throw new Error('Historique des attributions indisponible.');
    setCancellations(cancellationResult.data ?? []);
    if (!bidIds.length) {
      setOffers([]);
      setLoading(false);
      return;
    }

    const versionsResult = await supabase
      .from('bid_versions')
      .select('id,bid_id,version_no,submitted_at,status,validity,publication_id')
      .or(`publication_id.eq.${publicationId},publication_id.is.null`)
      .in('bid_id', bidIds)
      .not('submitted_at', 'is', null);
    if (versionsResult.error) throw new Error('Les offres ne sont pas disponibles.');
    const awardedVersions = new Set((awardResult.data ?? []).filter(row => row.active).map((row: any) => row.bid_items?.bid_version_id));
    const versions = (versionsResult.data ?? []).filter(row => (row.status === 'submitted' && row.validity === 'current') || awardedVersions.has(row.id));
    const versionIds = versions.map((version: { id: string }) => version.id);
    if (!versionIds.length) {
      setOffers([]);
      setLoading(false);
      return;
    }

    const [itemsResult, groupsResult, documentsResult, quoteResult, subLotResult, subLotLinkResult] = await Promise.all([
      supabase
        .from('bid_items')
        .select('id,bid_version_id,request_id,request_version_id,price_millimes,duration_days,inclusions,exclusions')
        .in('bid_version_id', versionIds),
      supabase.from('bid_groups').select('id,bid_version_id,indivisible').in('bid_version_id', versionIds).eq('indivisible', true),
      supabase.from('bid_documents').select('id,bid_version_id,original_name,size_bytes,status').in('bid_version_id',versionIds).eq('status','approved'),
      supabase.from('bid_quote_lines').select('*').in('bid_version_id',versionIds).order('position'),
      supabase.from('bid_sub_lots').select('bid_item_id,bid_version_id,node_key,position,title,scope,start_date,end_date,duration_days,budget_millimes').in('bid_version_id',versionIds).order('position'),
      supabase.from('bid_sub_lot_links').select('bid_version_id,pred_kind,pred_ref,succ_kind,succ_ref').in('bid_version_id',versionIds),
    ]);
    if (itemsResult.error || groupsResult.error || documentsResult.error || quoteResult.error) throw new Error('Les offres ne sont pas disponibles.');
    const documentsByVersion:Record<string,QuoteDocument[]>={};for(const document of documentsResult.data??[])(documentsByVersion[document.bid_version_id]??=[]).push(document as QuoteDocument);setDocuments(documentsByVersion);
    const quotesByItem:Record<string,QuoteLine[]>={};for(const line of quoteResult.data??[])(quotesByItem[line.bid_item_id]??=[]).push(line as QuoteLine);setQuoteLines(quotesByItem);
    // Les sous-lots et liens sont des PROPOSITIONS : une lecture indisponible ne bloque jamais la comparaison ni l'attribution du lot.
    const subLotsMap:Record<string,SubLotView[]>={};for(const row of subLotResult.error?[]:(subLotResult.data??[]))(subLotsMap[row.bid_item_id]??=[]).push(row as SubLotView);setSubLotsByItem(subLotsMap);
    const linksMap:Record<string,SubLotLinkView[]>={};for(const row of subLotLinkResult.error?[]:(subLotLinkResult.data??[]))(linksMap[row.bid_version_id]??=[]).push(row as SubLotLinkView);setSubLotLinksByVersion(linksMap);
    const groupIds = (groupsResult.data ?? []).map((group: { id: string }) => group.id);
    const groupItemsResult = groupIds.length
      ? await supabase.from('bid_group_items').select('group_id,bid_item_id').in('group_id', groupIds)
      : { data: [], error: null };
    if (groupItemsResult.error) throw new Error('Les offres groupées ne sont pas disponibles.');

    const groupSizes = new Map<string, number>();
    for (const item of groupItemsResult.data ?? []) groupSizes.set(item.group_id, (groupSizes.get(item.group_id) ?? 0) + 1);
const indivisibleItems = new Map((groupItemsResult.data ?? []).filter(item => (groupSizes.get(item.group_id) ?? 0) > 1).map(item => [item.bid_item_id, item.group_id]));
    const itemIds = (itemsResult.data ?? []).map(item => item.id);
    const results = itemIds.length ? await supabase.from('bid_item_results').select('id,bid_item_id,status').in('bid_item_id', itemIds).order('id', { ascending: false }) : { data: [], error: null };
    if (results.error) throw new Error('Résultats des offres indisponibles.');
    const latestResult = new Map<string, string>();
    for (const row of results.data ?? []) if (!latestResult.has(row.bid_item_id)) latestResult.set(row.bid_item_id, row.status);
    const versionById = new Map(versions.map((version: any) => [version.id, version]));
    setOffers((itemsResult.data ?? []).map((item: any) => {
      const version = versionById.get(item.bid_version_id) as any;
      return {
        itemId: item.id,
        contractorId: contractorByBid.get(version?.bid_id) ?? '',
        versionId: item.bid_version_id,
        versionNo: Number(version?.version_no ?? 0),
        requestId: item.request_id,
        requestVersionId: item.request_version_id,
        priceMillimes: Number(item.price_millimes),
        durationDays: Number(item.duration_days),
        inclusions: item.inclusions ?? '',
        exclusions: item.exclusions ?? null,
        submittedAt: version?.submitted_at ?? '',
        groupId: indivisibleItems.get(item.id) ?? null,
        result: latestResult.get(item.id) ?? 'available',
      };
    }));
    setLoading(false);
  }, [projectId, publicationId]);

  useEffect(() => {
    let active = true;
    void load().catch((cause: any) => {
      if (active) {
        setError(cause?.message || 'Les offres ne sont pas disponibles.');
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [load]);

  // A verified badge is not permission to open a professional profile.
  // Reuse the exact read used by the destination, with preview disabled. Failure leaves the link hidden.
  useEffect(() => {
    let active = true;
    const ids = [...new Set(offers.map(offer => offer.contractorId).filter(Boolean))];
    setAccessibleProfiles(new Set());
    void Promise.allSettled(ids.map(async id => {
      const profile = await professionalRead({ view: 'public', id, preview: 'false' });
      return profile?.id === id && profile.preview !== true ? id : null;
    })).then(results => {
      if (active) setAccessibleProfiles(new Set(results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])));
    });
    return () => { active = false; };
  }, [offers]);

  const grouped = useMemo(() => {
    const byLot = new Map<string, Offer[]>();
    for (const offer of offers) byLot.set(offer.requestVersionId, [...(byLot.get(offer.requestVersionId) ?? []), offer]);
    for (const values of byLot.values()) values.sort((a, b) => a.priceMillimes - b.priceMillimes || a.durationDays - b.durationDays);
    return byLot;
  }, [offers]);
  // L'avis d'un architecte est facultatif : il s'ajoute à la comparaison sans jamais la retenir.
  useEffect(() => { let active = true; void readRequestedOpinions(publicationId).then(rows => { if (active) setOpinions(rows); }); return () => { active = false; }; }, [publicationId]);
  // L'analyse D.A.O. n'appartient qu'au Client : ni le Gestionnaire ni un Artisan ne la demande.
  const [analysis, setAnalysis] = useState<{ analysis: AnalysisState; commission: Commission | null }>({ analysis: { state: 'off' }, commission: null });
  const hasOffers = offers.length > 0;
  const loadAnalysis = useCallback(async () => { if (assisted || !canManage || !hasOffers) return; setAnalysis(await readAnalysis(() => supabaseBrowser().rpc('offer_analysis_v1', { p_publication_id: publicationId }), projectId)); }, [assisted, canManage, hasOffers, publicationId, projectId]);
  useEffect(() => { void loadAnalysis(); }, [loadAnalysis]);
  const activeAward = useMemo(() => new Map(awards.map((award) => [award.request_id, award])), [awards]);

  const toAnalyse = lots.filter(lot => ['open', 'reserved'].includes(lotStatuses[lot.id]) && !activeAward.has(availability[lot.id])).reduce((sum, lot) => sum + (grouped.get(lot.request_version_id)?.length ?? 0), 0);

  // Juste après une attribution : un seul bouton pour revenir en arrière, sur le lot qui vient d'être attribué.
  const undoable = justAwarded ? awards.find(item => item.bid_item_id === justAwarded) : undefined;

  async function loadCounterOptions() {
    if(assisted) return;
    const {data,error}=await supabaseBrowser().rpc('client_bid_counter_options',{p_publication_id:publicationId});
    if(error || !Array.isArray(data)) {setCounterOptions({});return;}
    const byItem:Record<string,CounterState>={};
    for(const entry of data) if(typeof entry.bid_item_id==='string')
      byItem[entry.bid_item_id]={allowed:entry.allowed===true,status:entry.status,amount_millimes:entry.amount_millimes};
    setCounterOptions(byItem);
  }
  useEffect(()=>{void loadCounterOptions();},[publicationId,assisted,offers.length]);
  async function proposeCounter(item:Offer){
    const mills=parseTnd(counterAmount);
    if(mills==null){setError('Indiquez un montant valide en TND (jusqu’à 3 décimales).');return;}
    if(!await ask({title:`Proposer ${formatTnd(mills)} à cet Artisan ?`,text:'Il pourra accepter ou refuser. Une proposition envoyée ne se retire pas.',confirm:'Envoyer la proposition',danger:false}))return;
    setCounterBusy(true);setError('');
    const {error}=await supabaseBrowser().rpc('propose_bid_counter',{
      p_bid_item_id:item.itemId,p_amount_millimes:mills,p_message:counterMessage.trim(),p_key:crypto.randomUUID()
    });
    if(error)setError('Impossible d’envoyer cette contre-proposition. Le lot ou la préférence Artisan a peut-être changé.');
    else {setCounterDraft(null);setCounterAmount('');setCounterMessage('');await loadCounterOptions();setMessage('Contre-proposition transmise à l’Artisan. Le devis original reste inchangé.');}
    setCounterBusy(false);
  }

  async function award(offer: Offer) {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const selection=offer.groupId?{group_id:offer.groupId}:{bid_item_id:offer.itemId};
      if(assisted)await commandBackoffice('assisted_award',{...selection,reason:assistanceReason});
      else await projectApi('/api/awards',{...selection,idempotency_key:crypto.randomUUID()});
      setConfirming(null);
      setJustAwarded(offer.itemId);
      setMessage(offer.groupId ? 'Tous les lots de cette offre ont été attribués. Aucun contrat n’a été créé automatiquement.' : 'L’offre a été attribuée pour ce lot. Aucun contrat n’a été créé automatiquement.');
      await load();
    } catch (cause: any) {
      setError(cause?.message || 'Attribution refusée.');
    } finally {
      setSaving(false);
    }
  }

  async function downloadQuote(documentId:string){setError('');try{const {data}=await supabaseBrowser().auth.getSession();if(!data.session)throw new Error('Session expirée.');const response=await fetch('/api/documents/download',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`},body:JSON.stringify({document_id:documentId})});const body=await response.json();if(!response.ok)throw new Error(body.error||'Téléchargement refusé.');window.open(body.data,'_blank','noopener,noreferrer');}catch(cause:any){setError(cause?.message||'Téléchargement impossible.');}}
  async function exportQuote(versionId:string){setError('');try{const {data}=await supabaseBrowser().auth.getSession();if(!data.session)throw new Error('Session expirée.');const response=await fetch(`/api/bids/quote/export?version_id=${encodeURIComponent(versionId)}`,{headers:{Authorization:`Bearer ${data.session.access_token}`}});if(!response.ok){const body=await response.json();throw new Error(body.error||'Export refusé.');}const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download='devis-dao.pdf';link.click();URL.revokeObjectURL(url);}catch(cause:any){setError(cause?.message||'Export impossible.');}}

  // #346: the staff motif lives next to the decision it justifies; it is sent only with that command (never
  // shown as saved before the server confirms) and kept on screen if the command fails.
  const assistField = <label className="mt-3 block text-sm font-semibold text-ink">Motif d’intervention au nom du Client<textarea rows={2} className={field} value={assistanceReason} onChange={e=>setAssistanceReason(e.target.value)} placeholder="Demande du client, échange ou référence utile" /><span className="mt-1 block text-xs font-normal text-black/55">Obligatoire. Ce motif sera enregistré lors de la confirmation.</span></label>;
  return <section id="offres" aria-labelledby="offers-title" className="scroll-mt-20 space-y-4 rounded-panel border border-deck-line bg-deck-card p-3 min-[701px]:px-5 min-[701px]:py-[18px]">
    <h2 id="offers-title" className="text-xl font-bold tracking-tight text-ink">Comparer les offres</h2>
    <p className="flex items-start gap-2 text-sm text-[#5E584F]"><Info aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-teal" /><span>Choisir une offre, c’est choisir l’Artisan d’un lot. Ce n’est ni une signature ni un contrat : vous fixez ensuite les conditions et le calendrier avec lui.</span></p>
    {assisted&&<p className="text-sm font-medium text-teal">Actions pour le compte du client · Votre identité staff est conservée dans l’historique.</p>}
    {!canManage&&<p className="rounded-field bg-amber-50 px-4 py-3 text-sm text-amber-900">Lecture seule : seul le gestionnaire affecté ou l’Admin peut attribuer ou annuler.</p>}
    {assisted&&canManage&&!loading&&offers.length===0&&awards.length===0&&<p className="rounded-field bg-sand/70 px-4 py-3 text-sm text-black/65">Aucune offre à attribuer pour le moment ; un motif d’intervention pourra être renseigné au moment de la décision.</p>}
    {loading && <div aria-busy="true" className="space-y-3"><span className="sr-only">Chargement des offres…</span>{[0, 1].map(item => <div key={item} className="h-40 animate-pulse rounded-panel bg-black/5" />)}</div>}
    {error && <p role="alert" className="rounded-field bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="flex items-start gap-2 rounded-field bg-teal/10 px-4 py-3 text-sm font-medium text-teal"><CheckCircle2 aria-hidden="true" size={17} className="mt-0.5 shrink-0" /><span>{message}</span></p>}
    {undoable && canManage && <Button className={`min-h-11 ${ghost}`} disabled={saving} onClick={() => { setCancelReason('award_error'); setCancelling(undoable); }}><Undo2 aria-hidden="true" size={16} className="mr-2" />Je me suis trompé, annuler</Button>}
    {!loading && lots.map((lot) => {
      const lotOffers = grouped.get(lot.request_version_id) ?? [];
      const awarded = activeAward.get(availability[lot.id]);
      const options = publicationLotOptions({ lotStatus: lotStatuses[lot.id], publicationStatus, awarded: Boolean(awarded), canManage, assisted });
      const deferred = deferredLots.has(lot.id) && options.open;
      const lowest = lotOffers.length ? Math.min(...lotOffers.map(offer => offer.priceMillimes)) : 0;
      const fastest = lotOffers.length ? Math.min(...lotOffers.map(offer => offer.durationDays)) : 0;
      const compare = lotOffers.length > 1 && settingAvailable(settings,'client.offer_comparison');
      const highest = Math.max(0, ...lotOffers.map(offer => offer.priceMillimes));
      const works = lot.works_scope ?? [];
      const advice = opinions.filter(item => item.lotId === lot.id);
      // Avec un architecte, chaque offre porte le numéro qu'il voit lui aussi : ils parlent de la même.
      const compared: ComparedOffer[] = lotOffers.map((offer, index) => ({ itemId: offer.itemId, number: advice[0]?.numbers[offer.itemId] ?? index + 1, priceMillimes: offer.priceMillimes, durationDays: offer.durationDays, lines: quoteLines[offer.itemId] ?? [] }));
      // Une précision n'a sa ligne que si au moins une offre l'a donnée : les cartes restent alignées.
      const showTax = compared.some(offer => offerTerm(offer, 'price_tax')), showSupply = compared.some(offer => offerTerm(offer, 'supply')), showWorks = works.length > 0 && compared.some(byWork);
      const leaders = compare ? offerLeaders(compared, works) : { price: [], delay: [], works: [] };
      const cheapest = lowestPrice(compared, works);
      const ordered = compare ? sortOffers(compared, works, sorts[lot.id] ?? 'price') : compared;
      return <section key={lot.id} className="space-y-4 border-t border-deck-line pt-4" aria-labelledby={`lot-${lot.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h3 id={`lot-${lot.id}`} className="w-full min-w-0 break-words text-lg sm:w-auto sm:flex-1 font-bold tracking-tight text-ink"><LotTitle title={lot.safe_title} /></h3>
          <div className="flex flex-wrap items-center gap-2">
            {awarded && <Badge tone="teal">Lot attribué</Badge>}
            {options.withdrawn && <Badge tone="red">Retiré de la publication</Badge>}
            {awarded && <AgreementLinks awardId={awarded.award_id} compact />}
            {awarded && <Button disabled={!canManage || saving} className={`min-h-11 ${ghost}`} onClick={() => { setCancelReason(''); setCancelling(awarded); }}>Annuler l’attribution</Button>}
          </div>
          <p className="w-full text-sm text-black/55">{lotOffers.length ? `${plural(lotOffers.length, 'offre')} · ${lowest === highest ? formatTnd(lowest) : `de ${formatTnd(lowest)} à ${formatTnd(highest)}`}` : options.withdrawn ? 'Aucune offre affichée pour ce lot.' : 'En attente d’offres'}</p>
        </div>
        {options.canDefer && <div className="flex flex-wrap items-center gap-3 text-sm">
          {deferred ? <><p className="text-ink/70">Décision laissée en attente pour cette visite. Aucun changement enregistré.</p>
            <Button className={ghost} onClick={() => setDeferredLots(current => { const next = new Set(current); next.delete(lot.id); return next; })}>Reprendre l’examen</Button></>
            : <>
              <Button className={ghost} onClick={() => setDeferredLots(current => new Set([...current, lot.id]))}>Reporter la décision</Button>
              {options.withdrawal === 'staff' && <WithdrawLot lot={lot} onWithdraw={onWithdraw} />}
              {options.withdrawal === 'request' && <Link className="inline-flex min-h-11 items-center font-semibold text-teal underline-offset-4 hover:underline" href={`/app/messages?onglet=assistance&nouvelle=1&origine=${encodeURIComponent(`/app/publications/${publicationId}`)}`}>Demander un retrait à D.A.O.</Link>}
            </>}
        </div>}
        {!deferred && options.withdrawal === 'request' && <p className="text-sm text-ink/65">Pour demander un retrait, indiquez le lot et le motif à l’assistance. Vous pouvez aussi choisir une offre ci-dessous.</p>}
        {!deferred && options.withdrawn && <p className="text-sm text-ink/65">Les offres déjà reçues restent consultables dans l’historique.</p>}
        {!deferred && lotOffers.length > 0 && advice.map(item => <ArchitectOpinion key={item.name} request={item} awarded={Boolean(awarded)} />)}
        {!deferred && compare && !awarded && !options.withdrawn && <OfferSummary offers={compared} works={works} />}
        {!deferred && compare && !awarded && !options.withdrawn && <Chips label={`Trier les offres du lot ${lot.safe_title}`} value={sorts[lot.id] ?? 'price'} onChange={by => sortLot(lot.id, by)} options={[['price', 'Moins cher d’abord'], ['delay', 'Plus rapide d’abord'], ...(leaders.works.length ? [['works', 'Plus complet d’abord'] as const] : [])]} />}
        {!deferred && (lotOffers.length === 0 ? <p className="rounded-field border border-dashed border-deck-line px-4 py-6 text-center text-sm text-black/55">Aucune offre soumise pour ce lot.</p> : <div className={cn('grid gap-3', lotOffers.length > 1 && 'md:grid-cols-2', lotOffers.length > 2 && 'xl:grid-cols-3')}>
          {ordered.map((shown, place) => {
            const offer = lotOffers.find(item => item.itemId === shown.itemId)!;
            const advised = advice.some(item => item.opinion?.recommendedItemId === offer.itemId);
            const remarks = advice.flatMap(item => item.opinion?.offers.filter(entry => entry.itemId === offer.itemId && entry.note).map(entry => entry.note!) ?? []);
            const isWinner = awarded?.bid_item_id === offer.itemId;
            const declined = !isWinner && offer.result === 'not_selected';
            const packageLots = offer.groupId ? offers.filter(member => member.groupId === offer.groupId).map(member => lots.find(item => item.request_version_id === member.requestVersionId)?.safe_title ?? 'Lot').join(', ') : '';
            const details = quoteLines[offer.itemId] ?? [], attached = documents[offer.versionId] ?? [];
            const unpriced = missingWorks(shown, works), partial = compare && partialPrice(shown, compared, works), tax = offerTerm(shown, 'price_tax'), supply = offerTerm(shown, 'supply');
            const blocked = !canManage || saving || (offer.groupId != null && offers.some(member => member.groupId === offer.groupId && (member.result === 'not_selected' || activeAward.has(member.requestId) || lots.some(item => item.request_version_id === member.requestVersionId && lotStatuses[item.id] === 'withdrawn'))));
            const Choose = lotOffers.length > 1 ? ToolButton : StaffButton;
            return <article key={offer.itemId} data-testid="offer-card" style={{ animationDelay: `${place * 90}ms`, viewTransitionName: `offre-${offer.itemId}` }} className={cn('flex flex-col overflow-hidden rounded-tile border border-deck-line bg-white transition duration-200 motion-safe:animate-rise hover:shadow-lg motion-safe:hover:-translate-y-1', isWinner && 'border-vif shadow-lg ring-1 ring-vif', declined && 'opacity-60')}>
              <div className="flex flex-wrap items-center gap-2 border-l-4 border-vif bg-deck-open px-3 py-2.5"><h4 className="flex-1 text-lg font-bold text-ink">Offre {shown.number}</h4>{advised && <Badge vivid tone="clay">Conseillée</Badge>}{verified && <VerifiedBadge verified={verified.has(offer.contractorId)} />}{isWinner && <Trophy aria-hidden="true" size={20} className="shrink-0 text-vif" />}</div>
              <div className="border-b border-deck-line px-4 pb-3.5 pt-3">
              <p className="text-[32px] font-extrabold leading-tight tracking-tight tabular-nums text-ink">{formatTnd(offer.priceMillimes)}</p>
              {compare && <div className="mt-2 space-y-1.5"><PriceBar price={offer.priceMillimes} highest={highest} />{!partial && <p><Trend full value={offer.priceMillimes} mean={average(compared.filter(item => !partialPrice(item, compared, works)).map(item => item.priceMillimes))} /></p>}</div>}
              {compare && <p className="mt-2 flex min-h-[22px] flex-wrap gap-1.5">
                {partial && <Badge vivid tone="waiting">Prix incomplet</Badge>}{leaders.price.includes(shown) && <Lead tone="success">{compared.some(item => partialPrice(item, compared, works)) ? 'Offre complète la moins chère' : 'Prix le plus bas'}</Lead>}{leaders.delay.includes(shown) && <Lead>La plus rapide</Lead>}{leaders.works.includes(shown) && <Lead>La plus complète</Lead>}</p>}
              </div>
              <div className="flex flex-1 flex-col px-4 pb-4">
              <dl className="mt-1">
                <OfferFact icon={Clock} label="Délai proposé" tone={compare && offer.durationDays === fastest ? 'best' : 'plain'}>{compare && <span className="me-2"><Trend value={offer.durationDays} mean={average(lotOffers.map(item => item.durationDays))} /></span>}{plural(offer.durationDays, 'jour')}</OfferFact>
                {compare && <OfferFact icon={Coins} label="Écart avec la moins chère">{partial ? 'Prix incomplet' : offer.priceMillimes === cheapest ? 'Aucun' : `+ ${formatTnd(offer.priceMillimes - cheapest)}`}</OfferFact>}
                {showTax && <OfferFact icon={ReceiptText} label="Prix" tone={tax ? 'plain' : 'unknown'}>{tax ? PRICE_TAX[tax as keyof typeof PRICE_TAX] : 'Non précisé'}</OfferFact>}
                {showSupply && <OfferFact icon={Package} label="Matériaux" tone={supply === 'labour_only' ? 'warn' : supply ? 'plain' : 'unknown'}>{supply === 'included' ? 'Compris' : supply ? 'Non compris' : 'Non précisé'}</OfferFact>}
                {showWorks && <OfferFact icon={ListChecks} label="Ouvrages chiffrés" tone={!byWork(shown) ? 'unknown' : unpriced.length ? 'warn' : 'plain'}>{byWork(shown) ? `${works.length - unpriced.length} sur ${works.length}` : 'Un seul prix'}</OfferFact>}
              </dl>
              {showWorks && <WorksGauge offer={shown} works={works} />}
              {unpriced.length > 0 && <p className="mt-1.5 text-[13px] text-amber-800"><span>Sans prix :</span> <span className="font-semibold">{unpriced.map(work => work.label).join(', ')}</span></p>}
              {offer.groupId && <p className="mt-2 flex items-start gap-1.5 rounded-field bg-deck-open px-3 py-2 text-[13px] font-semibold text-ink"><Package aria-hidden="true" size={14} className="mt-0.5 shrink-0" />Lots proposés ensemble : {packageLots}</p>}
              {offer.inclusions && offer.inclusions !== 'Ouvrages détaillés dans le devis.' && <div className="mt-2"><p className="text-[13px] text-[#5E584F]">Inclus</p><p className="whitespace-pre-wrap break-words text-sm text-ink">{offer.inclusions}</p></div>}
              {offer.exclusions && <div className="mt-2"><p className="text-[13px] text-[#5E584F]">Non inclus</p><p className="whitespace-pre-wrap break-words text-sm text-amber-800">{offer.exclusions}</p></div>}
              {remarks.map(text => <div key={text} className="mt-2 rounded-field bg-deck-open px-3 py-2"><p className="text-[13px] font-semibold text-ink">Remarque de l’architecte</p><p className="whitespace-pre-wrap break-words text-sm text-ink" translate="no">{text}</p></div>)}
              <details className="group mt-3 border-t border-deck-line [&_summary::-webkit-details-marker]:hidden" open={lotOffers.length === 1 || undefined}><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-teal">Voir le devis complet<ChevronDown aria-hidden="true" size={16} className="ml-auto transition group-open:rotate-180" /></summary>
              {(subLotsByItem[offer.itemId]??[]).length>0&&<div className="mb-3 rounded-field bg-sand/55 p-3" data-testid="offer-sub-lots"><p className="text-xs font-bold uppercase tracking-wide text-black/45">Décomposition technique proposée</p><ol className="mt-2 space-y-2">{(subLotsByItem[offer.itemId]??[]).map(sub=><li key={sub.node_key} className="rounded-lg bg-white p-2.5 text-sm"><p className="font-semibold text-ink">{sub.position}. {sub.title}</p>{sub.scope&&<p className="mt-0.5 whitespace-pre-wrap text-black/60">{sub.scope}</p>}<p className="mt-1 text-xs text-black/50">{sub.start_date&&sub.end_date?`Du ${new Date(sub.start_date).toLocaleDateString('fr-TN')} au ${new Date(sub.end_date).toLocaleDateString('fr-TN')} (${sub.duration_days} j)`:'Dates non renseignées'}{sub.budget_millimes!=null?` · ${formatTnd(Number(sub.budget_millimes))}`:''}</p></li>)}</ol>{(()=>{const own=new Map(Object.values(subLotsByItem).flat().filter(sub=>sub.bid_version_id===offer.versionId).map(sub=>[sub.node_key,sub.title]));const name=(kind:string,ref:string)=>kind==='proposal'?(own.get(ref)??'sous-lot'):kind==='lot'?'un lot du chantier':'un sous-lot officiel';const links=subLotLinksByVersion[offer.versionId]??[];return links.length>0?<><p className="mt-3 text-xs font-bold uppercase tracking-wide text-black/45">Enchaînements proposés</p><ul className="mt-1 space-y-1 text-sm text-black/65">{links.map(link=><li key={`${link.pred_kind}:${link.pred_ref}>${link.succ_kind}:${link.succ_ref}`}>{name(link.pred_kind,link.pred_ref)} → {name(link.succ_kind,link.succ_ref)}</li>)}</ul></>:null;})()}<p className="mt-2 text-xs text-black/45">Proposition de l’Artisan : elle ne modifie ni le lot ni son attribution, et le planning du chantier n’est établi qu’après attribution.</p></div>}
              <div className="rounded-field bg-sand/55 p-3">{details.length?<><div className="mt-2 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="text-black/45"><th className="pb-1 pr-2">Poste</th><th className="pb-1 pr-2">Qté</th><th className="pb-1 pr-2">PU</th><th className="pb-1 text-right">Total</th></tr></thead><tbody>{details.map(line=><tr key={line.id} className="border-t border-black/5"><td className="py-1.5 pr-2 font-medium text-ink">{line.designation} <span className="text-black/40">· {line.unit}</span>{quoteLineNotes(line).length>0&&<span className="flex flex-wrap gap-x-2 font-normal text-black/50">{quoteLineNotes(line).map(note=><span key={note}>{note}</span>)}</span>}</td><td className="whitespace-nowrap py-1.5 pr-2 tabular-nums">{Number(line.quantity_milli)/1000}</td><td className="whitespace-nowrap py-1.5 pr-2 tabular-nums">{formatTnd(Number(line.unit_price_millimes))}</td><td className="whitespace-nowrap py-1.5 text-right font-semibold tabular-nums">{formatTnd(Number(line.total_millimes))}</td></tr>)}</tbody></table></div></>:<p className="mt-1 text-xs text-black/50">L’Artisan a donné un seul prix pour ce lot.</p>}
              <div className="mt-2 flex flex-wrap gap-2"><ToolButton  onClick={()=>void exportQuote(offer.versionId)}>Exporter le devis PDF</ToolButton>{attached.map(document=><ToolButton key={document.id}  onClick={()=>void downloadQuote(document.id)}>Voir {document.original_name}</ToolButton>)}</div></div>
              <p className="mt-3 text-xs text-black/40">Version {offer.versionNo} · soumise le {new Date(offer.submittedAt).toLocaleDateString('fr-TN')}</p>
              </details>
              {accessibleProfiles.has(offer.contractorId) && <a href={`/app/professionals/${offer.contractorId}`} className="flex min-h-11 items-center border-t border-deck-line text-sm font-semibold text-teal underline-offset-4 hover:underline">Consulter la fiche professionnelle</a>}
              {canManage&&!assisted&&options.open&&!awarded&&offer.groupId===null&&counterOptions[offer.itemId]?.allowed&&(settingAvailable(settings,'bids.counter_proposals')||counterOptions[offer.itemId]?.status)&&
                <div className="mt-4 rounded-field border border-teal/15 bg-teal/[0.035] p-3.5">
                  <p className="text-xs font-semibold text-teal">Artisan ouvert à la négociation</p>
                  {counterOptions[offer.itemId]?.status==='pending'?<p className="mt-2 text-sm text-black/65">Contre-proposition de {formatTnd(Number(counterOptions[offer.itemId].amount_millimes))} en attente de sa réponse.</p>
                  :counterOptions[offer.itemId]?.status==='accepted'?<p className="mt-2 text-sm font-semibold text-teal">Nouveau prix accepté : {formatTnd(Number(counterOptions[offer.itemId].amount_millimes))}. Il sera pris en compte à l’attribution.</p>
                  :counterDraft===offer.itemId?<div className="mt-2 space-y-2">
                    <label className="block text-xs font-semibold text-ink">Nouveau montant (TND)<input inputMode="decimal" className={field} value={counterAmount} onChange={e=>setCounterAmount(e.target.value)} placeholder="25000.000"/></label>
                    <label className="block text-xs font-semibold text-ink">Message facultatif<textarea maxLength={2000} rows={2} className={field} value={counterMessage} onChange={e=>setCounterMessage(e.target.value)} /></label>
                    <div className="flex flex-wrap gap-2"><Button disabled={counterBusy} onClick={()=>void proposeCounter(offer)}>Envoyer la proposition</Button>
                    <Button className={ghost} disabled={counterBusy} onClick={()=>setCounterDraft(null)}>Annuler</Button></div>
                  </div>:<Button className={ghost} onClick={()=>{setCounterDraft(offer.itemId);setCounterAmount('');setCounterMessage('');}}>Faire une contre-proposition</Button>}
                </div>}
                <div className="mt-auto pt-4">
              {isWinner ? <p className="flex items-center gap-1.5 rounded-field bg-teal/10 px-3 py-2.5 text-sm font-semibold text-teal"><CheckCircle2 aria-hidden="true" size={16} />Offre retenue · {formatTnd(Number(awarded.agreed_millimes))}</p> : declined ? <p className="text-sm font-semibold text-black/55">Non retenue</p> : options.open && !awarded && confirming === offer.itemId ? <div className="rounded-field border border-clay/25 bg-clay/[0.05] p-3.5">
                <p className="flex items-start gap-2 text-sm font-medium text-ink"><AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-clay" />{offer.groupId ? 'Choisir cet Artisan pour tous ces lots ensemble ?' : 'Choisir cet Artisan pour ce lot ?'}</p>
                {assisted && assistField}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Button className="min-h-11" disabled={!canManage || saving || (assisted&&!assistanceReason.trim())} onClick={() => void award(offer)}>{saving ? 'Enregistrement…' : 'Confirmer mon choix'}</Button>
                  <Button disabled={saving} className={`min-h-11 ${ghost}`} onClick={() => setConfirming(null)}>Annuler</Button>
                </div>
              </div> : options.open && !awarded && <Choose disabled={blocked} className={cn('min-h-12 w-full justify-center font-bold', lotOffers.length > 1 && 'border-vif text-teal hover:bg-vif hover:text-white')} onClick={() => setConfirming(offer.itemId)}>{offer.groupId ? 'Choisir tous ces lots ensemble' : 'Choisir cette offre'}</Choose>}
              </div>
              </div>
            </article>;
          })}
        </div>)}
        {!deferred && compare && !awarded && !options.withdrawn && <WorkPrices lotTitle={lot.safe_title} offers={compared} works={works} />}
        {!deferred && analysis.analysis.state === 'open' && !awarded && !options.withdrawn && <OfferAnalysis lotTitle={lot.safe_title} projectId={projectId} works={works} ranges={analysis.analysis.prices} vatPercent={analysis.analysis.vatPercent} reachable={analysis.analysis.reachable}
          offers={compared.map(item => { const offer = lotOffers.find(entry => entry.itemId === item.itemId)!; return { ...item, contractorId: offer.contractorId, exclusions: offer.exclusions }; })} />}
      </section>;
    })}
    {!loading && analysis.analysis.state === 'locked' && analysis.analysis.works > 0 && toAnalyse > 0 && <LockedAnalysis projectId={projectId} count={toAnalyse} commission={analysis.commission} onAccepted={loadAnalysis} />}
    {cancelling && <AwardCancellation awardItemId={cancelling.id} initialReason={cancelReason} assisted={assisted} assistance={assistField} assistanceReason={assistanceReason} onClose={() => setCancelling(null)}
      onDone={async () => { setCancelling(null); setJustAwarded(null); setError(''); setMessage('Attribution annulée. Vous pouvez choisir une autre offre.'); await load(); }} />}
    {confirmDialog}
    {cancellations.length > 0 && <section className="border-t border-black/5 pt-5"><h3 className="font-bold text-ink">Historique des annulations</h3><ul className="mt-3 space-y-2">{cancellations.map(event => <li key={event.id} className="break-words rounded-field bg-sand/60 px-3.5 py-2.5 text-sm text-black/70"><span className="font-semibold text-ink">{cancellationReasons[event.reason] ?? event.reason}</span> · {new Date(event.created_at).toLocaleString('fr-TN', { hourCycle: 'h23' })}{assisted && ` · Auteur : ${event.actor_id}`}{event.comment && ` · ${event.comment}`}</li>)}</ul></section>}
  </section>;
}
