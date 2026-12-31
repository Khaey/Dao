/** Jour calendaire en Tunisie (AAAA-MM-JJ). `toISOString()` donne le jour UTC : la veille entre minuit et 1 h à Tunis. */
export const tunisDay = (at: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(at);
