import { DomainError } from '../lib/errors.js';
import { cleanText, renderEmailHtml } from './emailLayout.js';

export const invitationEmailFailure = "L'invitation n'a pas pu être envoyée. Vous pouvez réessayer ou copier le lien.";
export type EmailConfiguration = { apiKey: string; from: string; publicUrl: string };
export type ProjectInvitationEmail = {
  to: string;
  recipientName: string | null;
  inviterName: string;
  title: string;
  location: string | null;
  principalLot: string | null;
  expectedRole: 'client' | 'contractor';
  url: string;
  expiresAt: string;
  invitationId: string;
};
export type EmailTransport = { sendProjectInvitationEmail(input: ProjectInvitationEmail, config: EmailConfiguration): Promise<void> };

function configurationError(): never {
  throw new DomainError('L’envoi par e-mail est momentanément indisponible. Vous pouvez copier le lien.', 'EMAIL_CONFIGURATION');
}
export function emailConfiguration(env: Record<string, string | undefined> = process.env): EmailConfiguration {
  const apiKey = env.RESEND_API_KEY?.trim();
  const configuredFrom = env.DAO_EMAIL_FROM?.trim();
  if (!apiKey || /\s/.test(apiKey) || !configuredFrom || !env.DAO_PUBLIC_URL) configurationError();
  const match = configuredFrom.match(/^(?:D\.A\.O\s*<([^<>\s]+)>|([^<>\s]+))$/);
  const address = match?.[1] || match?.[2];
  if (!address || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) configurationError();
  return { apiKey, from: `D.A.O <${address}>`, publicUrl: publicSiteUrl(env) };
}

export function publicSiteUrl(env: Record<string,string|undefined> = process.env) {
  if (!env.DAO_PUBLIC_URL) configurationError();
  let url: URL;
  try { url = new URL(env.DAO_PUBLIC_URL); } catch { configurationError(); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash || url.pathname !== '/') configurationError();
  return url.origin;
}

function inviterLabel(value: string) {
  const clean = cleanText(value);
  if (!clean || /^(utilisateur|participant d\.a\.o)$/i.test(clean)) return 'Un membre D.A.O';
  return clean;
}
function roleLabel(role: 'client' | 'contractor') {
  return role === 'contractor' ? 'Artisan / Entreprise' : 'Client';
}
function expiryLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  // French 24-hour clock (fr-TN rendered « 11:00 AM » in some ICU builds).
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Tunis',
    dateStyle: 'long',
    timeStyle: 'short',
    hourCycle: 'h23',
  }).format(date);
}

export function projectInvitationMessage(input: ProjectInvitationEmail, from: string) {
  const recipientName = input.recipientName ? cleanText(input.recipientName) : '';
  const inviterName = inviterLabel(input.inviterName);
  const title = cleanText(input.title);
  const location = input.location ? cleanText(input.location) : '';
  const principalLot = input.principalLot ? cleanText(input.principalLot) : '';
  const role = roleLabel(input.expectedRole);
  const expiry = expiryLabel(input.expiresAt);
  const greeting = recipientName ? `Bonjour ${recipientName},` : 'Bonjour,';
  const validity = expiry
    ? `Cette invitation est personnelle, valable 7 jours jusqu’au ${expiry} (heure de Tunis) et ne peut être utilisée qu’une seule fois.`
    : 'Cette invitation est personnelle, valable 7 jours et ne peut être utilisée qu’une seule fois.';

  const text = [
    greeting,
    '',
    `${inviterName} vous invite à rejoindre un chantier sur D.A.O.`,
    '',
    `Chantier : ${title}`,
    ...(principalLot ? [`Lot principal : ${principalLot}`] : []),
    ...(location ? [`Localisation : ${location}`] : []),
    `Votre rôle : ${role}`,
    '',
    'Rejoindre le chantier :',
    input.url,
    '',
    'Vous n’avez pas encore de compte ? Votre inscription est préparée depuis cette invitation : vérifiez vos informations, choisissez votre mot de passe et rejoignez le chantier.',
    '',
    validity,
    'Ne transférez pas ce lien : il est personnel et à usage unique.',
    '',
    'D.A.O',
    'Transparence · Précision · Confiance',
    '',
  ].join('\n');

  // #482: same content as before, now rendered by the shared D.A.O layout (single model for every e-mail).
  const html = renderEmailHtml({
    title: 'Invitation D.A.O',
    preheader: `${inviterName} vous invite à rejoindre le chantier ${title} sur D.A.O.`,
    eyebrow: 'Invitation au chantier',
    heading: 'Vous êtes invité à rejoindre un chantier',
    greeting,
    paragraphs: [[{ strong: inviterName }, ' vous invite à collaborer sur D.A.O.']],
    card: {
      label: 'Chantier', title,
      rows: [
        ...(principalLot ? [{ label: 'Lot principal', value: principalLot }] : []),
        ...(location ? [{ label: 'Localisation', value: location }] : []),
        { label: 'Votre rôle', value: role, badge: true },
      ],
    },
    cta: { label: 'Rejoindre le chantier', url: input.url },
    ctaNote: 'Pas encore de compte ? Votre inscription est préparée : vérifiez vos informations, choisissez votre mot de passe et rejoignez le chantier en quelques secondes.',
    footnotes: [validity, 'Ne transférez pas cet e-mail : le lien d’invitation est personnel et à usage unique.'],
    reason: 'Vous recevez cet e-mail car un membre D.A.O vous a invité sur un chantier.',
  });

  return {
    from,
    to: [input.to],
    subject: 'Invitation à rejoindre un chantier sur D.A.O',
    text,
    html,
  };
}

// A small server-only adapter; no SDK-wide coupling, persistence or logging.
// Resend replays accepted requests for 24h. Retry the same key/payload after
// network/429/5xx/concurrent-request failures; never record local success first.
// https://resend.com/docs/dashboard/emails/idempotency-keys
export class ResendEmailTransport implements EmailTransport {
  constructor(private readonly request: typeof fetch = fetch) {}
  async sendProjectInvitationEmail(input: ProjectInvitationEmail, config: EmailConfiguration) {
    try {
      const response = await this.request('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `project-invitation-email/${input.invitationId}` },
        body: JSON.stringify(projectInvitationMessage(input, config.from)),
      });
      if (!response.ok) throw new Error('Email not accepted');
      const result = await response.json();
      if (typeof result.id !== 'string' || !result.id) throw new Error('Email not accepted');
    } catch {
      // Never surface provider messages, request bodies, URLs, tokens or keys.
      throw new DomainError(invitationEmailFailure, 'EMAIL_DELIVERY');
    }
  }
}

// #619 C8 — rapport de situation envoyé par e-mail : même gabarit (emailLayout), même configuration et même appel Resend
// que l'invitation. Le lien est personnel (un lien par destinataire, révocable, avec expiration).
export type ProjectReportEmail = { to: string; title: string; url: string; expiresAt: string; amountsHidden: boolean; shareId: string };
export function projectReportMessage(input: ProjectReportEmail, from: string) {
  const title = cleanText(input.title) || 'Chantier';
  const validity = `Ce lien est personnel, en lecture seule, valable jusqu’au ${expiryLabel(input.expiresAt)}. Le propriétaire du chantier peut le révoquer à tout moment.`;
  const text = [
    'Bonjour,', '',
    `Le rapport de situation du chantier « ${title} » est disponible : ${input.url}`,
    input.amountsHidden ? 'Les montants ne sont pas affichés dans ce rapport.' : 'Le rapport comprend le budget attribué et les modifications acceptées.', '',
    validity, 'Information non contractuelle : aucune facture, dette ni paiement n’en découle.', '',
    'Vous recevez cet e-mail car le propriétaire du chantier vous a choisi comme destinataire du rapport.',
  ].join('\n');
  const html = renderEmailHtml({
    title: 'Rapport de situation D.A.O', preheader: `${title} — rapport de situation.`, eyebrow: 'Rapport de situation',
    heading: 'Le rapport de situation est disponible',
    paragraphs: [['Le propriétaire du chantier ', { strong: title }, ' partage avec vous son rapport de situation : budget, modifications acceptées et reports de dates avec leurs causes.']],
    card: { label: 'Chantier', title, rows: [{ label: 'Montants', value: input.amountsHidden ? 'Masqués' : 'Affichés' }] },
    cta: { label: 'Consulter le rapport', url: input.url },
    footnotes: [validity, 'Information non contractuelle : aucune facture, dette ni paiement n’en découle.'],
    reason: 'Vous recevez cet e-mail car le propriétaire du chantier vous a choisi comme destinataire du rapport.',
  });
  return { from, to: [input.to], subject: 'Rapport de situation d’un chantier sur D.A.O', text, html };
}
export async function sendProjectReportEmail(input: ProjectReportEmail, config: EmailConfiguration, request: typeof fetch = fetch) {
  try {
    const response = await request('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `project-report-email/${input.shareId}` },
      body: JSON.stringify(projectReportMessage(input, config.from)),
    });
    if (!response.ok) throw new Error('Email not accepted');
    const result = await response.json();
    if (typeof result.id !== 'string' || !result.id) throw new Error('Email not accepted');
  } catch { throw new DomainError('Le rapport n’a pas pu être envoyé par e-mail.', 'EMAIL_DELIVERY'); }
}

// #1014 — un Client confie une mission à un architecte ou à un bureau d'études qui n'a pas encore de compte. Aucun lien
// personnel : la mission l'attend dans son espace dès que cette adresse est confirmée.
export type MissionInvitationEmail = { invitationId: string; to: string; inviterName: string; title: string; missions: string[] };
export function missionInvitationMessage(input: MissionInvitationEmail, config: EmailConfiguration) {
  const title = cleanText(input.title) || 'Chantier', inviterName = inviterLabel(input.inviterName), missions = input.missions.join(', ');
  // Après le « # », l'adresse remplit le formulaire sans jamais être envoyée au serveur ni aux journaux.
  const url = `${config.publicUrl}/auth/register#mission=${encodeURIComponent(input.to)}`;
  const how = `Créez votre compte « Architecte / Bureau d’études » avec cette adresse, ${input.to}. La mission vous attend dans votre espace pendant 30 jours : vous l’acceptez ou la refusez.`;
  const text = ['Bonjour,', '', `${inviterName} souhaite vous confier une mission sur D.A.O.`, '', `Chantier : ${title}`, `Missions : ${missions}`, '', how, '', `Créer mon compte : ${url}`, '', 'D.A.O', ''].join('\n');
  const html = renderEmailHtml({
    title: 'Mission proposée sur D.A.O', preheader: `${inviterName} souhaite vous confier une mission sur ${title}.`, eyebrow: 'Mission proposée',
    heading: 'Un Client souhaite vous confier une mission', greeting: 'Bonjour,',
    paragraphs: [[{ strong: inviterName }, ' vous propose une mission sur son chantier.']],
    card: { label: 'Chantier', title, rows: [{ label: 'Missions', value: missions }] },
    cta: { label: 'Créer mon compte', url }, ctaNote: how,
    footnotes: ['Vous n’êtes pas concerné ? Ignorez cet e-mail, rien ne sera créé.'],
    reason: 'Vous recevez cet e-mail car un Client D.A.O a indiqué votre adresse pour une mission.',
  });
  return { from: config.from, to: [input.to], subject: 'Une mission vous est proposée sur D.A.O', text, html };
}
export async function sendMissionInvitationEmail(input: MissionInvitationEmail, config: EmailConfiguration, request: typeof fetch = fetch) {
  const response = await request('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `mission-invitation-email/${input.invitationId}` },
    body: JSON.stringify(missionInvitationMessage(input, config)),
  });
  if (!response.ok) throw new DomainError(invitationEmailFailure, 'EMAIL_DELIVERY');
}

// #1088 — un Artisan ou un Client demande un prix à son fournisseur habituel, qui n'a pas encore de compte. Aucun lien
// personnel : la demande l'attend dans son espace dès que cette adresse est confirmée.
export type SupplyInvitationEmail = { invitationId: string; to: string; inviterName: string; title: string };
export function supplyInvitationMessage(input: SupplyInvitationEmail, config: EmailConfiguration) {
  const title = cleanText(input.title) || 'Demande de prix', inviterName = inviterLabel(input.inviterName);
  const url = `${config.publicUrl}/auth/register#fournisseur=${encodeURIComponent(input.to)}`;
  const how = `Créez votre compte « Fournisseur / Loueur » avec cette adresse, ${input.to}. La demande vous attend dans votre espace pendant 30 jours : vous répondez avec votre prix, ou vous la refusez.`;
  const text = ['Bonjour,', '', `${inviterName} vous demande un prix sur D.A.O.`, '', `Demande : ${title}`, '', how, '', `Répondre à la demande : ${url}`, '', 'D.A.O', ''].join('\n');
  const html = renderEmailHtml({
    title: 'Demande de prix sur D.A.O', preheader: `${inviterName} vous demande un prix : ${title}.`, eyebrow: 'Demande de prix',
    heading: 'Un client vous demande un prix', greeting: 'Bonjour,',
    paragraphs: [[{ strong: inviterName }, ' vous demande un prix pour son chantier.']],
    card: { label: 'Demande', title, rows: [] },
    cta: { label: 'Répondre à la demande', url }, ctaNote: how,
    footnotes: ['Vous n’êtes pas concerné ? Ignorez cet e-mail, rien ne sera créé.'],
    reason: 'Vous recevez cet e-mail car un utilisateur de D.A.O a indiqué votre adresse pour une demande de prix.',
  });
  return { from: config.from, to: [input.to], subject: 'Une demande de prix vous attend sur D.A.O', text, html };
}
export async function sendSupplyInvitationEmail(input: SupplyInvitationEmail, config: EmailConfiguration, request: typeof fetch = fetch) {
  const response = await request('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `supply-invitation-email/${input.invitationId}` },
    body: JSON.stringify(supplyInvitationMessage(input, config)),
  });
  if (!response.ok) throw new DomainError(invitationEmailFailure, 'EMAIL_DELIVERY');
}
