'use client';
import { useState } from 'react';
import { Input } from '../ui';
import { professionalApi } from '../../lib/professionals';
import { StaffButton } from './PageChrome';

/** Date de fin lue sur l'attestation : à confirmer ou corriger avant d'approuver. */
export default function InsuranceDate({ file, run }: { file: { id: string; original_name: string; valid_until?: string | null }; run: (fn: () => Promise<any>) => Promise<void> }) {
  const [value, setValue] = useState(file.valid_until ?? '');
  return <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void run(() => professionalApi('insurance_expiry', { id: file.id, valid_until: value })); }}>
    <label className="text-sm font-semibold">Valable jusqu’au<Input type="date" min="2000-01-01" max="2100-12-31" value={value} onChange={e => setValue(e.target.value)} className="py-2" /></label>
    <StaffButton disabled={value === (file.valid_until ?? '')}>Enregistrer la date</StaffButton></form>;
}
