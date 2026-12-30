'use client';
// #936 — Choix des matériaux : lecture et commandes. Droits, états et montants viennent de la base.
import { useCallback, useEffect, useState } from 'react';
import { WorkItemsError, workItemKey, workItemsApi } from '../components/work-items/workItemsApi';
import { formatMillimes } from './money';
import { supabaseBrowser } from './supabase-browser';

export type MaterialOption = { id: string; name: string; supplementMillimes: string; documentId: string | null; photoUrl?: string | null; advised: boolean };
export type MaterialChoice = {
  id: string; awardItemId: string; lotTitle: string; title: string; deadline: string | null; state: 'open' | 'chosen' | 'ordered' | 'more';
  round: number; chosenOptionId: string | null; request: string | null; createdAt: string; updatedAt: string; options: MaterialOption[];
  canChoose: boolean; canReopen: boolean; canOrder: boolean; canUndoOrder: boolean; canRepropose: boolean; canWithdraw: boolean;
};
export type MaterialLot = { awardItemId: string; title: string; viewerRole: 'client' | 'contractor' | 'observer' };
export type MaterialChoices = { projectId: string; lots: MaterialLot[]; choices: MaterialChoice[]; maxOptions: number; canPropose: boolean; choiceId?: string };

const API = '/api/projects/material-choices';
export const readMaterialChoices = (projectId: string) => workItemsApi<MaterialChoices>(`${API}?project_id=${encodeURIComponent(projectId)}`);
export const materialCommand = (body: Record<string, unknown> & { action: string }) =>
  workItemsApi<MaterialChoices>(API, { idempotencyKey: workItemKey(`mat-${body.action}`), ...body });

export type MaterialState = { status: 'loading' | 'ready' | 'forbidden' | 'error'; data: MaterialChoices | null; error: string; reload: () => Promise<void>; set: (data: MaterialChoices) => void };
export function useMaterialChoices(projectId: string): MaterialState {
  const [state, setState] = useState<Pick<MaterialState, 'status' | 'data' | 'error'>>({ status: 'loading', data: null, error: '' });
  const reload = useCallback(async () => {
    try { setState({ status: 'ready', data: await readMaterialChoices(projectId), error: '' }); }
    catch (e: any) { setState({ status: e instanceof WorkItemsError && e.status === 403 ? 'forbidden' : 'error', data: null, error: e?.message ?? 'Le choix des matériaux est momentanément indisponible. Réessayez dans un instant.' }); }
  }, [projectId]);
  useEffect(() => { void reload(); }, [reload]);
  const set = useCallback((data: MaterialChoices) => setState({ status: 'ready', data, error: '' }), []);
  return { ...state, reload, set };
}

export const chosenOption = (choice: MaterialChoice) => choice.options.find(option => option.id === choice.chosenOptionId);
export const deadlineDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
export function supplementLabel(millimes: string | bigint) {
  const value = BigInt(millimes), zero = BigInt(0);
  return value === zero ? 'Sans supplément' : `${value > zero ? '+' : '−'} ${formatMillimes(String(value > zero ? value : -value))}`;
}
/** « 150 », « 1 250,5 » ou « -80 » en TND → millimes entiers ; vide = sans supplément ; null si illisible. */
export function supplementToMillimes(text: string): string | null {
  const match = text.replace(/\s/g, '').replace(',', '.').replace('−', '-').match(/^([+-]?)(\d{0,9})(?:\.(\d{1,3}))?$/);
  if (!match || (match[1] && !match[2] && !match[3])) return null;
  const value = BigInt(match[2] || '0') * BigInt(1000) + BigInt((match[3] ?? '').padEnd(3, '0'));
  return String(match[1] === '-' ? -value : value);
}

/** Photo légère pour un téléphone : 1 600 px au plus, JPEG, sans la position GPS. */
export async function lightPhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url; await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight)), canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (blob?.type === 'image/jpeg') return blob;
  } catch { /* format illisible par ce navigateur */ } finally { URL.revokeObjectURL(url); }
  throw new Error('Cette photo ne peut pas être lue. Reprenez-la ou choisissez une image JPG ou PNG.');
}
export async function uploadMaterialPhoto(awardItemId: string, file: File, key: string): Promise<string> {
  const photo = await lightPhoto(file);
  const target = await workItemsApi<{ documentId: string; path: string; token: string | null }>(API, { action: 'upload', awardItemId, mime: photo.type, size: photo.size, idempotencyKey: key });
  if (target.token) {
    const { error } = await supabaseBrowser().storage.from('dao-private').uploadToSignedUrl(target.path, target.token, photo, { contentType: photo.type, upsert: true });
    if (error) throw new Error('La photo n’est pas arrivée. Vérifiez le réseau, puis réessayez.');
  }
  return target.documentId;
}
