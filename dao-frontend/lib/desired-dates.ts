const day = (value: string) => new Intl.DateTimeFormat('fr-TN', { dateStyle: 'medium' }).format(new Date(value));

/** Dates souhaitées par le Client (Ahmed, 25/12/2026) : facultatives ; sans date, les travaux sont souhaités dès que possible. */
export function desiredDatesLabel(start?: string | null, end?: string | null): string {
  if (start && end) return `${day(start)} → ${day(end)}`;
  if (start) return `À partir du ${day(start)}`;
  return end ? `Avant le ${day(end)}` : 'Dès que possible';
}
