'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { LocateFixed, MapPin, Search } from 'lucide-react';
import { locateDelegation, missingDelegations, placeLabel, searchPlaces, type Outlines, type Place, type TerritoryNames } from '../../../../../../dao-backend/src/territory/locate';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { cn } from '../../../../../lib/utils';
import { secondaryAction } from '../../_components/ProjectUi';
import { controlClass, Field } from './CreationUi';

type Row = { id: string; name_fr: string; name_ar: string | null; code?: string | null; governorate_id?: string; delegation_id?: string };
type Territory = { places: Place[]; byCode: Map<string, Place> };

let territory: Promise<Territory> | null = null;
/** Référentiel lu une seule fois, à la première utilisation. L'API rend 1 000 lignes au plus par lecture. */
function loadTerritory() {
  const read = async (table: 'governorates' | 'delegations' | 'localities', columns: string) => {
    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabaseBrowser().from(table).select(columns).order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...(data as unknown as Row[]));
      if (data.length < 1000) return rows;
    }
  };
  territory ??= Promise.all([read('governorates', 'id,name_fr,name_ar'), read('delegations', 'id,name_fr,name_ar,code,governorate_id'), read('localities', 'id,name_fr,name_ar,delegation_id'),
    // Noms INS : complète une base partielle. Sans eux, le référentiel de la base suffit.
    fetch('/geo/delegations-tn-noms.json').then(response => response.ok ? response.json() as Promise<TerritoryNames> : {}).catch(() => ({}))])
    .then(([governorates, delegations, localities, names]) => {
      const alias = (row: Row) => row.name_ar ? [row.name_ar] : [];
      const governorateOf = new Map(governorates.map(row => [row.id, { governorateId: row.id, governorate: row.name_fr, aliases: alias(row) } as Place]));
      const delegationOf = new Map<string, Place>(); const byCode = new Map<string, Place>();
      for (const row of delegations) {
        const parent = governorateOf.get(row.governorate_id!); if (!parent) continue;
        const place = { ...parent, delegationId: row.id, delegation: row.name_fr, aliases: alias(row) };
        delegationOf.set(row.id, place); const code = /^INS-(\d{4})$/.exec(row.code ?? '')?.[1]; if (code) byCode.set(code, place);
      }
      const inside = localities.flatMap(row => { const parent = delegationOf.get(row.delegation_id!); return parent ? [{ ...parent, localityId: row.id, locality: row.name_fr, aliases: alias(row) }] : []; });
      const missing = missingDelegations(names, [...governorateOf.values()], new Set(byCode.keys()));
      for (const [code, place] of missing) byCode.set(code, place);
      return { places: [...governorateOf.values(), ...delegationOf.values(), ...missing.values(), ...inside], byCode };
    }).catch(cause => { territory = null; throw cause; });
  return territory;
}

const position = () => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }));

const textLink = 'inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-sm font-semibold text-teal hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal';

/** Lieu nommé par la position mais absent de la base : à garder dans la précision privée, pour ne rien perdre. */
export const placePrecision = (place: Place | null) => place && !place.delegationId ? place.delegation ?? '' : '';

/**
 * « Où est le chantier ? » (#915) : la position de l'appareil ou un nom de lieu, puis le lieu trouvé et rien d'autre à remplir.
 * Position déjà autorisée sur cet appareil : le lieu se remplit seul. Les listes ne s'ouvrent qu'à la demande.
 */
export function LocationPicker({ id, place, onChange, error, governorateOnly = false }: { id: string; place: Place | null; onChange: (place: Place | null) => void; error?: string; governorateOnly?: boolean }) {
  const list = useId(); const input = useRef<HTMLInputElement>(null); const answered = useRef(false);
  const [canLocate, setCanLocate] = useState(false); const [busy, setBusy] = useState(false); const [listing, setListing] = useState(false);
  const [message, setMessage] = useState(''); const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [results, setResults] = useState<Place[] | null>(null); const [active, setActive] = useState(-1);
  useEffect(() => {
    if (!('geolocation' in navigator) || !window.isSecureContext) return;
    setCanLocate(true);
    if (!place) void navigator.permissions?.query({ name: 'geolocation' }).then(permission => { if (permission.state === 'granted' && !answered.current) void locate(true); }).catch(() => undefined);
    // Une seule fois, à l'ouverture : ensuite, la personne décide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (query.trim().length < 2) { setResults(null); return; }
    let current = true;
    const timer = setTimeout(() => void loadTerritory().then(data => { if (current) { setResults(searchPlaces(data.places, query)); setActive(-1); } })
      .catch(() => { if (current) setMessage('La recherche de lieu est indisponible. Vérifiez la connexion, puis réessayez.'); }), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);

  const change = (next: Place | null) => onChange(next && governorateOnly ? { governorateId: next.governorateId, governorate: next.governorate } : next);
  function pick(next: Place) { answered.current = true; change(next); setQuery(''); setResults(null); setListing(false); setMessage(''); }
  function type(text: string) { answered.current = true; setMessage(''); setQuery(text); }
  /** `alone` : recherche lancée sans appui, à l'ouverture. Hors de Tunisie, elle ne dit rien : personne n'a rien demandé. */
  async function locate(alone = false) {
    answered.current = false; setBusy(true); setMessage('');
    try {
      const [{ coords }, data, response] = await Promise.all([position(), loadTerritory(), fetch('/geo/delegations-tn.json')]);
      if (!response.ok) throw new Error('outlines');
      if (answered.current) return;
      const code = locateDelegation(await response.json() as Outlines, coords.latitude, coords.longitude);
      const found = code ? data.byCode.get(code) : undefined;
      if (found) pick(found);
      else if (code) setMessage('Votre position n’est pas dans une zone couverte. Écrivez la ville du chantier.');
      else if (!alone) setMessage('Vous êtes hors de Tunisie. Écrivez la ville du chantier.');
    } catch (cause) {
      if (!answered.current) setMessage((cause as GeolocationPositionError)?.code === 1 ? 'La localisation est bloquée sur cet appareil. Écrivez la ville du chantier.' : 'Position introuvable. Écrivez la ville du chantier.');
    } finally { setBusy(false); }
  }
  async function openLists() {
    answered.current = true; setMessage('');
    try { setPlaces((await loadTerritory()).places); setListing(true); }
    catch { setMessage('Les listes n’ont pas pu être chargées. Vérifiez la connexion, puis réessayez.'); }
  }

  if (place && !listing) return <div>
    <p className="text-sm font-semibold text-ink">Où est le chantier ?</p>
    <div role="status" data-testid="chosen-place" className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-teal/25 bg-teal/[0.06] py-1.5 pe-1.5 ps-4">
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink"><MapPin size={16} aria-hidden="true" className="shrink-0 text-teal" /><span className="min-w-0 break-words">{placeLabel(place)}</span></span>
      <button type="button" className={textLink} aria-label="Changer le lieu du chantier" onClick={() => { answered.current = true; onChange(null); setTimeout(() => input.current?.focus(), 0); }}>Changer</button>
    </div>
  </div>;

  const open = results !== null;
  const named = (items: Place[], name: (item: Place) => string) => items.sort((a, b) => name(a).localeCompare(name(b), 'fr'));
  const governorates = named(places.filter(item => !item.delegation), item => item.governorate);
  const delegations = named(places.filter(item => item.delegationId && !item.localityId && item.governorateId === place?.governorateId), item => item.delegation!);
  const localities = named(places.filter(item => item.localityId && item.delegationId === place?.delegationId), item => item.locality!);
  return <div className="space-y-3">
    <label htmlFor={id} className="block text-sm font-semibold text-ink">Où est le chantier ?</label>
    {canLocate && <button type="button" className={`${secondaryAction} w-full`} disabled={busy} onClick={() => void locate()}><LocateFixed size={16} aria-hidden="true" className="text-teal" />{busy ? 'Recherche de votre position…' : 'Utiliser ma position'}</button>}
    <div className="relative">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink/50" />
      <input ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={`${list}-list`} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${list}-${active}` : undefined}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
        className={cn(controlClass(error), 'ps-10')} autoComplete="off" value={query} placeholder={canLocate ? 'Ou écrivez la ville ou le quartier' : 'Écrivez la ville ou le quartier'} onChange={event => type(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') setResults(null);
          if (!results?.length) { if (event.key === 'Enter' && query) event.preventDefault(); return; }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(value => (value + (event.key === 'ArrowDown' ? 1 : value < 0 ? 0 : -1) + results.length) % results.length); }
          if (event.key === 'Enter') { event.preventDefault(); pick(results[Math.max(active, 0)]); }
        }} />
      {open && <ul id={`${list}-list`} role="listbox" aria-label="Lieux proposés" className="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-black/10 bg-white shadow-lg">
        {results.map((item, index) => <li key={placeLabel(item)} id={`${list}-${index}`} role="option" aria-selected={index === active}
          className={`cursor-pointer px-4 py-3 text-sm text-ink hover:bg-sand ${index === active ? 'bg-sand' : ''}`} onMouseDown={event => event.preventDefault()} onClick={() => pick(item)}>{placeLabel(item)}</li>)}
        {results.length === 0 && <li className="px-4 py-3 text-sm text-ink/65">Aucun lieu trouvé. Essayez la ville la plus proche.</li>}
      </ul>}
    </div>
    {error && <p id={`${id}-error`} className="text-xs font-medium text-red-700">{error}</p>}
    {message && <p role="status" className="text-sm text-ink/75">{message}</p>}
    {!listing ? <button type="button" className={`${textLink} -ms-2`} onClick={() => void openLists()}>Choisir dans une liste</button> : <div className="grid gap-4 sm:grid-cols-3">
      <Field id={`${id}-governorate`} label="Gouvernorat"><select id={`${id}-governorate`} aria-label="Gouvernorat" className={controlClass()} value={place?.governorateId ?? ''} onChange={event => change(governorates.find(item => item.governorateId === event.target.value) ?? null)}><option value="">Choisir…</option>{governorates.map(item => <option key={item.governorateId} value={item.governorateId}>{item.governorate}</option>)}</select></Field>
      {!governorateOnly && delegations.length > 0 && <Field id={`${id}-delegation`} label="Délégation" optional><select id={`${id}-delegation`} aria-label="Délégation" className={controlClass()} value={place?.delegationId ?? ''} onChange={event => change(delegations.find(item => item.delegationId === event.target.value) ?? governorates.find(item => item.governorateId === place?.governorateId) ?? null)}><option value="">Choisir…</option>{delegations.map(item => <option key={item.delegationId} value={item.delegationId}>{item.delegation}</option>)}</select></Field>}
      {!governorateOnly && place?.delegationId && localities.length > 0 && <Field id={`${id}-locality`} label="Localité" optional><select id={`${id}-locality`} aria-label="Localité" className={controlClass()} value={place.localityId ?? ''} onChange={event => change(localities.find(item => item.localityId === event.target.value) ?? delegations.find(item => item.delegationId === place.delegationId) ?? null)}><option value="">Choisir…</option>{localities.map(item => <option key={item.localityId} value={item.localityId}>{item.locality}</option>)}</select></Field>}
    </div>}
  </div>;
}
