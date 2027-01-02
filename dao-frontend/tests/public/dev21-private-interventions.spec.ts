import { expect, test } from '@playwright/test';
import { signIn, noSideScroll } from './support/signed-in';

// Preserve exact-SHA visual evidence for all FR and ar-TN intervention states.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });
const project = '20000000-0000-4000-8000-000000000001';
for (const language of ['fr', 'ar'] as const) {
  test('intervention privée : historique et ajout ' + language, async ({ page }, info) => {
    let interrupted = false, added = false, proposed = false, released = false, active = true;
    let proposal: Record<string, string> | null = null;
    const commands: string[] = [];
    await page.route('**/rest/v1/**', route => {
      const name = new URL(route.request().url()).pathname.split('/').pop();
      if (name === 'private_interventions_v1') return route.fulfill({ json: [{
        awardItemId: 'award-a', requestId: 'lot-a', active, agreedMillimes: '10000000',
        summary: { confirmedMillimes: '13000000' }, proposal,
        interruption: interrupted ? { id: 'event-a', reason: 'Litige', createdAt: '2027-01-01T10:00:00Z' } : null
      }] });
      if (name === 'release_private_replacement_v1') {
        commands.push(name);
        if (proposal?.scope.trim() === 'Maçonnerie') return route.fulfill({ status: 400, json: { code: '23514', message: 'périmètre déjà attribué', hint: 'replacement_overlap' } });
        if (proposal) proposal.releasedRequestId = 'new-lot'; released = true;
        return route.fulfill({ json: 'new-lot' });
      }
      if (name === 'prepare_private_replacement_v1') {
        commands.push(name);
        const input = route.request().postDataJSON();
        proposal = { id: 'proposal-b', scope: input.p_scope, proposedMillimes: String(input.p_millimes), artisanName: input.p_artisan };
        proposed = true; return route.fulfill({ json: 'proposal-b' });
      }
      if (name === 'interrupt_private_intervention_v1' || name === 'add_private_active_lot_v1') {
        commands.push(name);
        if (name === 'interrupt_private_intervention_v1') interrupted = true; else added = true;
        return route.fulfill({ json: 'event-a' });
      }
      if (name === 'my_effective_settings') return route.fulfill({ json: { catalog_version: 1, version: 1, workspace: 'client', project_id: project, settings: {} } });
      if (name === 'site_execution_snapshot_v2') return route.fulfill({ json: {
        lots: [{ award_item_id: 'award-a', latest_progress: { id: 'progress-a', percent: 70 } }],
        events: [{ id: 'progress-a', observations: [{ outcome: 'disputed', reason: 'Mesure à vérifier' }] }]
      } });
      if (name === 'direct_offers_v1') return route.fulfill({ json: { viewer_role: 'client', offers: [], eligible_lots: [] } });
      if (name === 'existing_team_v2_reviews') return route.fulfill({ json: { reviews: [] } });
      if (name === 'existing_team_v2_consultation_state') return route.fulfill({ json: { project_status: 'open', version_status: 'approved', lots: [] } });
      if (name === 'trades') return route.fulfill({ json: [{ id: 'electricity', name_fr: 'Électricité' }] });
      return route.fulfill({ json: [] });
    });
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/projects/existing-team') return route.fulfill({ json: { data: {
        project_id: project, title: 'Maison Jasmin', location: null,
        artisans: [{ id: 'a', name: 'Artisan A', email: null, phone: null,
          lots: [{ id: 'lot-a', title: 'Maçonnerie', status: 'awarded', notes: [] }] }]
      } } });
      if (path === '/api/support/summary') return route.fulfill({ json: { data: { unread: 0, open: 0 } } });
      return route.fulfill({ status: 503, json: { error: 'Indisponible' } });
    });
    await signIn(page, 'client', 'Client Essai');
    await page.evaluate(lang => localStorage.setItem('dao:langue', lang), language);
    await page.goto('/app/projects/' + project + '/existing-team');
    const history = page.getByText(/10[ \u00a0\u202f]000/).first();
    await expect(history).toBeVisible();
    // Arabic formatting inserts bidi isolation marks between digits and currency.
    const visibleMoney = (await page.locator('body').innerText()).replace(/[\u200e\u200f\u061c\u2066-\u2069\s]/g, '');
    const currency = language === 'fr' ? 'TND' : 'د.ت';
    expect(visibleMoney).toContain('13000' + currency);
    expect(visibleMoney).toContain('3000' + currency);
    await expect(page.getByText(language === 'fr' ? 'Écart arithmétique à examiner' : 'فرق حسابي يلزم يتراجع')).toBeVisible();
    await expect(page.getByText(language === 'fr' ? 'Avancement déclaré · 70 %' : /70.*%/).first()).toBeVisible();
    await noSideScroll(page);
    if (language === 'ar') await expect(page.getByText('Aucun autre lot sélectionné.', { exact: true })).toHaveCount(0);
    if (language === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const section = page.getByRole('heading', { name: language === 'fr' ? 'Interventions et historique' : 'التدخّلات والسجلّ' });
    await section.scrollIntoViewIfNeeded();
    const capture = async (state: string) => {
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await page.screenshot({ path: info.outputPath('1153-' + state + '-' + language + '.png') });
    };
    await capture('history');
    await page.getByRole('button', { name: language === 'fr' ? 'Interrompre l’intervention' : 'وقّف التدخّل' }).click();
    await page.getByRole('textbox', { name: language === 'fr' ? 'Motif de l’interruption' : 'سبب الإيقاف' }).fill('Litige');
    await page.getByRole('button', { name: language === 'fr' ? 'Confirmer l’interruption' : 'أكّد الإيقاف' }).click();
    await expect.poll(() => interrupted).toBe(true);
    await expect(page.getByText('Litige', { exact: false }).first()).toBeVisible();
    await page.getByRole('button', { name: language === 'fr' ? 'Préparer le remplacement' : 'حضّر التعويض' }).click();
    await page.locator('textarea').last().fill('Maçonnerie');
    await page.getByRole('textbox', { name: language === 'fr' ? 'Prix proposé (TND)' : 'السوم المقترح (د.ت)' }).fill('4500');
    await page.getByRole('textbox', { name: language === 'fr' ? 'Nom de l’artisan à inviter' : 'اسم الصنايعي اللي باش تدعيو' }).fill('Artisan B');
    await capture('replacement-draft');
    await page.getByRole('button', { name: language === 'fr' ? 'Enregistrer la proposition' : 'سجّل المقترح' }).click();
    await expect.poll(() => proposed).toBe(true);
    await expect(page.getByText(language === 'fr' ? 'Proposition de remplacement préparée' : 'مقترح التعويض حاضر')).toBeVisible();
    await page.getByRole('button', { name: language === 'fr' ? 'Préparer l’invitation' : 'حضّر الدعوة' }).click();
    await expect(page.getByRole('alert').getByText(language === 'fr'
      ? 'Le périmètre proposé reprend le lot attribué à A. Décrivez le restant distinct avant de continuer.'
      : 'النطاق المقترح يعاود نفس القسم المسند للصنايعي أ. وضّح الأشغال الباقية والمختلفة قبل ما تكمّل.')).toBeVisible();
    expect(released).toBe(false);
    await page.getByRole('button', { name: language === 'fr' ? 'Préparer une nouvelle version' : 'حضّر نسخة جديدة' }).click();
    await page.locator('textarea').last().fill('Travaux restants distincts');
    await page.getByRole('button', { name: language === 'fr' ? 'Enregistrer la proposition' : 'سجّل المقترح' }).click();
    await expect.poll(() => proposed).toBe(true);
    await page.getByRole('button', { name: language === 'fr' ? 'Préparer l’invitation' : 'حضّر الدعوة' }).click();
    await expect.poll(() => released).toBe(true);
    await expect.poll(() => active).toBe(true);
    await capture('invitation-ready');
    await expect(page.getByText(language === 'fr' ? 'Lot privé préparé. Retrouvez l’invitation dans Équipe.' : 'القسم الخاص حاضر. تلقى الدعوة في الفريق.')).toBeVisible();
    await page.getByRole('button', { name: language === 'fr' ? 'Ajouter un lot privé' : 'زيد قسم خاص' }).click();
    await page.locator('#phase3-title').fill('Électricité');
    await page.locator('#phase3-trade').selectOption('electricity');
    await page.locator('#phase3-scope').fill('Tableau électrique');
    await page.locator('#phase3-artisan').fill('Artisan C');
    await capture('new-lot');
    await page.getByRole('button', { name: language === 'fr' ? 'Ajouter le lot' : 'زيد القسم' }).click();
    await expect.poll(() => added).toBe(true);
    expect(commands).toEqual(['interrupt_private_intervention_v1', 'prepare_private_replacement_v1', 'release_private_replacement_v1', 'prepare_private_replacement_v1', 'release_private_replacement_v1', 'add_private_active_lot_v1']);
    expect(active).toBe(true);
  });
}
