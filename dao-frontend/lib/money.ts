// Format unique des montants (#612) : « 38 TND », « 3 230 TND », « 1 250,5 TND », « 100,001 TND ».
// Les millimes ne s'affichent que s'il y en a. Les montants restent stockés en millimes entiers.
const number = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 0, maximumFractionDigits: 3 });

/** Montant en dinars (unités) → texte, ou '' si la valeur n'est pas un nombre. */
export function formatTndUnits(value: number | string | null | undefined): string {
  if (value == null || value === '') return '';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  // Espaces fines insécables de fr-TN remplacées par des espaces insécables, lisibles partout.
  return `${number.format(amount).replace(/[  ]/g, ' ')} TND`;
}

/** Montant en millimes entiers → texte (ex. 3 230 000 millimes → « 3 230 TND »). */
export function formatMillimes(millimes: number | string | null | undefined): string {
  if (millimes == null || millimes === '') return '';
  const amount = Number(millimes);
  return Number.isFinite(amount) ? formatTndUnits(amount / 1000) : '';
}

export function paymentAmount(value: number | string | null | undefined) {
  if (value == null || !/^-?\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) return 'Indisponible';
  return formatMillimes(value);
}
