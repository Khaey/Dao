import { simulatorProfile, type ProjectScale, type ProjectUsage } from '../project-profile/contract.js';
import { createHash } from 'node:crypto';
import { DomainError } from '../lib/errors.js';
import { cleanText, renderEmailHtml } from '../services/emailLayout.js';
import type { EmailConfiguration } from '../services/ResendEmailTransport.js';
import { SIMULATOR_CONSENT_VERSION, type Answers, type Report, type SimCatalog } from './contract.js';
import type { SimulationOrigin } from '../assistant/service.js';
import { governorateKey } from '../assistant/understanding.js';
import { SimulatorInputError, assistantDescription, exclusions, selectedWorkIds, simulate, validateAnswers } from './engine.js';
import { costRange, renderSimulationPdf } from './pdf.js';

type Rpc = { rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type Contact = { firstName: string; lastName: string; phone: string; email: string };
export type SimulatorMailer = {
  send(message: { from: string; to: string[]; subject: string; text: string; html: string; attachments: Array<{ filename: string; content: string }> }, config: EmailConfiguration, idempotencyKey: string): Promise<void>;
};

const NAME = /^[\p{L}][\p{L} .'’-]{0,79}$/u;
const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/;
export function validateContact(raw: unknown): Contact {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SimulatorInputError('Coordonnées invalides.');
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some(key => !['firstName', 'lastName', 'phone', 'email'].includes(key))) throw new SimulatorInputError('Champ inattendu dans les coordonnées.');
  const text = (value: unknown) => typeof value === 'string' ? cleanText(value) : '';
  const firstName = text(input.firstName), lastName = text(input.lastName);
  const phone = text(input.phone).replace(/[.\-()]/g, ' ').replace(/\s+/g, ' ').trim();
  const email = text(input.email).toLowerCase();
  if (!NAME.test(firstName)) throw new SimulatorInputError('Indiquez votre prénom.');
  if (!NAME.test(lastName)) throw new SimulatorInputError('Indiquez votre nom.');
  if (!/^\+?[0-9 ]{8,20}$/.test(phone) || phone.replace(/\D/g, '').length < 8) throw new SimulatorInputError('Indiquez un numéro de téléphone valide (8 chiffres au moins).');
  if (email.length > 254 || !EMAIL.test(email)) throw new SimulatorInputError('Indiquez une adresse e-mail valide.');
  return { firstName, lastName, phone, email };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export function reportEmail(input: { contact: Contact; reference: string; report: Report; publicUrl: string; from: string; pdf: Uint8Array }) {
  const { contact, report } = input;
  const cost = report.cost.status === 'unavailable' ? 'Coût : À préciser sur devis' : `Coût indicatif : ${costRange(report.cost)}`;
  const registerUrl = `${input.publicUrl}/simulateur/reprendre?ref=${encodeURIComponent(input.reference)}`;
  const text = [
    `Bonjour ${contact.firstName},`, '',
    `Voici le rapport complet de votre simulation D.A.O. (réf. ${input.reference}) : ${report.title}.`,
    `${cost}${report.cost.guide ? ' (repère national)' : ''}${exclusions(report.cost) ? `, ${exclusions(report.cost).toLowerCase()}` : ''}. Complexité : ${report.complexity.label}.`, '',
    'Le PDF joint détaille les lots, les durées par phase, les points à vérifier et les sources des prix.',
    'Estimation indicative, non contractuelle : seuls les devis des professionnels engagent un prix.', '',
    `Pour transformer cette simulation en chantier et recevoir des offres comparables : ${registerUrl}`, '',
    'Vous recevez cet e-mail car vous avez demandé ce rapport sur le simulateur D.A.O.',
  ].join('\n');
  const html = renderEmailHtml({
    title: 'Votre simulation D.A.O',
    preheader: `${report.title} — votre rapport complet en PDF.`,
    eyebrow: 'Simulation de projet',
    heading: 'Votre rapport complet est joint',
    greeting: `Bonjour ${contact.firstName},`,
    paragraphs: [['Voici le rapport PDF de votre simulation : lots, coût indicatif par poste, complexité, durées par phase, points à vérifier et sources des prix.']],
    card: { label: `Réf. ${input.reference}`, title: report.title, rows: [
      { label: 'Coût', value: report.cost.status === 'unavailable' ? 'À préciser sur devis' : [costRange(report.cost), exclusions(report.cost)].filter(Boolean).join(' · ') },
      { label: 'Complexité', value: `${report.complexity.label} (${report.complexity.level}/5)`, badge: true },
    ] },
    cta: { label: 'Créer mon chantier', url: registerUrl },
    ctaNote: 'Votre simulation devient un brouillon de chantier découpé en lots, que vous complétez avant de recevoir des offres.',
    footnotes: ['Estimation indicative, non contractuelle : seuls les devis des professionnels engagent un prix.'],
    reason: 'Vous recevez cet e-mail car vous avez demandé ce rapport sur le simulateur D.A.O.',
  });
  return { from: input.from, to: [contact.email], subject: 'Votre simulation D.A.O — rapport complet', text, html,
    attachments: [{ filename: `simulation-dao-${input.reference}.pdf`, content: base64(input.pdf) }] };
}

export class ResendSimulatorMailer implements SimulatorMailer {
  constructor(private readonly request: typeof fetch = fetch) {}
  async send(message: Parameters<SimulatorMailer['send']>[0], config: EmailConfiguration, idempotencyKey: string) {
    const response = await this.request('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error('Email not accepted');
    const result = await response.json();
    if (typeof result?.id !== 'string' || !result.id) throw new Error('Email not accepted');
  }
}

export class SimulatorService {
  constructor(
    private readonly publicDb: Rpc,
    private readonly serverDb: () => Rpc,
    private readonly mailer: SimulatorMailer,
    private readonly emailConfig: () => EmailConfiguration,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async catalog(): Promise<SimCatalog> {
    const { data, error } = await this.publicDb.rpc('btp_sim_catalog_v1');
    if (error || !data || !Array.isArray(data.lots)) throw new DomainError('Le simulateur est momentanément indisponible.', 'UNAVAILABLE');
    return data as SimCatalog;
  }

  /** Recalcule le rapport côté serveur : le navigateur ne fournit que les réponses. */
  async report(rawAnswers: unknown) {
    const answers = validateAnswers(rawAnswers);
    return { answers, report: simulate(await this.catalog(), answers) };
  }

  async requestReport(input: { answers: unknown; contact: unknown; consent: unknown; clientHash: string | null }) {
    if (input.consent !== true) throw new SimulatorInputError('Votre accord est nécessaire pour recevoir le rapport.');
    const contact = validateContact(input.contact);
    const config = this.emailConfig();
    const { answers, report } = await this.report(input.answers);
    const serialized = JSON.stringify(report);
    const created = this.now();
    const { data, error } = await this.serverDb().rpc('simulator_report_request_v1', { p_input: {
      ...contact, consentVersion: SIMULATOR_CONSENT_VERSION, consentedAt: created.toISOString(), answers, report,
      reportSha256: sha256(serialized), catalogVersion: report.catalogVersion, clientHash: input.clientHash,
    } });
    if (error?.code === 'P0001') throw new DomainError('Trop de demandes en peu de temps. Réessayez dans une heure.', 'RATE_LIMITED');
    if (error || !data?.id) throw new DomainError('La demande n’a pas pu être enregistrée. Réessayez dans un instant.', 'UNAVAILABLE');
    const pdf = renderSimulationPdf({ reference: data.reference, firstName: contact.firstName, createdAt: created, answers, report, publicUrl: config.publicUrl });
    try {
      await this.mailer.send(reportEmail({ contact, reference: data.reference, report, publicUrl: config.publicUrl, from: config.from, pdf }), config, `simulator-report/${data.id}`);
    } catch {
      await this.serverDb().rpc('simulator_report_mark_v1', { p_id: data.id, p_status: 'failed', p_error: 'envoi refusé' });
      throw new DomainError('Le rapport n’a pas pu être envoyé. Vérifiez votre adresse e-mail et réessayez.', 'EMAIL_DELIVERY');
    }
    await this.serverDb().rpc('simulator_report_mark_v1', { p_id: data.id, p_status: 'sent' });
    return { reference: data.reference as string, email: contact.email };
  }
}

/** Reprise après inscription : la simulation devient un brouillon de l'assistant BTP (#543). */
export async function claimSimulation(deps: {
  report: (answers: unknown) => Promise<{ answers: Answers; report: Report }>;
  governorates: () => Promise<Array<{ id: string; name_fr: string }>>;
  assistant: {
    analyze(actorId: string, input: { description: string; projectType: 'construction' | 'renovation'; governorateId: string | null; simulationOrigin?: SimulationOrigin }): Promise<any>;
    edit(actorId: string, input: any): Promise<any>;
    profile?(actorId: string, draftId: string, usageCode: ProjectUsage, scaleCode: ProjectScale): Promise<any>;
  };
  answersByReference?: (reference: string) => Promise<unknown>;
  contextByReference?: (reference: string) => Promise<{
    reference: string; catalogVersion: string | null; reportSha256: string;
    selectedWorkIds: string[];
  }>;
}, actorId: string, input: { answers?: unknown; reference?: string }) {
  let raw = input.answers;
  let original: Awaited<ReturnType<NonNullable<typeof deps.contextByReference>>> | null = null;
  let reference: string | null = null;
  if (input.reference !== undefined) {
    if (typeof input.reference !== 'string' || !/^SIM-\d{6}-[A-Z0-9]{5}$/i.test(input.reference) || !deps.answersByReference) throw new SimulatorInputError('Référence de simulation invalide.');
    reference = input.reference.toUpperCase();
    raw = await deps.answersByReference(reference);
    if (!deps.contextByReference) throw new SimulatorInputError('Provenance du rapport indisponible : aucune reprise silencieuse.');
    original = await deps.contextByReference(reference);
  }
  const { answers, report } = await deps.report(raw);
  const recomputed = [...new Set(selectedWorkIds(report))].sort();
  const previous = original ? [...new Set(original.selectedWorkIds)].sort() : [];
  const addedWorkIds = original ? recomputed.filter(id => !previous.includes(id)) : [];
  const removedWorkIds = original ? previous.filter(id => !recomputed.includes(id)) : [];
  const recomputedReportSha256 = sha256(JSON.stringify(report));
  const simulationOrigin: SimulationOrigin = {
    sourceReference: reference,
    sourceReportSha256: original?.reportSha256 ?? null,
    sourceCatalogVersion: original?.catalogVersion ?? null,
    recomputedCatalogVersion: report.catalogVersion ?? null,
    recomputedReportSha256,
    addedWorkIds, removedWorkIds,
    changed: original ? (original.catalogVersion !== report.catalogVersion ||
      original.reportSha256 !== recomputedReportSha256 ||
      addedWorkIds.length > 0 || removedWorkIds.length > 0) : null,
    answers,
  };
  // A historical claim must not create even a draft with a different set of
  // selected works. Catalog/hash-only drift still goes to explicit review.
  if (original && (addedWorkIds.length || removedWorkIds.length))
    throw new SimulatorInputError('Les ouvrages de la simulation enregistrée ont évolué. Relancez la simulation pour confirmer son périmètre.');
  const governorateId = answers.governorate ? (await deps.governorates()).find(g => governorateKey(g.name_fr) === governorateKey(answers.governorate!))?.id ?? null : null;
  let draft = await deps.assistant.analyze(actorId, { description: assistantDescription(answers, report), projectType: answers.kind === 'renovation' ? 'renovation' : 'construction', governorateId, simulationOrigin });
  const wanted = new Set(selectedWorkIds(report));
  const known = new Set(report.lots.flatMap(l => l.works.map(w => w.id)));
  for (const item of draft.proposal.items as Array<{ id: string; kind: string; selected: boolean }>) {
    if (item.kind !== 'work' || !known.has(item.id) || wanted.has(item.id) === item.selected) continue;
    draft = await deps.assistant.edit(actorId, { draftId: draft.draftId, expectedRevision: draft.revision, command: null, toggle: { itemId: item.id, selected: wanted.has(item.id) },
      projectType: null, governorateId: null, answer: null });
  }
  // #619 S2 : usage et échelle déduits des réponses (logement seulement), modifiables avant publication.
  const profile = simulatorProfile(answers);
  if (deps.assistant.profile && (profile.usageCode !== 'unspecified' || profile.scaleCode !== 'unspecified')) {
    await deps.assistant.profile(actorId, draft.draftId, profile.usageCode, profile.scaleCode);
  }
  return { draftId: draft.draftId as string, revision: draft.revision as number, simulationOrigin, ...profile };
}
