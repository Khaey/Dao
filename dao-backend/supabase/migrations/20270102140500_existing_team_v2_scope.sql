-- #1114: explicit scope proposals use the same private, versioned review flow.
begin;
alter table dao_private.existing_team_v2_notes drop constraint existing_team_v2_notes_kind_check;
alter table dao_private.existing_team_v2_notes drop constraint existing_team_v2_notes_check;
alter table dao_private.existing_team_v2_notes add constraint existing_team_v2_notes_kind_check check(kind in ('price_noted','payment_noted','scope_noted','note'));
alter table dao_private.existing_team_v2_notes add constraint existing_team_v2_notes_check check(
 (kind in ('price_noted','payment_noted') and amount_millimes is not null)
 or (kind in ('note','scope_noted') and amount_millimes is null and nullif(btrim(note),'') is not null));
alter table dao_private.existing_team_v2_review_answers alter column amount_millimes drop not null;
create or replace function dao_private.note_existing_team_v2(p_request_id uuid,p_operation_id uuid,p_kind text,
  p_amount_millimes bigint,p_note text,p_noted_on date) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pid uuid; old_note dao_private.existing_team_v2_notes; new_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501',message='Authentification requise';
  end if;
  select project_id into pid from dao_private.existing_team_v2_lots where request_id=p_request_id;
  perform 1 from public.projects where id=pid for update;
  if pid is null or not dao_private.owner(pid) then
    raise exception using errcode='42501',message='Lot indisponible';
  end if;
  if p_operation_id is null or p_kind is null or p_kind not in ('price_noted','payment_noted','scope_noted','note')
     or (p_amount_millimes is not null and p_amount_millimes not between 0 and 9007199254740991)
     or (p_kind='payment_noted' and (p_amount_millimes is null or p_amount_millimes<=0 or p_noted_on is null or p_noted_on>current_date))
     or (p_kind='price_noted' and p_amount_millimes is null)
     or (p_kind='scope_noted' and (p_amount_millimes is not null or nullif(btrim(p_note),'') is null))
     or (p_kind='note' and (p_amount_millimes is not null or nullif(btrim(p_note),'') is null))
     or char_length(coalesce(p_note,''))>4000 then
    raise exception using errcode='22023',message='Note ou montant invalide';
  end if;
  select * into old_note from dao_private.existing_team_v2_notes where request_id=p_request_id and operation_id=p_operation_id;
  if old_note.id is not null then
    if old_note.author_id is distinct from actor or old_note.kind is distinct from p_kind
      or old_note.amount_millimes is distinct from p_amount_millimes
      or old_note.note is distinct from nullif(btrim(p_note),'') or old_note.noted_on is distinct from p_noted_on then
      raise exception using errcode='23514',message='Cette note a déjà été enregistrée avec des données différentes';
    end if;
    return old_note.id;
  end if;
  if exists(select 1 from public.projects where id=pid and status='archived')
    or not exists(select 1 from public.project_requests where id=p_request_id and status<>'withdrawn') then
    raise exception using errcode='23514',message='Lot indisponible';
  end if;
  insert into dao_private.existing_team_v2_notes(request_id,operation_id,author_id,kind,amount_millimes,note,noted_on,created_at)
    values(p_request_id,p_operation_id,actor,p_kind,p_amount_millimes,nullif(btrim(p_note),''),p_noted_on,clock_timestamp())
    returning id into new_id;
  -- The private append-only row itself is the audit; no shared history discloses even note presence.
  return new_id;
end;
$$;
create or replace function dao_private.share_existing_team_v2_note(p_note_id uuid,p_previous_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare n dao_private.existing_team_v2_notes; r public.project_requests; result uuid; prev dao_private.existing_team_v2_reviews;
begin
 select * into n from dao_private.existing_team_v2_notes where id=p_note_id;
 select * into r from public.project_requests where id=n.request_id;
 if auth.uid() is null or not dao_private.account_active(auth.uid()) or r.id is null or not dao_private.owner(r.project_id) then
  raise exception using errcode='42501',message='Note indisponible';
 end if;
 perform 1 from public.projects where id=r.project_id for update;
 select * into r from public.project_requests where id=r.id for update;
 if n.kind not in ('price_noted','payment_noted','scope_noted') or r.contractor_member_id is null or not exists(
   select 1 from public.project_members m where m.id=r.contractor_member_id and m.status='accepted' and m.participation_role='contractor') then
  raise exception using errcode='23514',message='Artisan confirmé requis';
 end if;
 select id into result from dao_private.existing_team_v2_reviews where note_id=n.id;
 if result is not null then return result; end if;
 if p_previous_id is not null then
  select * into prev from dao_private.existing_team_v2_reviews where id=p_previous_id;
  if prev.id is null or prev.request_id<>r.id or not exists(select 1 from dao_private.existing_team_v2_notes where id=prev.note_id and kind=n.kind)
    or exists(select 1 from dao_private.existing_team_v2_reviews where previous_id=prev.id) then
   raise exception using errcode='23514',message='Version précédente indisponible';
  end if;
 elsif n.kind in ('price_noted','scope_noted') and exists(select 1 from dao_private.existing_team_v2_reviews v
   join dao_private.existing_team_v2_notes x on x.id=v.note_id where v.request_id=r.id and x.kind=n.kind) then
  raise exception using errcode='23514',message='Sélectionnez la version de prix à remplacer';
 end if;
 insert into dao_private.existing_team_v2_reviews(request_id,note_id,previous_id,created_by)
 values(r.id,n.id,p_previous_id,auth.uid()) returning id into result;
 return result;
end;
$$;
create or replace function dao_private.answer_existing_team_v2_review(p_review_id uuid,p_decision text,p_amount bigint,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v dao_private.existing_team_v2_reviews; n dao_private.existing_team_v2_notes; r public.project_requests;
 old_answer dao_private.existing_team_v2_review_answers;
begin
 select * into v from dao_private.existing_team_v2_reviews where id=p_review_id;
 select * into r from public.project_requests where id=v.request_id;
 if auth.uid() is null or not dao_private.account_active(auth.uid()) or not exists(select 1 from public.project_members m
   where m.id=r.contractor_member_id and m.user_id=auth.uid() and m.status='accepted' and m.participation_role='contractor') then
  raise exception using errcode='42501',message='Confirmation indisponible';
 end if;
 perform 1 from public.projects where id=r.project_id for update;
 select * into n from dao_private.existing_team_v2_notes where id=v.note_id;
 if p_decision not in ('confirmed','contested') or p_decision is null
  or (n.kind<>'scope_noted' and (p_amount is null or p_amount not between 0 and 9007199254740991))
  or (n.kind='scope_noted' and p_amount is not null) or length(coalesce(p_reason,''))>2000
  or (p_decision='confirmed' and p_amount is distinct from n.amount_millimes)
  or (p_decision='contested' and nullif(btrim(p_reason),'') is null)
  or exists(select 1 from dao_private.existing_team_v2_reviews where previous_id=v.id) then
  raise exception using errcode='22023',message='Réponse invalide ou version remplacée';
 end if;
 select * into old_answer from dao_private.existing_team_v2_review_answers where review_id=v.id;
 if old_answer.review_id is not null then
  if old_answer.actor_id=auth.uid() and old_answer.decision=p_decision and old_answer.amount_millimes is not distinct from p_amount
    and old_answer.reason is not distinct from nullif(btrim(p_reason),'') then return v.id; end if;
  raise exception using errcode='23514',message='Réponse déjà enregistrée';
 end if;
 insert into dao_private.existing_team_v2_review_answers values(v.id,auth.uid(),p_decision,p_amount,nullif(btrim(p_reason),''),now());
 return v.id;
end;
$$;
create or replace function dao_private.existing_team_v2_reviews(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); owner_view boolean;
begin
 if actor is null or not dao_private.account_active(actor) or not dao_private.is_existing_team_v2(p_project_id) then
  raise exception using errcode='42501',message='Suivi indisponible';
 end if;
 owner_view:=dao_private.owner(p_project_id);
 if not owner_view and not exists(select 1 from public.project_members m where m.project_id=p_project_id and m.user_id=actor
  and m.status='accepted' and m.participation_role='contractor') then
  raise exception using errcode='42501',message='Suivi indisponible';
 end if;
 return jsonb_build_object('owner',owner_view,'reviews',coalesce((
 select jsonb_agg(jsonb_build_object('id',v.id,'note_id',n.id,'request_id',r.id,'title',rv.title,'kind',n.kind,
   'amount',n.amount_millimes,'date',n.noted_on,'previous_id',v.previous_id,'created_at',v.created_at,
   'decision',a.decision,'counterpart_amount',a.amount_millimes,'reason',a.reason,
   'superseded',exists(select 1 from dao_private.existing_team_v2_reviews newer where newer.previous_id=v.id))
   order by v.created_at,v.id)
 from dao_private.existing_team_v2_reviews v join dao_private.existing_team_v2_notes n on n.id=v.note_id
 join public.project_requests r on r.id=v.request_id
 join lateral(select title from public.project_request_versions where request_id=r.id order by version_no desc limit 1) rv on true
 left join dao_private.existing_team_v2_review_answers a on a.review_id=v.id
 where r.project_id=p_project_id and (owner_view or exists(select 1 from public.project_members m
  where m.id=r.contractor_member_id and m.user_id=actor and m.status='accepted' and m.participation_role='contractor'))
 ),'[]'::jsonb));
end;
$$;
create or replace function dao_private.existing_team_v2_reviews(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); owner_view boolean;
begin
 if actor is null or not dao_private.account_active(actor) or not dao_private.is_existing_team_v2(p_project_id) then
  raise exception using errcode='42501',message='Suivi indisponible';
 end if;
 owner_view:=dao_private.owner(p_project_id);
 if not owner_view and not exists(select 1 from public.project_members m where m.project_id=p_project_id and m.user_id=actor
  and m.status='accepted' and m.participation_role='contractor') then
  raise exception using errcode='42501',message='Suivi indisponible';
 end if;
 return jsonb_build_object('owner',owner_view,'reviews',coalesce((
 select jsonb_agg(jsonb_build_object('id',v.id,'note_id',n.id,'request_id',r.id,'title',rv.title,'kind',n.kind,
   'scope',case when n.kind='scope_noted' then n.note else null end,'amount',n.amount_millimes,'date',n.noted_on,'previous_id',v.previous_id,'created_at',v.created_at,
   'decision',a.decision,'counterpart_amount',a.amount_millimes,'reason',a.reason,
   'superseded',exists(select 1 from dao_private.existing_team_v2_reviews newer where newer.previous_id=v.id))
   order by v.created_at,v.id)
 from dao_private.existing_team_v2_reviews v join dao_private.existing_team_v2_notes n on n.id=v.note_id
 join public.project_requests r on r.id=v.request_id
 join lateral(select title from public.project_request_versions where request_id=r.id order by version_no desc limit 1) rv on true
 left join dao_private.existing_team_v2_review_answers a on a.review_id=v.id
 where r.project_id=p_project_id and (owner_view or exists(select 1 from public.project_members m
  where m.id=r.contractor_member_id and m.user_id=actor and m.status='accepted' and m.participation_role='contractor'))
 ),'[]'::jsonb));
end;
$$;
notify pgrst,'reload schema';
commit;
