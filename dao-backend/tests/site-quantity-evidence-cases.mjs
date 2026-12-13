import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

/** SQL auth tests, only in disposable PGlite (#634). */
export async function siteQuantityEvidenceCases(db, test, { U, as }) {
  const one = async (sql, args = []) => Object.values((await db.query(sql,args)).rows[0])[0];
  const command = (action, input, key = 'ev-' + randomUUID()) =>
    one('select public.site_quantity_evidence_command_v1($1,$2::jsonb,$3)',[action,JSON.stringify(input),key]);
  const snapshot = (project,situation) =>
    one('select public.site_quantity_evidence_snapshot_v1($1,$2)',[project,situation]);

  const denied = async (fn,code) => {
    await db.exec('savepoint expected_error');
    try { await assert.rejects(fn, e => { if (e.code !== code) throw Error('SQLSTATE expected '+code+', got '+(e.code??'unknown')+': '+String(e.message).slice(0,200)); return true; }); }
    finally { await db.exec('rollback to savepoint expected_error; release savepoint expected_error'); }
  };

  let source;
  await test('#634 SQL: fixture links only authorized award and validated execution revision', async () => {
    const row = (await db.query(`select t.id,t.project_id,t.project_work_item_id,t.current_revision,t.validated_revision,
          ai.id award_item_id,ai.contractor_id,wi.request_id,
          r.justification->'result'->>'unit' unit,r.justification->'result'->>'value' value
        from public.btp_takeoffs t
        join public.project_work_items wi on wi.id=t.project_work_item_id
        join public.award_items ai on ai.request_id=wi.request_id and ai.project_id=t.project_id and ai.active
        join public.contractor_profiles cp on cp.id=ai.contractor_id and cp.user_id=$1
        join public.btp_takeoff_revisions r on r.takeoff_id=t.id and r.revision=t.current_revision
        where t.kind='execution' and t.validated_revision is null
        order by t.created_at desc limit 1`,[U.proA])).rows[0];
    assert.ok(row,'#587 fixture contains an unvalidated execution measurement for proA');
    source=row;
    // An award row inserted by the original local.mjs fixture does not
    // necessarily advance project_requests.status. The site journal requires
    // 'awarded' or 'contracted': advance only this disposable fixture.
    await db.query("update public.project_requests set status='awarded' where id=$1 and status='open'",[row.request_id]);
    // The #587 scope-change fixture does not necessarily attach the awarded
    // contractor as an accepted project member (unlike the site journal).
    // Only the disposable SQL fixture gets the missing membership/workspace.
    await db.query("update public.profiles set last_workspace='contractor' where user_id=$1",[U.proA]);
    await db.query(`insert into public.project_members(project_id,user_id,participation_role)
       select $1,$2,'contractor'
       where not exists(select 1 from public.project_members where project_id=$1 and user_id=$2)`,
      [row.project_id,U.proA]);
    const setup = await as('proA',()=>one('select dao_private.site_contractor_award_item($1)',[row.award_item_id]));
    if (!setup) {
      const flags = (await db.query(`select ai.active,a.status as award_status,p.status as project_status,
          p.confirmed_at is not null as confirmed, r.status as request_status,
          a.contractor_id=ai.contractor_id as same_contractor,
          exists(select 1 from public.project_members m where m.project_id=ai.project_id and m.user_id=$2 and m.participation_role='contractor' and m.status='accepted') as pro_member,
          exists(select 1 from public.project_members m where m.project_id=ai.project_id and m.user_id=p.client_id and m.participation_role='client' and m.status='accepted') as client_member,
          (select last_workspace from public.profiles where user_id=$2) as workspace
        from public.award_items ai join public.awards a on a.id=ai.award_id
        join public.projects p on p.id=ai.project_id join public.project_requests r on r.id=ai.request_id
        where ai.id=$1`,[row.award_item_id,U.proA])).rows[0];
      throw Error('site execution fixture missing: '+JSON.stringify(flags));
    }
    const takeoff = (action,rev) => one('select public.btp_execution_takeoff_command_v1($1,$2::jsonb,$3)',
      [action,JSON.stringify({ takeoffId:row.id,expectedRevision:rev }),'tke-'+randomUUID()]);
    await as('clientA',()=>takeoff('submit',row.current_revision));
    await as('admin',()=>takeoff('validate',row.current_revision));
    const validated = (await db.query('select validated_revision from public.btp_takeoffs where id=$1',[row.id])).rows[0];
    assert.equal(validated.validated_revision,row.current_revision);

    const [whole,fraction=''] = String(row.value).split('.');
    const qty=(BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0')||'0')).toString();
    source.qty=qty;
    const intervention=(await as('proA',()=>one(`select public.record_site_intervention_v2(
       $1,null::uuid,$2::date,$3,null::integer,null::uuid,$4::bigint,$5,array[]::uuid[],$6)`,
      [row.award_item_id,'2026-11-12','Quantité exécutée selon le relevé du chantier',
        qty,row.unit,'site-exec-'+randomUUID()]))).id;
    assert.ok(intervention);
    source.event=intervention;
    const lineId=randomUUID();
    source.lineId=lineId;
    const lines=[{ lineId, awardItemId:row.award_item_id, quoteLineId:null,
      label:'Ouvrage réalisé', quantityUnit:row.unit, quantityReportedMilli:qty,
      sourceEventIds:[intervention],evidenceDocumentIds:[] }];
    const created=await as('proA',()=>one(`select public.native_work_situation_command_v1(
      'create',null::uuid,$1,$2,$3::date,$4::date,$5::jsonb,null::jsonb,null::text,null::integer,$6)`,
      [row.project_id,row.contractor_id,'2026-11-01','2026-11-30',
        JSON.stringify(lines),'situation-'+randomUUID()]));
    assert.ok(created.situationId);
    source.situation=created.situationId;
    source.revision=created.revision;
  });

  await test('#634 SQL: Client and contractor cannot attest evidence; other Client cannot read', async () => {
    const input={projectId:source.project_id,situationId:source.situation,
      situationRevision:source.revision,lineId:source.lineId,eventId:source.event,
      takeoffId:source.id,takeoffRevision:source.current_revision,
      workItemId:source.project_work_item_id,reason:'Observation métier constatée et validée'};
    source.input=input;
    await db.exec('begin');
    try {
      await as('clientA',()=>denied(()=>command('link',input),'42501'));
      await as('proA',()=>denied(()=>command('link',input),'42501'));
      await as('clientB',()=>denied(()=>snapshot(source.project_id,source.situation),'42501'));
      await as('proA',()=>denied(()=>snapshot(source.project_id,source.situation),'42501'));
      await as('clientA',()=>denied(()=>db.query('update public.site_quantity_evidence_links set reason=$1',['forged']),'42501'));
      await db.exec('set role anon');
      try { await denied(()=>snapshot(source.project_id,source.situation),'42501'); }
      finally { await db.exec('reset role'); }
    } finally { await db.exec('rollback'); }
  });

  await test('#634 SQL: manager attests links; current authorized Client sees read model; no financial changes', async () => {
    const old = (await db.query('select agreed_millimes from public.award_items where id=$1',[source.award_item_id])).rows[0];
    const key='evidence-634-001';
    const linked=await as('admin',()=>command('link',source.input,key));
    assert.equal(linked.created,true);
    const replay=await as('admin',()=>command('link',source.input,key));
    assert.equal(replay.created,false);
    assert.equal(replay.id,linked.id);
    const read=await as('clientA',()=>snapshot(source.project_id,source.situation));
    assert.equal(read.situation.id,source.situation);
    assert.equal(read.links.length,1);
    assert.equal(read.links[0].action,'link');
    assert.equal(read.takeoffs.length,1);
    assert.equal(read.takeoffs[0].projectWorkItemId,source.project_work_item_id);
    assert.equal(read.interventions[0].id,source.event);
    assert.equal(read.situation.lines[0].quantityValidatedMilli,null);
    assert.equal('canonicalInputs' in read.takeoffs[0],false);
    assert.equal((await db.query('select agreed_millimes from public.award_items where id=$1',[source.award_item_id])).rows[0].agreed_millimes,old.agreed_millimes);
    source.link=linked.id;
  });

  await test('#634 SQL: new situation revision may be explicitly re-attested; old link is immutable history', async () => {
    await db.exec('begin');
    try {
      const current=(await db.query('select lines,revision from public.site_work_situations where id=$1',[source.situation])).rows[0];
      assert.equal(current.revision,source.revision);
      const revised=await as('proA',()=>one(`select public.native_work_situation_command_v1(
        'save_draft',$1,null::uuid,null::uuid,null::date,null::date,$2::jsonb,
        null::jsonb,null::text,$3,$4)`,
        [source.situation,JSON.stringify(current.lines),source.revision,'situation-634-revision-'+randomUUID()]));
      assert.equal(revised.revision,source.revision+1);
      const fresh={...source.input,situationRevision:revised.revision,
        reason:'Réattestation explicite après modification du brouillon'};
      const newLink=await as('admin',()=>command('link',fresh,'evidence-634-new-version'));
      assert.equal(newLink.created,true,'a historic earlier link must not block later revision');
      const snapshotAfter=await as('clientA',()=>snapshot(source.project_id,source.situation));
      assert.equal(snapshotAfter.situation.revision,revised.revision);
      assert.equal(snapshotAfter.links.length,1);
      assert.equal(snapshotAfter.links[0].situationRevision,revised.revision);
      const audit=(await db.query(`select situation_revision from public.site_quantity_evidence_links
        where situation_id=$1 and action='link' order by situation_revision`,[source.situation])).rows;
      assert.deepEqual(audit.map(x=>x.situation_revision),[source.revision,revised.revision]);
    } finally { await db.exec('rollback'); }
  });

  await test('#634 SQL: revision/award/record scope forged or wrong key conflict, history immutable', async () => {
    await db.exec('begin');
    try {
      await as('admin',()=>denied(()=>command('link',{...source.input,takeoffRevision:222}),'23514'));
      await as('admin',()=>denied(()=>command('link',{...source.input,workItemId:randomUUID()}),'23514'));
      await as('admin',()=>denied(()=>command('link',{...source.input,eventId:randomUUID()}),'23514'));
      await as('admin',()=>denied(()=>command('link',{...source.input,projectId:randomUUID()}),'23514'));
      await as('admin',()=>denied(()=>command('link',{...source.input,situationRevision:999}),'23514'));
      await as('admin',()=>denied(()=>command('link',{...source.input},'evidence-634-002'),'23514'));
      await as('admin',()=>denied(()=>command('unlink',{...source.input,reason:'Rejeu malveillant'},'evidence-634-001'),'23505'));
      await as('admin',()=>denied(()=>db.query('delete from public.site_quantity_evidence_links where id=$1',[source.link]),'42501')); // grants reject before append-only trigger
    } finally { await db.exec('rollback'); }
  });

  await test('#634 SQL: unlink appends an audit event and read model no longer treats link as verified', async () => {
    const removed = await as('admin',()=>command('unlink',{...source.input,reason:'Justificatif remplacé par relevé actualisé'},'evidence-634-unlink'));
    assert.equal(removed.action,'unlink');
    const read=await as('clientA',()=>snapshot(source.project_id,source.situation));
    assert.equal(read.links.length,1);
    assert.equal(read.links[0].action,'unlink');
    const history=(await db.query('select action from public.site_quantity_evidence_links where situation_id=$1 order by created_at,id',[source.situation])).rows.map(x=>x.action);
    assert.deepEqual(history,['link','unlink']);
  });
}
