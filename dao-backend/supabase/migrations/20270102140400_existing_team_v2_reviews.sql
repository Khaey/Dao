-- #1114 A06: explicit, versioned sharing of selected notebook entries.
-- These acknowledgements are not awards, contracts or financial ledger entries.
begin;
create table dao_private.existing_team_v2_reviews (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references dao_private.existing_team_v2_lots(request_id),
 note_id uuid not null references dao_private.existing_team_v2_notes(id),
 previous_id uuid references dao_private.existing_team_v2_reviews(id),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(note_id),
 unique(previous_id)
);
create table dao_private.existing_team_v2_review_answers (
 review_id uuid primary key references dao_private.existing_team_v2_reviews(id),
 actor_id uuid not null references auth.users(id),
 decision text not null check(decision in ('confirmed','contested')),
 amount_millimes bigint not null check(amount_millimes between 0 and 9007199254740991),
 reason text check(length(reason)<=2000),
 created_at timestamptz not null default now(),
 check(decision<>'contested' or nullif(btrim(reason),'') is not null)
);
alter table dao_private.existing_team_v2_reviews enable row level security;
alter table dao_private.existing_team_v2_review_answers enable row level security;
revoke all on dao_private.existing_team_v2_reviews,dao_private.existing_team_v2_review_answers from public,anon,authenticated;

create function dao_private.share_existing_team_v2_note(p_note_id uuid,p_previous_id uuid)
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
 if n.kind not in ('price_noted','payment_noted') or r.contractor_member_id is null or not exists(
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
 elsif n.kind='price_noted' and exists(select 1 from dao_private.existing_team_v2_reviews v
   join dao_private.existing_team_v2_notes x on x.id=v.note_id where v.request_id=r.id and x.kind='price_noted') then
  raise exception using errcode='23514',message='Sélectionnez la version de prix à remplacer';
 end if;
 insert into dao_private.existing_team_v2_reviews(request_id,note_id,previous_id,created_by)
 values(r.id,n.id,p_previous_id,auth.uid()) returning id into result;
 return result;
end;
$$;
create function dao_private.answer_existing_team_v2_review(p_review_id uuid,p_decision text,p_amount bigint,p_reason text)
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
 if p_decision not in ('confirmed','contested') or p_decision is null or p_amount is null
  or p_amount not between 0 and 9007199254740991 or length(coalesce(p_reason,''))>2000
  or (p_decision='confirmed' and p_amount<>n.amount_millimes)
  or (p_decision='contested' and nullif(btrim(p_reason),'') is null)
  or exists(select 1 from dao_private.existing_team_v2_reviews where previous_id=v.id) then
  raise exception using errcode='22023',message='Réponse invalide ou version remplacée';
 end if;
 select * into old_answer from dao_private.existing_team_v2_review_answers where review_id=v.id;
 if old_answer.review_id is not null then
  if old_answer.actor_id=auth.uid() and old_answer.decision=p_decision and old_answer.amount_millimes=p_amount
    and old_answer.reason is not distinct from nullif(btrim(p_reason),'') then return v.id; end if;
  raise exception using errcode='23514',message='Réponse déjà enregistrée';
 end if;
 insert into dao_private.existing_team_v2_review_answers values(v.id,auth.uid(),p_decision,p_amount,nullif(btrim(p_reason),''),now());
 return v.id;
end;
$$;
create function dao_private.existing_team_v2_reviews(p_project_id uuid) returns jsonb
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
create function public.share_existing_team_v2_note(p_note_id uuid,p_previous_id uuid) returns uuid
language sql security invoker set search_path='' as $$select dao_private.share_existing_team_v2_note($1,$2)$$;
create function public.answer_existing_team_v2_review(p_review_id uuid,p_decision text,p_amount bigint,p_reason text) returns uuid
language sql security invoker set search_path='' as $$select dao_private.answer_existing_team_v2_review($1,$2,$3,$4)$$;
create function public.existing_team_v2_reviews(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select dao_private.existing_team_v2_reviews($1)$$;
revoke all on function dao_private.share_existing_team_v2_note(uuid,uuid),public.share_existing_team_v2_note(uuid,uuid),
 dao_private.answer_existing_team_v2_review(uuid,text,bigint,text),public.answer_existing_team_v2_review(uuid,text,bigint,text),
 dao_private.existing_team_v2_reviews(uuid),public.existing_team_v2_reviews(uuid) from public,anon;
grant execute on function dao_private.share_existing_team_v2_note(uuid,uuid),public.share_existing_team_v2_note(uuid,uuid),
 dao_private.answer_existing_team_v2_review(uuid,text,bigint,text),public.answer_existing_team_v2_review(uuid,text,bigint,text),
 dao_private.existing_team_v2_reviews(uuid),public.existing_team_v2_reviews(uuid) to authenticated,service_role;

create function dao_private.my_existing_team_v2_participations() returns uuid[]
language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(p.id),'{}'::uuid[]) from public.projects p
 join public.project_members m on m.project_id=p.id
 where m.user_id=auth.uid() and m.status='accepted' and m.participation_role='contractor'
 and dao_private.account_active(auth.uid()) and dao_private.is_existing_team_v2(p.id)
$$;
create function public.my_existing_team_v2_participations() returns uuid[]
language sql stable security invoker set search_path='' as $$select dao_private.my_existing_team_v2_participations()$$;
revoke all on function dao_private.my_existing_team_v2_participations(),public.my_existing_team_v2_participations() from public,anon;
grant execute on function dao_private.my_existing_team_v2_participations(),public.my_existing_team_v2_participations() to authenticated,service_role;

-- Private photographs reuse the document service and its signed storage.
create table dao_private.existing_team_v2_photos (
 request_id uuid not null references dao_private.existing_team_v2_lots(request_id),
 document_id uuid primary key references public.documents(id),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table dao_private.existing_team_v2_photos enable row level security;
revoke all on dao_private.existing_team_v2_photos from public,anon,authenticated;
create function dao_private.attach_existing_team_v2_photo(p_request_id uuid,p_document_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.project_requests; d public.documents;
begin
 select * into r from public.project_requests where id=p_request_id;
 if auth.uid() is null or not dao_private.account_active(auth.uid()) or r.id is null or not dao_private.owner(r.project_id)
  or not exists(select 1 from dao_private.existing_team_v2_lots where request_id=r.id) then
  raise exception using errcode='42501',message='Photo indisponible';
 end if;
 select * into d from public.documents where id=p_document_id for update;
 if d.id is null or d.project_id<>r.project_id or d.owner_id<>auth.uid() or d.share_scope<>'owner_only'
  or d.mime_type not in ('image/jpeg','image/png','image/webp') then
  raise exception using errcode='23514',message='Document privé requis';
 end if;
 if exists(select 1 from dao_private.existing_team_v2_photos where document_id=d.id and request_id<>r.id) then
  raise exception using errcode='23514',message='Photo déjà associée';
 end if;
 insert into dao_private.existing_team_v2_photos(request_id,document_id,created_by) values(r.id,d.id,auth.uid())
 on conflict(document_id) do nothing;
 return d.id;
end;
$$;
create function dao_private.guard_existing_team_v2_photo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.share_scope<>'owner_only' and exists(select 1 from dao_private.existing_team_v2_photos where document_id=old.id) then
  raise exception using errcode='42501',message='Photo de carnet privée';
 end if;
 return new;
end;
$$;
create trigger existing_team_v2_photo_private before update of share_scope on public.documents
 for each row execute function dao_private.guard_existing_team_v2_photo();
create function dao_private.existing_team_v2_photos(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not dao_private.account_active(auth.uid()) or not dao_private.owner(p_project_id) then
  raise exception using errcode='42501',message='Photos indisponibles';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('request_id',p.request_id,'document_id',d.id,
  'name',d.original_name,'status',d.status) order by p.created_at,d.id)
  from dao_private.existing_team_v2_photos p join public.documents d on d.id=p.document_id
  join public.project_requests r on r.id=p.request_id where r.project_id=p_project_id),'[]'::jsonb);
end;
$$;
create function public.attach_existing_team_v2_photo(p_request_id uuid,p_document_id uuid) returns uuid
language sql security invoker set search_path='' as $$select dao_private.attach_existing_team_v2_photo($1,$2)$$;
create function public.existing_team_v2_photos(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select dao_private.existing_team_v2_photos($1)$$;
revoke all on function dao_private.guard_existing_team_v2_photo() from public,anon,authenticated;
revoke all on function dao_private.attach_existing_team_v2_photo(uuid,uuid),public.attach_existing_team_v2_photo(uuid,uuid),
 dao_private.existing_team_v2_photos(uuid),public.existing_team_v2_photos(uuid) from public,anon;
grant execute on function dao_private.attach_existing_team_v2_photo(uuid,uuid),public.attach_existing_team_v2_photo(uuid,uuid),
 dao_private.existing_team_v2_photos(uuid),public.existing_team_v2_photos(uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
