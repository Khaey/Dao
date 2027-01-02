// Carnet photo de la visite : lu dans le même carnet que le suivi, avec les images publiques de la démonstration.
import type { JournalEntry, JournalObservation, PhotoJournal } from '../lib/site-photos';
import { save, state } from './state';

type Row = Record<string, any>;
type Source = { project_id: string; lots: Row[]; events: Row[] };
export function photoJournal(source: Source, client: boolean, projectTitle: string, artisan: string, image: (documentId: string) => string | undefined, search: URLSearchParams): PhotoJournal {
  const lots = source.lots.filter(lot => client || lot.contractor_name === artisan || lot.can_write);
  const currentProgress = new Map<string, string>();
  for (const event of [...source.events].sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))) if (event.kind === 'progress' && !currentProgress.has(String(event.award_item_id))) currentProgress.set(String(event.award_item_id), String(event.id));
  const entries: JournalEntry[] = source.events.filter(event => event.evidence?.length && lots.some(lot => lot.award_item_id === event.award_item_id)).map(event => {
    const observations = state.answers[event.id] ?? [];
    const latest = [...observations].sort((a,b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    const agreementStatus = latest?.outcome === 'progress_confirmed' ? 'confirmed' : latest?.outcome === 'disputed' ? 'contested' : latest?.outcome === 'evidence_requested' ? 'evidence_requested' : event.kind === 'progress' ? 'pending' : 'not_started';
    return {
      id: event.id, createdAt: event.created_at, awardItemId: event.award_item_id, note: event.note, place: event.place ?? null,
      percent: event.kind === 'progress' ? event.percent : null, previousPercent: event.previous ?? null, observations,
      agreementStatus, officialPercent: state.officialProgress, isCurrentDeclaration: event.kind === 'progress' && currentProgress.get(String(event.award_item_id)) === String(event.id),
      photos: event.evidence.map((proof: Row) => ({ documentId: proof.document_id, mime: 'image/webp', name: 'Photo', url: state.photos?.[proof.document_id] ?? image(proof.document_id) ?? '/simulateur/chantier.webp' })),
    };
  });
  const one = search.get('event_id');
  return { projectId: source.project_id, projectTitle, role: client ? 'client' : 'contractor', next: null, entries: one ? entries.filter(entry => entry.id === one) : entries,
    lots: lots.map(lot => ({ awardItemId: lot.award_item_id, title: lot.title, contractorName: lot.contractor_name ?? artisan, canWrite: Boolean(lot.can_write), percent: state.officialProgress, declaredPercent: lot.latest_progress?.percent ?? null, agreementStatus: lot.latest_progress ? 'pending' : 'not_started', places: lot.can_write ? ['Séjour', 'Cuisine', 'Couloir'] : [] })) };
}

/** Rend la réponse, ou null si l'action n'est pas permise dans ce rôle. */
export function changePhotos(body: Row, client: boolean, writableLot: string, actor: string): Row | null {
  const at = new Date().toISOString();
  if (!client && body.action === 'upload' && body.awardItemId === writableLot) { const id = crypto.randomUUID(); return { documentId: id, path: id, token: 'visite' }; }
  if (!client && body.action === 'send' && body.awardItemId === writableLot) {
    const previous = state.progress;
    if (body.percent !== null) state.progress = Number(body.percent);
    state.events.unshift({ id: crypto.randomUUID(), created_at: at, actor_id: actor, award_item_id: writableLot, kind: body.percent === null ? 'intervention' : 'progress', percent: body.percent, previous, status: 'in_progress',
      note: body.note, place: body.place, evidence: body.documentIds.map((id: string) => ({ document_id: id, name: 'Photo', mime_type: 'image/webp', award_item_id: writableLot })), observations: [] });
    save(); return {};
  }
  if (client && body.action === 'answer') {
    const target = state.events.find(event => String(event.id) === String(body.eventId));
    const current = target && state.events.find(event => event.kind === 'progress' && event.award_item_id === target.award_item_id);
    if (body.outcome === 'progress_confirmed' && target && target.kind === 'progress' && current?.id === target.id) state.officialProgress = Number(target.percent ?? 0);
    const row: JournalObservation = { id: crypto.randomUUID(), createdAt: at, outcome: body.outcome, reason: body.reason, reply: null };
    state.answers = { ...state.answers, [body.eventId]: [...state.answers[body.eventId] ?? [], row] };
    save(); return {};
  }
  if (!client && body.action === 'reply') {
    state.answers = Object.fromEntries(Object.entries(state.answers).map(([id, rows]) => [id, rows.map(row => row.id === body.observationId ? { ...row, reply: { body: body.body, createdAt: at } } : row)]));
    save(); return {};
  }
  return null;
}
