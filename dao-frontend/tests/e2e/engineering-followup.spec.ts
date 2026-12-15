import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { notificationActor } from './support/notifications';
import { login, createDraftProject } from './support/flow';

// Real RPCs and browser on the disposable Supabase stack only. No DEV credentials
// or shared project data are used by notificationActor.
test('T21 : suivi diaspora des six surfaces et accès limité au Client', async ({ page }, info) => {
  test.setTimeout(180_000);
  const client = await notificationActor(info);
  const architect = await notificationActor(info, 'contractor');
  const coordinator = await notificationActor(info, 'contractor');
  const expert = await notificationActor(info, 'contractor');
  const local = await notificationActor(info);
  const outsider = await notificationActor(info);
  async function rpc(actor: typeof client, name: string, args: Record<string, unknown>) {
    const { data, error } = await actor.db.rpc(name, args);
    if (error) throw Error(name + ': ' + error.code + ' ' + error.message);
    return data;
  }
  await login(page, client.user);
  const project = await createDraftProject(page, info, 'T21 diaspora');
  for (const [actor, specialty] of [[architect,'architecture'],[coordinator,'coordination'],[expert,'structure']] as const) {
    await rpc(actor, 'engineering_qualification_command', {
      p_action:'declare',p_user_id:actor.user.id,p_specialty:specialty,p_label:'Profil synthétique T21',
    });
  }
  async function mandate(actor: typeof client, action: string, responsibility: string, capabilities: string[]) {
    const id = await rpc(client, 'engineering_mandate_command', {
      p_action:action,p_project_id:project.projectId,p_professional_id:actor.user.id,
      p_responsibility:responsibility,p_capabilities:capabilities,
    });
    await rpc(actor, 'engineering_mandate_command', {p_action:'accept',p_mandate_id:id});
    return id as string;
  }
  const studyMandate = await mandate(architect,'propose','Architecture du chantier',['submit_study']);
  await mandate(coordinator,'propose_coordinator','Coordination locale',['propose_schedule']);
  await mandate(local,'propose_local_representative','Représentation du Client',['submit_observation']);
  const expertMandate = await mandate(expert,'propose','Contrôle indépendant',['inspect']);
  const key = () => randomUUID();
  const study = await rpc(client,'engineering_study_command',{
    p_action:'create',p_input:{mandate_id:studyMandate,study_type:'architecture',title:'Étude diaspora',
      description:'Plans du projet synthétique',expected_deliverables:['Plan'],due_at:'2030-01-02T12:00:00Z'},
    p_idempotency_key:key(),
  });
  for (const action of ['start','submit']) await rpc(architect,'engineering_study_command',{
    p_action:action,p_input:{study_id:study},p_idempotency_key:key(),
  });
  await rpc(client,'engineering_study_command',{
    p_action:'request_changes',p_input:{study_id:study,note:'Préciser le plan'},p_idempotency_key:key(),
  });
  const mission = await rpc(client,'engineering_expert_command',{
    p_action:'create',p_input:{mandate_id:expertMandate,mission_type:'technical_opinion',
      title:'Contrôle diaspora',scope:'Périmètre synthétique',points_to_examine:['Point visible'],
      evidence_required:[],expected_result:'Rapport',due_at:'2030-01-03T12:00:00Z'},p_idempotency_key:key(),
  });
  await rpc(expert,'engineering_expert_command',{p_action:'start',p_input:{mission_id:mission},p_idempotency_key:key()});
  const template = await rpc(client,'engineering_checklist_create',{
    p_project_id:project.projectId,p_family:'structure',p_title:'Contrôle T21',p_source_template_id:null,
    p_points:[{description:'Point visible',observation_method:'Observation visuelle'}],p_idempotency_key:key(),
  });
  const visit = await rpc(expert,'engineering_inspection_command',{
    p_action:'create',p_input:{mission_id:mission,template_id:template,visited_at:'2026-12-15T12:00:00Z'},p_idempotency_key:key(),
  });
  await rpc(expert,'engineering_inspection_command',{p_action:'record_point',
    p_input:{inspection_id:visit,position:1,result:'adverse_observation',observation:'Écart synthétique'},p_idempotency_key:key()});
  await rpc(expert,'engineering_inspection_command',{p_action:'submit',
    p_input:{inspection_id:visit,limits:'Inspection visuelle'},p_idempotency_key:key()});
  const denied = await outsider.db.rpc('engineering_followup_v1',{p_project_id:project.projectId,p_limit:100});
  expect(denied.error?.code).toBe('42501');
  const surfaces: [string, string][] = [
    ['aujourdhui','Architecture du chantier'],['decisions','Étude diaspora'],['travaux','Contrôle diaspora'],
    ['planning','Échéances et visites renseignées'],['budget','Un mandat ou un constat technique ne vaut pas autorisation de paiement.'],
    ['preuves','Point 1 · Constat défavorable'],
  ];
  for (const [tab, expected] of surfaces) {
    await page.goto('/app/projects/' + project.projectId + '?tab=' + tab);
    const panel = page.getByRole('region',{name:'Suivi technique'});
    await expect(panel).toBeVisible();
    await expect(panel.getByText(expected,{exact:false}).first()).toBeVisible();
  }
  await page.getByRole('region',{name:'Suivi technique'}).getByRole('link',{name:'Voir la source →'}).first().click();
  await expect(page).toHaveURL(/tab=equipe#engineering-mission-/);
  await expect(page.locator('#engineering-mission-' + mission)).toBeVisible();
});
