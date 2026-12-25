'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { LocateFixed, Search } from 'lucide-react';
import { locateDelegation, placeLabel, searchPlaces, type Outlines, type Place } from '../../../../../../dao-backend/src/territory/locate';
import { supabaseBrowser } from '../../../../../lib/supabase-browser';
import { cn } from '../../../../../lib/utils';
import { secondaryAction } from '../../_components/ProjectUi';
import { controlClass } from './CreationUi';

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
  territory ??= Promise.all([read('governorates', 'id,name_fr,name_ar'), read('delegations', 'id,name_fr,name_ar,code,governorate_id'), read('localities', 'id,name_fr,name_ar,delegation_id')])
    .then(([governorates, delegations, localities]) => {
      const alias = (row: Row) => row.name_ar ? [row.name_ar] : [];
      const governorateOf = new Map(governorates.map(row => [row.id, { governorateId: row.id, governorate: row.name_fr, aliases: alias(row) } as Place]));
      const delegationOf = new Map<string, Place>(); const byCode = new Map<string, Place>();
      for (const row of delegations) {
        const parent = governorateOf.get(row.governorate_id!); if (!parent) continue;
        const place = { ...parent, delegationId: row.id, delegation: row.name_fr, aliases: alias(row) };
        delegationOf.set(row.id, place); if (row.code) byCode.set(row.code, place);
      }
      const inside = localities.flatMap(row => { const parent = delegationOf.get(row.delegation_id!); return parent ? [{ ...parent, localityId: row.id, locality: row.name_fr, aliases: alias(row) }] : []; });
      return { places: [...governorateOf.values(), ...delegationOf.values(), ...inside], byCode };
    }).catch(cause => { territory = null; throw cause; });
  return territory;
}

const position = () => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }));

/** Aide facultative à la localisation (#915) : position de l'appareil, à la demande, ou nom de lieu à taper. Les listes restent disponibles. */
export function LocationAssist({ onPick }: { onPick: (place: Place) => void }) {
  const id = useId(); const input = useRef<HTMLInputElement>(null);
  const [canLocate, setCanLocate] = useState(false); const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''); const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null); const [active, setActive] = useState(-1);
  useEffect(() => setCanLocate('geolocation' in navigator && window.isSecureContext), []);
  useEffect(() => {
    if (query.trim().length < 2) { setResults(null); return; }
    let current = true;
    const timer = setTimeout(() => void loadTerritory().then(data => { if (current) { setResults(searchPlaces(data.places, query)); setActive(-1); } })
      .catch(() => { if (current) setMessage('La recherche de lieu est indisponible. Choisissez dans les listes.'); }), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);

  function pick(place: Place) { onPick(place); setQuery(''); setResults(null); setMessage(`Lieu choisi : ${placeLabel(place)}.`); }
  async function locate() {
    setBusy(true); setMessage('');
    try {
      const [{ coords }, data, response] = await Promise.all([position(), loadTerritory(), fetch('/geo/delegations-tn.json')]);
      if (!response.ok) throw new Error('outlines');
      const code = locateDelegation(await response.json() as Outlines, coords.latitude, coords.longitude);
      const place = code ? data.byCode.get(`INS-${code}`) : undefined;
      if (place) { onPick(place); setMessage(`Position trouvée : ${placeLabel(place)}. Vérifiez, puis continuez.`); }
      else { setMessage('Ce lieu n’est pas dans nos listes. Tapez le nom de la ville.'); input.current?.focus(); }
    } catch (cause) {
      setMessage((cause as GeolocationPositionError)?.code === 1 ? 'La localisation est bloquée sur cet appareil. Tapez le nom de la ville.' : 'Position introuvable. Tapez le nom de la ville.');
      input.current?.focus();
    } finally { setBusy(false); }
  }

  const open = results !== null;
  return <div className="space-y-3">
    {canLocate && <div>
      <button type="button" className={`${secondaryAction} w-full sm:w-auto`} disabled={busy} onClick={() => void locate()}><LocateFixed size={16} aria-hidden="true" />{busy ? 'Recherche de votre position…' : 'Je suis sur le chantier : utiliser ma position'}</button>
      <p className="mt-1.5 text-xs text-ink/65">Votre position reste sur votre appareil.</p>
    </div>}
    <div className="relative">
      <label htmlFor={id} className="text-sm font-semibold text-ink">Ville ou quartier</label>
      <div className="relative mt-1.5"><Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink/50" />
        <input ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          className={cn(controlClass(), 'ps-10')} autoComplete="off" value={query} placeholder="Ex. Sahloul" onChange={event => { setMessage(''); setQuery(event.target.value); }}
          onKeyDown={event => {
            if (event.key === 'Escape') setResults(null);
            if (!results?.length) { if (event.key === 'Enter' && query) event.preventDefault(); return; }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(value => (value + (event.key === 'ArrowDown' ? 1 : value < 0 ? 0 : -1) + results.length) % results.length); }
            if (event.key === 'Enter') { event.preventDefault(); pick(results[Math.max(active, 0)]); }
          }} /></div>
      {open && <ul id={`${id}-list`} role="listbox" aria-label="Lieux proposés" className="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-black/10 bg-white shadow-lg">
        {results.map((place, index) => <li key={place.localityId ?? place.delegationId ?? place.governorateId} id={`${id}-${index}`} role="option" aria-selected={index === active}
          className={`cursor-pointer px-4 py-3 text-sm text-ink hover:bg-sand ${index === active ? 'bg-sand' : ''}`} onMouseDown={event => event.preventDefault()} onClick={() => pick(place)}>{placeLabel(place)}</li>)}
        {results.length === 0 && <li className="px-4 py-3 text-sm text-ink/65">Aucun lieu trouvé. Choisissez dans les listes.</li>}
      </ul>}
    </div>
    {message && <p role="status" className="text-sm text-ink/75">{message}</p>}
  </div>;
}
