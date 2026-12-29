'use client';
import { tunisDay } from '../../../../../lib/tunis-day';
import { formatMillimes } from '../../../../../lib/money';

import PublishedWorks from '../../../../../components/work-items/PublishedWorks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { offerAlerts } from '../../../../../lib/phone';
import { CalendarClock, CalendarDays, CheckCircle2, ChevronDown, Clock, Download, FileText, Hammer, HelpCircle, Lock, Package, Paperclip, Plus, Ruler, Send, Trash2, Wallet } from 'lucide-react';
import { Badge, useConfirm, useUnsavedChanges } from '../../../../../components/ui';
import { ToolButton } from '../../../../../components/ui/layout';
import { StaffButton } from '../../../../../components/backoffice/PageChrome';
import { DeckCard, LotTitle } from '../../../../../components/referential/DeckTools';
import ProjectHero from '../../../../../components/project-tabs/ProjectHero';
import { SupplyCard } from '../../../../../components/supply/BuyerPages';
import { preferencesOrNull } from '../../../../../lib/account-preferences';
import QuoteByWork, { deckField } from '../../../../../components/artisan/QuoteByWork';
import { decimalToMilli, hasPrice, lineTotal, quoteLineFromRow, quotePayload, quoteProblem, quoteRows, quoteTotal, type QuoteLine } from '../../../../../lib/bid-quote';
import { SubLotLinksEditor, SubLotsEditor } from '../../../../../components/artisan/BidSubLots';
import { linksPayload, linksProblem, subLotsPayload, subLotsProblem, type LinkDraft, type Referent, type SubLotDraft } from '../../../../../lib/bid-sub-lots';
import { cn } from '../../../../../lib/utils';
import { canRespond } from '../../../../../lib/professionals';
import AgreementLinks from '../../../../../components/precontract/AgreementLinks';
import { RESTRICTED_MESSAGE, settingAvailable, useMySettings } from '../../../../../lib/settings';

type Publication = { id: string; project_id: string; visibility: string; status: string; published_at: string; safe_title: string; safe_description: string; project_type: string; surface_m2: number | null; desired_start_date: string | null; indicative_budget_millimes: number | null; submission_deadline: string | null; };
type Lot = { id: string; request_version_id: string; trade_id: string; safe_title: string; safe_scope: string; technical_scope?:any[]; works_scope?: any[] | null; tradeName?: string; acceptsOffers?: boolean; result?: string };
type OfferLine = { price: string; duration: string; inclusions: string; exclusions: string };
type QuoteDocument = { id: string; original_name: string; size_bytes: number; status: string };

const visibilityLabel: Record<string, string> = { public: 'DAO public', targeted: 'DAO ciblé', invite_only: 'DAO sur invitation' };
const projectTypeLabel: Record<string, string> = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };
const DAY = 86400000;
function deadlineHint(deadline: Date | null) {
  if (!deadline) return null;
  const left = deadline.getTime() - Date.now();
  if (left <= 0) return { text: 'Date limite dépassée', urgent: true };
  const days = Math.floor(left / DAY);
  if (days < 1) return { text: 'Dernier jour pour répondre', urgent: true };
  return { text: `Plus que ${days} jour${days > 1 ? 's' : ''} pour répondre`, urgent: days <= 3 };
}
const fieldLabel = 'block text-sm font-semibold text-ink';
const field = `mt-1.5 block w-full ${deckField}`;
const area = cn(field, 'py-2.5 font-normal placeholder:text-black/35');
const fold = 'group rounded-field border border-deck-line [&_summary::-webkit-details-marker]:hidden';
const foldTitle = 'flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-field px-3.5 py-2.5 text-sm font-semibold text-ink hover:bg-sand/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal';
const danger = 'text-red-700 hover:bg-red-50';
function formatTnd(value: number | null) { return value == null ? 'Non renseigné' : formatMillimes(Number(value)); }
const emptyQuoteLine=():QuoteLine=>({id:crypto.randomUUID(),section:'other',designation:'',unit:'u',quantity:'1',unitPrice:''});

export default function ArtisanPublicationDetail() {
  const { id } = useParams<{ id: string }>();
  const [publication, setPublication] = useState<Publication | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [lines, setLines] = useState<Record<string, OfferLine>>({});
  const [indivisible, setIndivisible] = useState(false);
  const [version, setVersion] = useState<any>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);
  const [documents, setDocuments] = useState<QuoteDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [quoteLines, setQuoteLines] = useState<Record<string, QuoteLine[]>>({});
  // Façon de chiffrer un lot dont le Client a listé les ouvrages ; sans choix, « Prix par ouvrage ».
  const [onePrice, setOnePrice] = useState<Record<string, boolean>>({});
  const [validUntil, setValidUntil] = useState('');
  const [usualTax, setUsualTax] = useState<string>();
  const [quoteTerms, setQuoteTerms] = useState('');
  const [materialReferences, setMaterialReferences] = useState('');
  const [subLots, setSubLots] = useState<Record<string, SubLotDraft[]>>({});
  const [subLotLinks, setSubLotLinks] = useState<LinkDraft[]>([]);
  const [referents, setReferents] = useState<Referent[]>([]);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [dirty, setDirty] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  useUnsavedChanges(dirty, ask);

  useEffect(() => {
    if (!error) return;
    errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    errorRef.current?.focus({ preventScroll: true });
  }, [error]);

  async function load() {
    setLoading(true); setDirty(false); setError(''); setLines({}); setIndivisible(false); setDocuments([]); setQuoteLines({}); setOnePrice({}); setSubLots({}); setSubLotLinks([]);
    const supabase = supabaseBrowser();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setError('Session expirée.'); setLoading(false); return; }
    const contractorResult = await supabase.from('contractor_profiles').select('verification_status').eq('user_id', userData.user.id).maybeSingle();
    if (contractorResult.error || !contractorResult.data) { setError('Profil professionnel introuvable.'); setLoading(false); return; }
    setVerificationStatus(contractorResult.data.verification_status);
    const publicationResult = await supabase.from('publications').select('id,project_id,visibility,status,published_at,safe_title,safe_description,project_type,surface_m2,desired_start_date,indicative_budget_millimes,submission_deadline').eq('id', id).single();
    if (publicationResult.error || !publicationResult.data) { setError('DAO indisponible ou non accessible.'); setLoading(false); return; }
    const p = publicationResult.data as Publication;
    // Compte Client et Artisan : la base refuse déjà cette offre, on le dit avant la saisie.
    const own = await supabase.from('projects').select('id').eq('id', p.project_id).eq('client_id', userData.user.id).maybeSingle();
    if (own.data) { setError('Ce chantier est le vôtre : vous ne pouvez pas y répondre comme Artisan.'); setLoading(false); return; }
    const [lotResult, tradeResult, bidResult, availabilityResult] = await Promise.all([
      supabase.from('publication_requests').select('id,request_version_id,trade_id,safe_title,safe_scope,technical_scope,works_scope').eq('publication_id', id),
      supabase.from('trades').select('id,name_fr').eq('active', true),
      supabase.from('bids').select('id,project_id,publication_id').eq('project_id', p.project_id).or(`publication_id.eq.${id},publication_id.is.null`),
      supabase.rpc('publication_lot_availability', { p_publication_id: id }),
    ]);
    if (lotResult.error || bidResult.error || availabilityResult.error) { setError('Lots indisponibles.'); setLoading(false); return; }
    const availability = new Map((availabilityResult.data ?? []).map((row: any) => [row.publication_request_id, row.accepts_offers]));
    const tradeMap = new Map((tradeResult.data ?? []).map((trade: any) => [trade.id, trade.name_fr]));
    const nextLots = ((lotResult.data ?? []) as Lot[]).map((lot) => ({ ...lot, tradeName: tradeMap.get(lot.trade_id), acceptsOffers: availability.get(lot.id) === true }));
    const bid = bidResult.data?.find(b=>b.publication_id===id)||bidResult.data?.find(b=>b.publication_id==null);
    let nextVersion: any = null;
    const selectedRequestVersions = new Set<string>();
    if (bid) {
      const versions = await supabase.from('bid_versions').select('id,version_no,status,submitted_at,expires_at,publication_id,quote_valid_until,quote_terms,material_references').eq('bid_id', bid.id).order('version_no', { ascending: false }).limit(1);
      const candidate=versions.data?.[0];
      nextVersion=candidate&&(candidate.publication_id===id||(candidate.publication_id==null&&candidate.submitted_at&&candidate.submitted_at>=p.published_at))?candidate:null;
      if (nextVersion) {
        setValidUntil(nextVersion.quote_valid_until??''); setQuoteTerms(nextVersion.quote_terms??''); setMaterialReferences(nextVersion.material_references??'');
        const itemResult = await supabase.from('bid_items').select('id,request_version_id,price_millimes,duration_days,inclusions,exclusions').eq('bid_version_id', nextVersion.id);
        const nextLines: Record<string, OfferLine> = {};
        for (const item of itemResult.data ?? []) {
          selectedRequestVersions.add(item.request_version_id);
          nextLines[item.request_version_id] = { price: String(Number(item.price_millimes) / 1000), duration: String(item.duration_days), inclusions: item.inclusions ?? '', exclusions: item.exclusions ?? '' };
        }
        const quoteResult = await supabase.from('bid_quote_lines').select('*').eq('bid_version_id', nextVersion.id).order('position');
        if (!quoteResult.error) {
          const itemById=new Map((itemResult.data??[]).map(item=>[item.id,item.request_version_id])); const nextQuotes:Record<string,QuoteLine[]>={};
          for(const row of quoteResult.data??[]){const requestVersionId=itemById.get(row.bid_item_id);if(!requestVersionId)continue;(nextQuotes[requestVersionId]??=[]).push(quoteLineFromRow(row));}
          setQuoteLines(nextQuotes); setOnePrice(Object.fromEntries((itemResult.data ?? []).map(item => [item.request_version_id, !nextQuotes[item.request_version_id]])));
        }
        const [subLotResult, linkResult] = await Promise.all([
          supabase.from('bid_sub_lots').select('bid_item_id,node_key,position,title,scope,start_date,end_date,budget_millimes,official_sub_lot_id').eq('bid_version_id', nextVersion.id).order('position'),
          supabase.from('bid_sub_lot_links').select('pred_kind,pred_ref,succ_kind,succ_ref').eq('bid_version_id', nextVersion.id).order('created_at'),
        ]);
        if (!subLotResult.error) {
          const requestVersionByItem = new Map((itemResult.data ?? []).map(item => [item.id, item.request_version_id])); const nextSubLots: Record<string, SubLotDraft[]> = {};
          for (const row of subLotResult.data ?? []) { const requestVersionId = requestVersionByItem.get(row.bid_item_id); if (!requestVersionId) continue; (nextSubLots[requestVersionId] ??= []).push({ key: row.node_key, title: row.title, scope: row.scope ?? '', start: row.start_date ?? '', end: row.end_date ?? '', budget: row.budget_millimes == null ? '' : String(Number(row.budget_millimes) / 1000), officialId: row.official_sub_lot_id ?? '' }); }
          setSubLots(nextSubLots);
        }
        if (!linkResult.error) setSubLotLinks((linkResult.data ?? []).map((row: any) => ({ predKind: row.pred_kind, predRef: row.pred_ref, succKind: row.succ_kind, succRef: row.succ_ref })));
        setLines(nextLines);
        const itemIds = (itemResult.data ?? []).map(item => item.id);
        const results = itemIds.length ? await supabase.from('bid_item_results').select('id,bid_item_id,status').in('bid_item_id', itemIds).order('id', { ascending: false }) : { data: [], error: null };
        const latest = new Map<string, string>();
        for (const row of results.data ?? []) if (!latest.has(row.bid_item_id)) latest.set(row.bid_item_id, row.status);
        for (const lot of nextLots) { const item = itemResult.data?.find(item => item.request_version_id === lot.request_version_id); if (item) lot.result = latest.get(item.id); }
        const groups = await supabase.from('bid_groups').select('indivisible').eq('bid_version_id', nextVersion.id);
        setIndivisible((groups.data ?? []).some(group => group.indivisible));
        const documentResult = await supabase.from('bid_documents').select('id,original_name,size_bytes,status').eq('bid_version_id', nextVersion.id).order('created_at', { ascending: false });
        if (!documentResult.error) setDocuments((documentResult.data ?? []) as QuoteDocument[]);
      }
    }
    if (!nextVersion) {
      // Un devis neuf prend les habitudes écrites dans Paramètres ; tout reste modifiable.
      const mine = await preferencesOrNull(); setUsualTax(mine?.priceTax ?? undefined);
      if (mine?.quoteDays) setValidUntil(tunisDay(new Date(Date.now() + mine.quoteDays * 864e5)));
    }
    const referentResult = await supabase.rpc('bid_link_referents', { p_publication_id: id });
    setReferents(referentResult.error ? [] : ((referentResult.data ?? []) as Referent[]));
    setPublication(p); setLots(nextLots); setVersion(nextVersion);
    setSelected(nextVersion
      ? nextLots.filter(lot => selectedRequestVersions.has(lot.request_version_id)).map(lot => lot.id)
      : nextLots.filter(lot => lot.acceptsOffers).map(lot => lot.id));
    setLoading(false);
  }
  useEffect(() => { void load(); }, [id]);

  const deadline = publication?.submission_deadline ? new Date(publication.submission_deadline) : null;
  const closed = publication?.status !== 'published' || Boolean(deadline && deadline.getTime() <= Date.now()) || !lots.some(lot => lot.acceptsOffers);
  const canBid = canRespond(verificationStatus);
  const editable = canBid && !closed && (!version || version.status === 'draft');
  // Settings only hide new actions; existing content stays readable (A4). The server enforces.
  const settings = useMySettings('contractor', publication?.project_id ?? null);
  const pdfAllowed = settingAvailable(settings, 'bids.quote_pdf'), quoteLinesAllowed = settingAvailable(settings, 'bids.quote_lines');
  const subLotsAllowed = settingAvailable(settings, 'bids.proposed_sub_lots'), multiLotAllowed = settingAvailable(settings, 'bids.multi_lot');
  const maxUploadMb = Number(settings?.settings['uploads.max_file_mb']?.value ?? 20);
  useEffect(() => { if (!multiLotAllowed && editable && !version) { setSelected(current => current.length > 1 ? current.slice(0, 1) : current); setIndivisible(false); } }, [multiLotAllowed, editable, version]);
  const selectedLots = useMemo(() => lots.filter((lot) => selected.includes(lot.id)), [lots, selected]);
  // Un package indivisible n'existe qu'à partir de deux lots (#461) : passer sous ce seuil
  // désactive l'option, et le payload n'envoie jamais un package mono-lot.
  const packaged = indivisible && selectedLots.length >= 2;
  // Un lot dont le Client a listé les ouvrages se chiffre ouvrage par ouvrage, ou en un seul prix.
  const hasWorks = (lot: Lot) => Boolean(lot.works_scope?.length) && (quoteLinesAllowed || Boolean(quoteLines[lot.request_version_id]?.length));
  const byWork = (lot: Lot) => hasWorks(lot) && !onePrice[lot.request_version_id];
  const detailsOf = (lot: Lot): QuoteLine[] => byWork(lot) ? quoteRows(lot.works_scope ?? [], quoteLines[lot.request_version_id] ?? [], version ? undefined : usualTax) : hasWorks(lot) ? [] : quoteLines[lot.request_version_id] ?? [];
  function toggleLot(lotId: string, checked: boolean) {
    const next = checked ? (multiLotAllowed ? [...selected.filter(item => item !== lotId), lotId] : [lotId]) : selected.filter(item => item !== lotId);
    if (next.length < 2) setIndivisible(false);
    setSelected(next);
  }

  function updateLine(idKey: string, key: keyof OfferLine, value: string) { setLines((current) => ({ ...current, [idKey]: { price: current[idKey]?.price ?? '', duration: current[idKey]?.duration ?? '', inclusions: current[idKey]?.inclusions ?? '', exclusions: current[idKey]?.exclusions ?? '', [key]: value } })); }
  function updateQuoteLine(requestVersionId:string,lineId:string,patch:Partial<QuoteLine>){setQuoteLines(current=>({...current,[requestVersionId]:(current[requestVersionId]??[]).map(line=>line.id===lineId?{...line,...patch}:line)}));}
  async function getToken() { const { data } = await supabaseBrowser().auth.getSession(); if (!data.session) throw new Error('Session expirée.'); return data.session.access_token; }
  async function ensureDraft() {
    if (version?.id) return version.id as string;
    const token = await getToken();
    const response = await fetch('/api/bids', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ publication_id: id }) });
    const body = await response.json();
    if (!response.ok || !body.data?.id) throw new Error(body.error || 'Création du brouillon refusée.');
    setVersion(body.data);
    return body.data.id as string;
  }
  async function uploadQuote(file: File) {
    setUploading(true); setError(''); setMessage('');
    try {
      if (file.type !== 'application/pdf' || !file.name.toLowerCase().endsWith('.pdf')) throw new Error('Choisissez un fichier PDF.');
      if (file.size < 1 || file.size > maxUploadMb * 1024 * 1024) throw new Error(`Le PDF doit peser moins de ${maxUploadMb} Mo.`);
      const token = await getToken();
      const versionId = await ensureDraft();
      const prepare = await fetch('/api/documents/upload', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ bidVersionId: versionId, originalName: file.name, mimeType: file.type, sizeBytes: file.size }) });
      const prepared = await prepare.json();
      if (!prepare.ok) throw new Error(prepared.error || 'Préparation de l’envoi refusée.');
      const uploaded = await supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(prepared.data.path, prepared.data.token, file, { contentType: 'application/pdf' });
      if (uploaded.error) throw uploaded.error;
      const complete = await fetch('/api/documents/quote/complete', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ document_id: prepared.data.document.id }) });
      const completed = await complete.json();
      if (!complete.ok) throw new Error(completed.error || 'Le contrôle du PDF a échoué.');
      setMessage('Devis PDF joint et contrôlé. Il sera figé avec cette version lors de la soumission.');
      setDocuments(current=>[completed.data as QuoteDocument,...current.filter(document=>document.id!==completed.data.id)]);
    } catch (cause: any) { setError(cause?.message || 'Envoi du PDF impossible.'); } finally { setUploading(false); }
  }
  async function downloadQuote(documentId: string) {
    try { const token=await getToken(); const response=await fetch('/api/documents/download',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({document_id:documentId})}); const body=await response.json(); if(!response.ok)throw new Error(body.error||'Téléchargement refusé.'); window.open(body.data,'_blank','noopener,noreferrer'); } catch(cause:any){setError(cause?.message||'Téléchargement impossible.');}
  }
  async function deleteQuote(documentId: string) {
    setUploading(true); setError('');
    try { const token=await getToken(); const response=await fetch('/api/documents/quote/delete',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({document_id:documentId})}); const body=await response.json(); if(!response.ok)throw new Error(body.error||'Suppression refusée.'); setMessage('Devis PDF retiré du brouillon.'); setDocuments(current=>current.filter(document=>document.id!==documentId)); } catch(cause:any){setError(cause?.message||'Suppression impossible.');} finally {setUploading(false);}
  }
  async function save(submit: boolean) {
    const unpriced = submit ? selectedLots.filter(byWork).flatMap(detailsOf).filter(row => row.workId && !hasPrice(row)) : [];
    if (unpriced.length && selectedLots.every(lot => !byWork(lot) || detailsOf(lot).some(hasPrice)) && !await ask({ title: unpriced.length > 1 ? `Il manque ${unpriced.length} prix` : 'Il manque 1 prix', danger: false,
      text: unpriced.length > 1 ? `Sans prix, ces ouvrages ne seront pas dans votre devis : ${unpriced.map(row => row.designation).join(', ')}.` : `Sans prix, cet ouvrage ne sera pas dans votre devis : ${unpriced[0].designation}.`, confirm: 'Envoyer quand même', back: 'Compléter' })) return;
    setSaving(true); setError(''); setMessage('');
    try {
      if (!selectedLots.length) throw new Error('Sélectionnez au moins un lot.');
      if (closed) throw new Error('La date limite de ce DAO est dépassée.');
      const token = await getToken();
      const versionId = await ensureDraft();
      const itemIds: string[] = [];
      for (const lot of selectedLots) {
        const line = lines[lot.request_version_id];
        const works = byWork(lot), details = detailsOf(lot), detailedTotal = quoteTotal(details), manualPrice = decimalToMilli(line?.price ?? '');
        if (works) {
          if (!details.some(hasPrice)) throw new Error(`Mettez au moins un prix pour « ${lot.safe_title} ».`);
          if (!line?.duration) throw new Error(`Indiquez le délai pour « ${lot.safe_title} ».`);
        } else if (!line || (!details.length && manualPrice == null) || !line.duration || !line.inclusions.trim()) throw new Error(`Complétez le prix, le délai et la proposition technique pour « ${lot.safe_title} ».`);
        const quoteIssue = quoteProblem(details);
        if (quoteIssue) throw new Error(`« ${lot.safe_title} » : ${quoteIssue}`);
        const ownSubLots = subLots[lot.request_version_id] ?? [];
        const subLotIssue = subLotsProblem(ownSubLots, details.length ? detailedTotal : manualPrice);
        if (subLotIssue) throw new Error(`« ${lot.safe_title} » — ${subLotIssue}`);
        const itemResponse = await fetch('/api/bids/items', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ publication_id: id, version_id: versionId, publication_request_id: lot.id, price_millimes: details.length?detailedTotal:manualPrice, duration_days: Number(line.duration), inclusions: line.inclusions.trim() || 'Ouvrages détaillés dans le devis.', exclusions: line.exclusions || null }) });
        const itemBody = await itemResponse.json();
        if (!itemResponse.ok) throw new Error(itemBody.error || 'Enregistrement de la ligne refusé.');
        itemIds.push(itemBody.data.id);
        const quoteResponse=await fetch('/api/bids/quote/lines',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({bid_item_id:itemBody.data.id,lines:quotePayload(details,submit)})});
        const quoteBody=await quoteResponse.json();if(!quoteResponse.ok)throw new Error(quoteBody.error||'Enregistrement du devis détaillé refusé.');
        const subLotResponse = await fetch('/api/bids/sub-lots', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ bid_item_id: itemBody.data.id, sub_lots: subLotsPayload(ownSubLots) }) });
        const subLotBody = await subLotResponse.json(); if (!subLotResponse.ok) throw new Error(subLotBody.error || 'Enregistrement des sous-lots refusé.');
      }
      const selectedKeys = new Set(selectedLots.flatMap(lot => (subLots[lot.request_version_id] ?? []).map(item => item.key)));
      const linkIssue = linksProblem(subLotLinks, selectedKeys);
      if (linkIssue) throw new Error(linkIssue);
      const linksResponse = await fetch('/api/bids/sub-lot-links', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ version_id: versionId, links: linksPayload(subLotLinks) }) });
      const linksBody = await linksResponse.json(); if (!linksResponse.ok) throw new Error(linksBody.error || 'Enregistrement des enchaînements refusé.');
      const metadataResponse=await fetch('/api/bids/quote/metadata',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({version_id:versionId,valid_until:validUntil||null,terms:quoteTerms||null,material_references:materialReferences||null})}); const metadataBody=await metadataResponse.json();if(!metadataResponse.ok)throw new Error(metadataBody.error||'Enregistrement des informations du devis refusé.');
      const packageResponse = await fetch('/api/bids/package', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ version_id: versionId, indivisible: packaged, item_ids: itemIds }) });
      const packageBody = await packageResponse.json();
      if (!packageResponse.ok) throw new Error(packageBody.error || 'Configuration du package refusée.');
      if (submit) {
        const submitResponse = await fetch('/api/bids/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ version_id: versionId }) });
        const submitBody = await submitResponse.json();
        if (!submitResponse.ok) throw new Error(submitBody.error || 'Soumission de l’offre refusée.');
        setVersion(submitBody.data); setMessage('Votre offre a été soumise. Elle est maintenant figée et visible par le client selon ses droits.');offerAlerts('offre');
      } else setMessage('Brouillon enregistré. Vous pouvez encore le modifier avant la soumission.');
      await load();
    } catch (cause: any) { setError(cause?.message || 'Une erreur est survenue.'); } finally { setSaving(false); }
  }
  async function startNewVersion() {
    setSaving(true); setError(''); setMessage('');
    try {
      if (closed) throw new Error('La date limite de ce DAO est dépassée.');
      const token = await getToken();
      const response = await fetch('/api/bids', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ publication_id: id }) });
      const body = await response.json();
      if (!response.ok || !body.data?.id) throw new Error(body.error || 'Nouvelle version refusée.');
      setVersion(body.data); setLines({}); setIndivisible(false); setSubLots({}); setSubLotLinks([]); setMessage('Nouvelle version de votre offre prête à compléter.');
    } catch (cause: any) { setError(cause?.message || 'Une erreur est survenue.'); } finally { setSaving(false); }
  }
  async function withdrawOffer(){
    if(!version?.id||!await ask({title:'Retirer cette offre ?',text:'Le Client ne pourra plus la choisir. Vous pourrez en préparer une nouvelle tant que le DAO est ouvert.',confirm:'Retirer l’offre'}))return;
    setSaving(true);setError('');setMessage('');
    try{const token=await getToken();const response=await fetch('/api/bids/withdraw',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({version_id:version.id})});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'Le retrait de cette offre a été refusé.');setMessage('Offre retirée. Son contenu reste conservé dans votre historique.');await load()}catch(cause:any){setError(cause?.message||'Une erreur est survenue.')}finally{setSaving(false)}
  }

  if (loading) return <section aria-busy="true" className="mx-auto max-w-6xl space-y-4"><span className="sr-only">Chargement du DAO…</span><div className="h-36 animate-pulse rounded-2xl bg-black/5" /><div className="h-56 animate-pulse rounded-2xl bg-black/5" /></section>;
  if (!publication) return <section className="mx-auto max-w-6xl"><p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{error || 'DAO indisponible.'}</p></section>;
  const hint = closed ? null : deadlineHint(deadline);
  const totalMillimes = selectedLots.reduce((sum, lot) => { const details = detailsOf(lot); return sum + (details.length ? quoteTotal(details) : decimalToMilli(lines[lot.request_version_id]?.price ?? '') ?? 0); }, 0);
  const missing = selectedLots.filter(byWork).flatMap(detailsOf).filter(row => row.workId && !hasPrice(row)).length;
  const taxes = new Set(selectedLots.map(lot => detailsOf(lot)[0]?.tax)), tax = taxes.size === 1 ? { ht: ' HT', ttc: ' TTC' }[[...taxes][0] ?? ''] ?? '' : '';
  // Un seul lot chiffré par ouvrage : son délai se place à côté du total.
  const footerLot = selectedLots.length === 1 && byWork(selectedLots[0]) ? selectedLots[0] : null;
  const lineOf = (lot: Lot) => lines[lot.request_version_id] ?? { price: '', duration: '', inclusions: '', exclusions: '' };
  const delay = (lot: Lot) => <label className={fieldLabel}>Délai (jours)<input className={`${field} max-w-xs tabular-nums`} type="number" inputMode="numeric" min="1" step="1" disabled={!editable} value={lineOf(lot).duration} onChange={event => updateLine(lot.request_version_id, 'duration', event.target.value)} placeholder="Ex. 21" /></label>;
  const longest = selectedLots.reduce((max, lot) => Math.max(max, Number(lines[lot.request_version_id]?.duration) || 0), 0);
  const facts: [typeof Hammer, string, string][] = [
    [Hammer, 'Type de projet', projectTypeLabel[publication.project_type] ?? 'Autre'],
    ...(publication.surface_m2 ? [[Ruler, 'Surface', `${publication.surface_m2} m²`] as [typeof Hammer, string, string]] : []),
    [Wallet, 'Budget indicatif', formatTnd(publication.indicative_budget_millimes)],
    [CalendarDays, 'Démarrage souhaité', publication.desired_start_date ? new Date(publication.desired_start_date).toLocaleDateString('fr-TN', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Dès que possible'],
    ...(deadline ? [[CalendarClock, 'Réponse avant le', deadline.toLocaleString('fr-TN', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })] as [typeof Hammer, string, string]] : []),
  ];
  return <section className="mx-auto max-w-6xl space-y-3.5">{confirmDialog}
    <ProjectHero slim as="h1" photo="/simulateur/construire.webp" title="Mon devis" back={{ href: '/app/artisan', label: 'DAO disponibles' }}><span>{publication.safe_title}</span>{hint && <> · <span>{hint.text}</span></>}</ProjectHero>
    <SupplyCard projectId={publication.project_id} />
    <DeckCard label="Le chantier">
      <div className="flex flex-wrap items-center gap-2"><Badge>{visibilityLabel[publication.visibility] ?? 'DAO'}</Badge><Badge tone={closed ? 'red' : 'teal'}>{closed ? 'Fermé' : 'Ouvert'}</Badge></div>
      {publication.safe_description && <p className="max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-ink/70">{publication.safe_description}</p>}
      <dl className="flex flex-wrap gap-x-8 gap-y-2.5">{facts.map(([Icon, label, value]) => <div key={label} className="min-w-0"><dt className="flex items-center gap-1.5 text-xs text-[#5E584F]"><Icon aria-hidden="true" size={13} />{label}</dt><dd className="break-words text-sm font-bold text-ink">{value}</dd></div>)}</dl>
      <div className="border-t border-deck-line pt-3"><h2 className="text-lg font-bold text-ink">Lots publiés</h2>{lots.length > 1 && <p className="text-sm text-[#5E584F]">Cochez les lots auxquels vous souhaitez répondre.</p>}</div>
      <div className="space-y-3">{lots.map((lot) => { const checked = selected.includes(lot.id); return <article key={lot.id} className={`rounded-field border p-3.5 transition ${checked ? 'border-vif/40 bg-deck-open/40' : 'border-deck-line'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-teal">{lot.tradeName ?? 'Métier'}</p><h3 className="mt-1 break-words text-lg font-bold text-ink">{lot.safe_title}</h3></div>
          <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-field border px-3.5 text-sm font-semibold transition has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${checked ? 'border-teal/40 bg-white text-teal' : 'border-black/10 bg-white text-ink'}`}><input type="checkbox" className="h-5 w-5 accent-teal" checked={checked} disabled={!editable || !lot.acceptsOffers} onChange={(event) => toggleLot(lot.id, event.target.checked)} /> Répondre à ce lot</label></div>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-black/65">{lot.safe_scope}</p>
        {lot.acceptsOffers&&<Link href={`/app/messages?onglet=rfi&lot=${encodeURIComponent(lot.id)}&nouvelle=1`} className="mt-1 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-teal hover:underline"><HelpCircle aria-hidden="true" size={16}/>Poser une question technique</Link>}
        {lot.technical_scope?.map((s:any)=><div key={s.id} className="mt-3 border-l-2 border-teal/25 pl-3"><h4 className="font-semibold text-ink">{s.title}</h4><p className="text-sm text-black/65">{s.scope}</p>{s.budget_millimes!=null&&<p className="text-sm font-medium tabular-nums">{formatMillimes(s.budget_millimes)}</p>}</div>)}
        {!(checked && editable && byWork(lot)) && <PublishedWorks works={lot.works_scope} subLots={lot.technical_scope} />}
        {(!lot.acceptsOffers || lot.result) && <div className="mt-3 flex flex-wrap items-center gap-2">{!lot.acceptsOffers && <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-black/60"><Lock aria-hidden="true" size={14} />Lot fermé aux nouvelles offres</p>}{lot.result === 'not_selected' && <Badge>Non retenue</Badge>}{lot.result === 'selected' && <Badge tone="teal">Offre retenue</Badge>}</div>}
      </article>; })}</div></DeckCard>
    {error&&<p ref={errorRef} tabIndex={-1} role="alert" className="scroll-mt-24 rounded-field bg-red-50 px-4 py-3 text-sm text-red-700 outline-none focus:ring-4 focus:ring-red-100">{error}</p>}{message&&<p role="status" className="rounded-field bg-teal/10 px-4 py-3 text-sm font-medium text-teal">{message}</p>}
    {version?.status === 'submitted' ? <DeckCard label="Offre envoyée"><div className="flex items-start gap-3"><CheckCircle2 aria-hidden="true" size={24} className="shrink-0 text-teal" /><div><h2 className="text-xl font-bold text-ink">Offre envoyée</h2><p className="mt-1 text-sm text-black/60">Version {version.version_no} soumise le {new Date(version.submitted_at).toLocaleString('fr-TN', { hourCycle: 'h23' })}. Le contenu est désormais figé.</p></div></div><div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">{canBid && !closed && <StaffButton className="min-h-11" disabled={saving} onClick={() => void startNewVersion()}>Préparer une nouvelle version</StaffButton>}{lots.some(lot=>lot.result==='selected')?<div className="w-full space-y-3"><p className="text-sm font-semibold text-teal">Cette offre attribuée ne peut plus être retirée.</p><p className="text-sm text-black/60">Un empêchement ? <Link href="/app/messages" className="font-semibold text-teal underline">Écrivez au Client</Link> : lui seul peut annuler l’attribution.</p>{publication&&<AgreementLinks projectId={publication.project_id} />}{publication&&<Link href={`/app/native-execution/${publication.project_id}?section=journal`} className="flex min-h-14 items-center gap-3 rounded-field border border-black/[0.08] bg-white px-4 py-3 transition hover:border-teal/50"><Hammer aria-hidden="true" size={20} className="shrink-0 text-teal" /><span className="min-w-0 flex-1"><span className="block text-sm font-bold text-ink">Suivi du chantier de votre lot</span><span className="block text-xs text-black/55">Déclarez interventions, avancement et quantités ; le Client les consulte.</span></span></Link>}</div>:<ToolButton className={danger} disabled={saving} onClick={()=>void withdrawOffer()}>Retirer l’offre</ToolButton>}</div></DeckCard>
    : version?.status==='withdrawn'?<DeckCard label="Offre retirée"><h2 className="text-xl font-bold text-ink">Offre retirée</h2><p className="mt-1 text-sm text-black/60">La version {version.version_no} reste conservée dans votre historique.</p>{canBid&&!closed&&<StaffButton className="mt-4 min-h-11" disabled={saving} onClick={()=>void startNewVersion()}>Préparer une nouvelle version</StaffButton>}</DeckCard>
    : !canBid ? <DeckCard label="Offres indisponibles"><h2 className="text-xl font-bold text-ink">Offres indisponibles pour ce profil</h2><p className="mt-2 text-sm text-black/60">Votre profil est suspendu ou à corriger. Vous pouvez continuer à consulter les informations publiques de ce DAO.</p><a href="/app/profile#professional-profile" className="mt-4 inline-flex min-h-11 items-center rounded-field bg-teal px-4 text-sm font-semibold text-white transition hover:bg-tealdark">Voir mon profil professionnel</a></DeckCard>
    : <div className="space-y-3.5" onChange={() => setDirty(true)}>
      {!multiLotAllowed && lots.length > 1 && editable && <p className="text-sm text-black/55">Un seul lot par offre pour ce dossier. {RESTRICTED_MESSAGE}</p>}
      {selectedLots.length === 0 && <p className="rounded-panel border border-dashed border-deck-line px-4 py-6 text-center text-sm text-black/55">Cochez au moins un lot ci-dessus pour préparer votre offre.</p>}
      {selectedLots.map(lot => { const key = lot.request_version_id, line = lineOf(lot), works = byWork(lot), details = detailsOf(lot), detailTotal = quoteTotal(details);
        const inclusions = <label className={fieldLabel}>Proposition technique / inclusions<textarea disabled={!editable} value={line.inclusions} onChange={event => updateLine(key, 'inclusions', event.target.value)} className={`${area} min-h-24`} placeholder="Fournitures, main-d’œuvre, essais, nettoyage…" /></label>;
        return <DeckCard key={lot.id} label={`Prix du lot ${lot.safe_title}`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-bold text-ink"><LotTitle title={lot.safe_title} /></h3>
        {hasWorks(lot) && <div role="group" aria-label="Façon de chiffrer" className="flex gap-2">{([[false, 'Prix par ouvrage'], [true, 'Un seul prix']] as const).map(([one, text]) => <button key={text} type="button" disabled={!editable} aria-pressed={works !== one} onClick={() => { setDirty(true); setOnePrice(current => ({ ...current, [key]: one })); }} className={`min-h-9 rounded-chip border px-3 text-[13px] font-semibold ${works !== one ? 'border-vif bg-vif text-white' : 'border-deck-line text-ink hover:bg-sand'}`}>{text}</button>)}</div>}</div>
      {works ? <><QuoteByWork rows={details} editable={editable} canAdd={quoteLinesAllowed} onChange={rows => { setDirty(true); setQuoteLines(current => ({ ...current, [key]: rows })); }} />{lot !== footerLot && delay(lot)}</>
      : <><div className="grid gap-3 sm:grid-cols-2"><label className={fieldLabel}>Prix proposé (TND)<input className={`${field} max-w-xs tabular-nums`} type="text" inputMode="decimal" disabled={!editable || details.length > 0} value={details.length ? String(detailTotal / 1000) : line.price} onChange={event => updateLine(key, 'price', event.target.value)} placeholder="Ex. 18500.000" />{details.length > 0 && <span className="mt-1 block text-xs text-black/50">Calculé automatiquement depuis les postes.</span>}</label>{delay(lot)}</div>{inclusions}</>}
      <details className={fold} open={(!works && details.length > 0) || (subLots[key]?.length ?? 0) > 0 || Boolean(line.exclusions) || undefined}><summary className={foldTitle}>{works ? 'Compléments facultatifs du lot : inclusions, exclusions, sous-lots' : hasWorks(lot) ? 'Détailler ce lot (facultatif) : sous-lots, exclusions' : 'Détailler ce lot (facultatif) : postes, sous-lots, exclusions'}<ChevronDown aria-hidden="true" size={16} className="ml-auto shrink-0 text-ink/55 transition group-open:rotate-180" /></summary><div className="space-y-3 border-t border-deck-line p-3 sm:p-4">
      {works && inclusions}
      {!hasWorks(lot) && <div className="rounded-field bg-sand/50 p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-bold text-ink">Postes du devis détaillé</h4><p className="text-xs text-black/50">Facultatif. Le total des postes devient le prix du lot.</p></div>{editable && quoteLinesAllowed && <ToolButton onClick={() => { setDirty(true); setQuoteLines(current => ({ ...current, [key]: [...(current[key] ?? []), emptyQuoteLine()] })); }}><Plus aria-hidden="true" size={15} />Ajouter un poste</ToolButton>}</div>
      {details.length>0&&<div className="mt-3 space-y-3">{details.map((detail,index)=><div key={detail.id} className="grid min-w-0 gap-2 rounded-field bg-white p-3 md:grid-cols-12"><label className="min-w-0 text-xs font-semibold md:col-span-2">Catégorie<select className={area} disabled={!editable} value={detail.section} onChange={e=>updateQuoteLine(lot.request_version_id,detail.id,{section:e.target.value as QuoteLine['section']})}><option value="materials">Matériaux</option><option value="labor">Main-d’œuvre</option><option value="other">Autre</option></select></label><label className="min-w-0 text-xs font-semibold md:col-span-3">Désignation<input className={field} disabled={!editable} value={detail.designation} onChange={e=>updateQuoteLine(lot.request_version_id,detail.id,{designation:e.target.value})}/></label><label className="min-w-0 text-xs font-semibold md:col-span-1">Unité<input className={field} disabled={!editable} value={detail.unit} onChange={e=>updateQuoteLine(lot.request_version_id,detail.id,{unit:e.target.value})}/></label><label className="min-w-0 text-xs font-semibold md:col-span-2">Quantité<input className={field} inputMode="decimal" disabled={!editable} value={detail.quantity} onChange={e=>updateQuoteLine(lot.request_version_id,detail.id,{quantity:e.target.value})}/></label><label className="min-w-0 text-xs font-semibold md:col-span-2">PU TND<input className={field} inputMode="decimal" disabled={!editable} value={detail.unitPrice} onChange={e=>updateQuoteLine(lot.request_version_id,detail.id,{unitPrice:e.target.value})}/></label><div className="flex min-w-0 items-end justify-between gap-2 md:col-span-2"><span className="min-w-0 pb-2 text-xs font-bold tabular-nums">{formatTnd(lineTotal(detail))}</span>{editable&&<button type="button" aria-label={`Supprimer le poste ${index+1}`} className="mb-1 shrink-0 rounded-lg p-2 text-red-700 hover:bg-red-50" onClick={()=>setQuoteLines(current=>({...current,[lot.request_version_id]:current[lot.request_version_id].filter(item=>item.id!==detail.id)}))}><Trash2 size={15}/></button>}</div></div>)}<p className="text-right text-sm font-bold tabular-nums text-ink">Total du lot : {formatTnd(detailTotal)}</p></div>}</div>}
      <SubLotsEditor lotTitle={lot.safe_title} items={subLots[lot.request_version_id] ?? []} editable={editable && subLotsAllowed} priceMillimes={details.length ? detailTotal : decimalToMilli(line.price)} officialOptions={(lot.technical_scope ?? []).map((s: any) => ({ id: s.id, title: s.title }))} onChange={(next) => setSubLots(current => ({ ...current, [lot.request_version_id]: next }))} />
      <label className={fieldLabel}>Exclusions / variantes<textarea disabled={!editable} value={line.exclusions} onChange={(event) => updateLine(lot.request_version_id, 'exclusions', event.target.value)} className={`${area} min-h-20`} placeholder="Optionnel" /></label></div></details></DeckCard>; })}
      {selectedLots.length > 0 && <DeckCard label="Envoi du devis">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3"><div><p className="text-xs text-[#5E584F]">Total du devis{tax}</p><p className="text-2xl font-extrabold tabular-nums text-ink">{formatTnd(totalMillimes)}</p>{missing > 0 && <p className="text-[13px] font-semibold text-teal">Il manque {missing} prix</p>}{selectedLots.length > 1 && longest > 0 && <p className="text-xs text-black/50">Délai le plus long : {longest} jour{longest > 1 ? 's' : ''}</p>}</div>{footerLot && <div className="w-28">{delay(footerLot)}</div>}</div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto"><ToolButton disabled={saving || !editable} className="min-h-11 flex-1 justify-center" onClick={() => void save(false)}>{saving ? 'Enregistrement…' : 'Enregistrer'}</ToolButton><StaffButton disabled={saving || !editable} className="min-h-11 flex-1 gap-2 whitespace-nowrap" onClick={() => void save(true)}><Send aria-hidden="true" size={16} />Envoyer le devis</StaffButton></div></div>
      {selectedLots.length >= 2 && (multiLotAllowed || packaged) && <label className="flex min-h-11 items-start gap-3 rounded-field bg-clay/[0.06] px-3.5 py-3 text-sm text-ink"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-teal" checked={packaged} disabled={!editable} onChange={event => setIndivisible(event.target.checked)} /><span className="inline-flex items-start gap-1.5"><Package aria-hidden="true" size={15} className="mt-0.5 shrink-0 text-clay" />Tous les lots de cette offre ensemble, sans les séparer</span></label>}
      <details className={fold} open={documents.length>0||subLotLinks.length>0||Boolean(validUntil||materialReferences||quoteTerms)||undefined}><summary className={foldTitle}>Compléments facultatifs : devis PDF, enchaînements, validité, garantie<ChevronDown aria-hidden="true" size={16} className="ml-auto shrink-0 text-ink/55 transition group-open:rotate-180" /></summary><div className="space-y-4 border-t border-deck-line p-3 sm:p-4">
      <section className="rounded-field border border-deck-line p-4 sm:p-5" aria-labelledby="quote-pdf-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 id="quote-pdf-title" className="flex items-center gap-2 font-bold text-ink"><Paperclip aria-hidden="true" size={17} />Devis PDF</h3><p className="mt-1 text-sm text-black/55">Facultatif · PDF privé de {maxUploadMb} Mo maximum · lié uniquement à cette version.</p></div>{pdfAllowed||documents.length?null:<p className="text-sm text-black/55">{RESTRICTED_MESSAGE}</p>}{pdfAllowed&&<label className={`inline-flex min-h-11 items-center gap-2 rounded-field bg-white px-4 text-sm font-semibold text-ink ring-1 ring-inset ring-black/10 ${editable&&!uploading?'cursor-pointer hover:bg-sand':'cursor-not-allowed opacity-60'}`}><FileText aria-hidden="true" size={16}/>{uploading?'Contrôle du PDF…':documents.length?'Remplacer / ajouter':'Joindre un PDF'}<input className="sr-only" type="file" accept="application/pdf,.pdf" disabled={!editable||uploading} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void uploadQuote(file);}} /></label>}</div>
      {documents.length===0?(pdfAllowed&&<p className="mt-3 text-sm text-black/50">Aucun devis PDF joint — l’offre en ligne reste valide.</p>):<ul className="mt-3 space-y-2">{documents.map(document=><li key={document.id} className="flex flex-col gap-2 rounded-field bg-white p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{document.original_name}</p><p className="text-xs text-black/50">{(document.size_bytes/1024/1024).toFixed(2)} Mo · {document.status==='approved'?'PDF contrôlé':'Contrôle en cours'}</p></div><div className="flex gap-2"><ToolButton  onClick={()=>void downloadQuote(document.id)}><Download aria-hidden="true" size={15}/>Voir</ToolButton>{editable&&<ToolButton disabled={uploading} className={danger} onClick={()=>void deleteQuote(document.id)}><Trash2 aria-hidden="true" size={15}/>Retirer</ToolButton>}</div></li>)}</ul>}</section>
      <SubLotLinksEditor links={subLotLinks} editable={editable} referents={referents} ownNodes={selectedLots.flatMap(lot => (subLots[lot.request_version_id] ?? []).map(item => ({ key: item.key, title: item.title, lotTitle: lot.safe_title })))} onChange={setSubLotLinks} />
      <section className="grid gap-3 rounded-field border border-black/[0.08] p-4 sm:grid-cols-2"><label className={fieldLabel}>Validité annoncée du devis<input className={field} type="date" min={tunisDay()} disabled={!editable} value={validUntil} onChange={e=>setValidUntil(e.target.value)}/></label><label className={fieldLabel}>Matériaux / références<input className={field} disabled={!editable} value={materialReferences} onChange={e=>setMaterialReferences(e.target.value)} placeholder="Marques ou références proposées"/></label><label className={`${fieldLabel} sm:col-span-2`}>Conditions / garantie annoncées<textarea className={`${area} min-h-20`} disabled={!editable} value={quoteTerms} onChange={e=>setQuoteTerms(e.target.value)} placeholder="Conditions commerciales ou garantie, sans déduction fiscale automatique"/></label></section>
      </div></details>
      <p className="flex items-start gap-2 text-[13px] text-[#5E584F]"><Lock size={15} aria-hidden="true" className="mt-0.5 shrink-0" /><span>Seul le Client de ce chantier voit votre devis, avec l’équipe D.A.O.</span></p>
      </DeckCard>}
    </div>}
  </section>;
}
