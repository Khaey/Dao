-- #929 : l'annulation d'une attribution pouvait s'interbloquer avec une saisie du suivi des travaux.
-- Le suivi verrouille le lot, puis sa clé étrangère vérifie le chantier ; l'annulation verrouillait le chantier, puis le lot.
-- Seul le verrou du chantier change ici ; droits, idempotence et règles d'annulation restent identiques.
begin;

create or replace function dao_private.cancel_award_item_atomic(p_key text,p_award_item_id uuid,p_reason text,p_comment text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item public.award_items; ids uuid[]; result jsonb; batch uuid:=gen_random_uuid();
begin
  if actor is null then raise exception using errcode='42501',message='award authorization required'; end if;
  if p_key is null or length(trim(p_key))<8 then raise exception using errcode='22023',message='idempotency key required'; end if;
  if p_reason is null or p_reason not in ('disagreement','withdrawal','financing','unavailable','award_error','mutual_agreement','deadline','other')
    or (p_reason='other' and nullif(trim(p_comment),'') is null) then
    raise exception using errcode='22023',message='motif obligatoire ; autre requiert un commentaire';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_key,0));
  select cr.result into result from public.command_receipts cr where cr.actor_id=actor and cr.idempotency_key=p_key;
  if result is not null then
    if not exists(select 1 from public.command_receipts cr where cr.actor_id=actor and cr.idempotency_key=p_key and cr.command='cancel_award_item')
      or result->>'award_item_id' is distinct from p_award_item_id::text
      or result->>'reason' is distinct from p_reason or result->>'comment' is distinct from nullif(trim(p_comment),'') then
      raise exception using errcode='22023',message='idempotency key reused with different command';
    end if;
    return result;
  end if;
  select * into item from public.award_items where id=p_award_item_id;
  if item.id is null or not (dao_private.owner(item.project_id) or dao_private.manages_project(item.project_id)) then
    raise exception using errcode='42501',message='award authorization required';
  end if;
  -- « no key » : exclut toujours les commandes concurrentes du chantier, mais laisse passer les clés étrangères du suivi.
  perform 1 from public.projects where id=item.project_id for no key update;
  select * into item from public.award_items where id=p_award_item_id;
  if not item.active then raise exception using errcode='23514',message='attribution déjà annulée'; end if;
  -- A package cannot be left partially active, even when selected via one lot.
  select array_agg(ai.id order by ai.id) into ids from public.award_items ai
  where ai.award_id=item.award_id and ai.active and (ai.id=item.id or exists(
    select 1 from public.bid_group_items selected join public.bid_groups g on g.id=selected.group_id and g.indivisible
    join public.bid_group_items member on member.group_id=g.id
    where selected.bid_item_id=item.bid_item_id and member.bid_item_id=ai.bid_item_id));
  if exists(select 1 from public.contracts where award_id=item.award_id)
    or exists(select 1 from public.project_requests where id in(select request_id from public.award_items where id=any(ids)) and status='contracted') then
    raise exception using errcode='23514',message='annulation contractuelle hors périmètre';
  end if;
  insert into public.award_cancellations(award_item_id,batch_id,actor_id,reason,comment)
    select id,batch,actor,p_reason,nullif(trim(p_comment),'') from public.award_items where id=any(ids);
  update public.award_items set active=false where id=any(ids);
  update public.project_requests set status='open' where status='awarded' and id in(select request_id from public.award_items where id=any(ids));
  insert into public.bid_item_results(bid_item_id,source_award_item_id,status,actor_id)
    select bi.id,ai.id,'available',actor from public.award_items ai join public.bid_items bi on bi.request_id=ai.request_id
    join public.bid_versions bv on bv.id=bi.bid_version_id
    where ai.id=any(ids) and bv.status='submitted' and bv.validity='current' and bv.submitted_at is not null;
  update public.awards set status='cancelled' where id=item.award_id and not exists(select 1 from public.award_items where award_id=item.award_id and active);
  result:=jsonb_build_object('award_item_id',item.id,'cancelled_item_ids',ids,'batch_id',batch,'reason',p_reason,'comment',nullif(trim(p_comment),''),'status','cancelled');
  insert into public.command_receipts(actor_id,idempotency_key,command,result) values(actor,p_key,'cancel_award_item',result);
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata) values(actor,'award_cancelled','project',item.project_id,result);
  return result;
end;
$$;

commit;
