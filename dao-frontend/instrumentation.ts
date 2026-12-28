export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { startReviewNotificationWorker } = await import('../dao-backend/src/services/ReviewNotificationWorker');
    startReviewNotificationWorker();
    const { startReminderWorker } = await import('../dao-backend/src/services/ReminderWorker');
    startReminderWorker();
    const [{ startPhoneAlertWorker }, { createTranslator }, dictionary] = await Promise.all([import('../dao-backend/src/services/PhoneAlertWorker'), import('./lib/i18n/translate'), import('./lib/i18n/ar-tn.json')]);
    const arabic = createTranslator(dictionary.default);
    startPhoneAlertWorker(text => arabic(text) ?? text);
  }
}
