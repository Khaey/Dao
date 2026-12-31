-- #1014, étape 3 — Prix de l'architecte et paiements notés.
-- L'architecte donne son prix avant la mission ; le Client l'accepte, et c'est cet accord qui ouvre la mission.
-- Purement déclaratif : le Client paie directement l'architecte. Aucun argent ne bouge, aucune dette, aucune facture,
-- aucune commission de D.A.O. (décision d'Ahmed, 28/12/2026). Rien ici n'entre dans le budget ni les versements des lots.
begin;

create table dao_private.engineering_fee_offers (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  mandate_id uuid not null references public.engineering_mandates,
  created_by uuid not null references auth.users,
  kind text not null check(kind in ('fixed','visit')),
  amount_millimes bigint not null check(amount_millimes between 1 and 100000000000000),
  installments jsonb not null default '[]' check(jsonb_typeof(installments)='array'),
  state text not null default 'open' check(state in ('open','accepted','refused','replaced','withdrawn')),
  answered_at timestamptz,
  answered_by uuid references auth.users,
  check((state='open')=(answered_at is null)),
  check((kind='fixed')=(jsonb_array_length(installments)>0))
);
create unique index engineering_fee_offers_live_idx on dao_private.engineering_fee_offers(mandate_id) where state in ('open','accepted');
create index engineering_fee_offers_mandate_idx on dao_private.engineering_fee_offers(mandate_id,seq desc);

create table dao_private.engineering_fee_payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  mandate_id uuid not null references public.engineering_mandates,
  offer_id uuid not null references dao_private.engineering_fee_offers,
  declared_by uuid not null references auth.users,
  installment_no integer check(installment_no between 1 and 12),
  amount_millimes bigint not null check(amount_millimes between 1 and 100000000000000),
  paid_on date not null,
  method text not null check(method in ('cash','transfer','cheque','other')),
  idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  state text not null default 'declared' check(state in ('declared','confirmed','disputed','withdrawn')),
  reason text check(reason is null or length(btrim(reason)) between 5 and 500),
  answered_at timestamptz,
  check(state<>'disputed' or reason is not null),
  unique(mandate_id,idempotency_key)
);
create index engineering_fee_payments_mandate_idx on dao_private.engineering_fee_payments(mandate_id,seq desc);
create index engineering_fee_payments_offer_idx on dao_private.engineering_fee_payments(offer_id);
revoke all on dao_private.engineering_fee_offers,dao_private.engineering_fee_payments from public,anon,authenticated;

-- Un prix accepté ou un paiement confirmé ne se réécrit pas et rien ne s'efface : seule la réponse attendue s'ajoute.
create function dao_private.engineering_fee_frozen() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' or old.state not in ('open','declared','disputed')
     or to_jsonb(new)-array['state','answered_at','answered_by','reason']<>to_jsonb(old)-array['state','answered_at','answered_by','reason'] then
    raise exception using errcode='42501',message='engineering fees are append-only'; end if;
  return new;
end; $$;
create trigger engineering_fee_offers_frozen before update or delete on dao_private.engineering_fee_offers
  for each row execute function dao_private.engineering_fee_frozen();
create trigger engineering_fee_payments_frozen before update or delete on dao_private.engineering_fee_payments
  for each row execute function dao_private.engineering_fee_frozen();

-- Partie à la mission : le Client du chantier ou l'architecte, relus à chaque appel. Personne d'autre, D.A.O. compris.
create function dao_private.engineering_fee_party(p_mandate_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when auth.uid() is null or not dao_private.account_active(auth.uid()) then null
      when p.client_id=auth.uid() then 'client' when m.professional_id=auth.uid() then 'architect' end
    from public.engineering_mandates m join public.projects p on p.id=m.project_id
    where m.id=p_mandate_id and cardinality(m.missions)>0;
$$;
create function dao_private.engineering_fee_mandate(p_mandate_id uuid,p_role text) returns public.engineering_mandates
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates;
begin
  select * into m from public.engineering_mandates where id=p_mandate_id for update;
  if m.id is null or dao_private.engineering_fee_party(m.id) is distinct from p_role then
    raise exception using errcode='42501',message='mission party required'; end if;
  if exists(select 1 from public.projects where id=m.project_id and status='archived') then
    raise exception using errcode='23514',message='project is archived',hint='fee_archived'; end if;
  return m;
end; $$;
create function dao_private.engineering_fee_notify(p_mandate public.engineering_mandates,p_to text,p_kind text,p_event uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform dao_private.emit_internal_notification(case p_to when 'client' then (select client_id from public.projects where id=p_mandate.project_id) else p_mandate.professional_id end,
    p_kind,p_kind||':'||p_event,jsonb_build_object('project_id',p_mandate.project_id,'mandate_id',p_mandate.id,'event_id',p_event,
      'workspace',case p_to when 'client' then 'client' else 'contractor' end));
end; $$;

create function public.engineering_fee_offer_v1(p_mandate_id uuid,p_kind text,p_amount_millimes bigint,p_installments jsonb default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; v_parts jsonb:='[]'; v_part jsonb; v_sum numeric:=0; v_id uuid;
begin
  m:=dao_private.engineering_fee_mandate(p_mandate_id,'architect');
  if m.status not in ('proposed','active') or m.ends_at<=now() then raise exception using errcode='23514',message='mission is closed',hint='fee_closed'; end if;
  if exists(select 1 from dao_private.engineering_fee_offers where mandate_id=m.id and state='accepted') then
    raise exception using errcode='23514',message='a price is already accepted',hint='fee_accepted'; end if;
  if coalesce(p_kind,'') not in ('fixed','visit') or p_amount_millimes is null or p_amount_millimes not between 1 and 100000000000000 then
    raise exception using errcode='22023',message='invalid price',hint='fee_amount'; end if;
  if p_kind='fixed' then
    if p_installments is null or jsonb_typeof(p_installments)<>'array' or jsonb_array_length(p_installments) not between 1 and 12 then
      raise exception using errcode='22023',message='1 to 12 payments required',hint='fee_installments'; end if;
    for v_part in select value from jsonb_array_elements(p_installments) loop
      if jsonb_typeof(v_part)<>'object' or length(btrim(coalesce(v_part->>'label',''))) not between 1 and 120 or coalesce(v_part->>'amountMillimes','') !~ '^[1-9][0-9]{0,14}$' then
        raise exception using errcode='22023',message='invalid payment',hint='fee_installments'; end if;
      v_sum:=v_sum+(v_part->>'amountMillimes')::numeric;
      v_parts:=v_parts||jsonb_build_array(jsonb_build_object('label',btrim(v_part->>'label'),'amountMillimes',v_part->>'amountMillimes'));
    end loop;
    if v_sum<>p_amount_millimes then raise exception using errcode='22023',message='payments must add up to the price',hint='fee_sum'; end if;
  end if;
  update dao_private.engineering_fee_offers set state='replaced',answered_at=now(),answered_by=auth.uid() where mandate_id=m.id and state='open';
  insert into dao_private.engineering_fee_offers(mandate_id,created_by,kind,amount_millimes,installments)
    values(m.id,auth.uid(),p_kind,p_amount_millimes,v_parts) returning id into v_id;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'engineering_fee_offered','project',m.project_id,jsonb_build_object('mandate_id',m.id,'offer_id',v_id));
  perform dao_private.engineering_fee_notify(m,'client','engineering_mandate_priced',v_id);
  return v_id;
end; $$;

-- L'accord porte sur le prix affiché : un prix remplacé entre-temps n'est jamais accepté à sa place.
create function public.engineering_fee_answer_v1(p_offer_id uuid,p_accept boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; o dao_private.engineering_fee_offers; v_mandate uuid;
begin
  select mandate_id into v_mandate from dao_private.engineering_fee_offers where id=p_offer_id;
  m:=dao_private.engineering_fee_mandate(v_mandate,'client');
  select * into o from dao_private.engineering_fee_offers where id=p_offer_id for update;
  if p_accept is null then raise exception using errcode='22023',message='answer required'; end if;
  if o.state=(case when p_accept then 'accepted' else 'refused' end) then return; end if;
  if o.state<>'open' or m.status not in ('proposed','active') or m.ends_at<=now() then
    raise exception using errcode='23514',message='this price is no longer open',hint='fee_closed'; end if;
  if p_accept and 'control'=any(m.missions) and dao_private.engineering_known_conflict(m.project_id,null,m.professional_id) then
    raise exception using errcode='42501',message='known conflict of interest',hint='mission_conflict'; end if;
  update dao_private.engineering_fee_offers set state=case when p_accept then 'accepted' else 'refused' end,answered_at=now(),answered_by=auth.uid() where id=o.id;
  if p_accept and m.status='proposed' then
    update public.engineering_mandates set status='active',responded_at=now() where id=m.id;
    insert into public.engineering_mandate_events(mandate_id,actor_id,action) values(m.id,auth.uid(),'accepted');
  end if;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),case when p_accept then 'engineering_fee_accepted' else 'engineering_fee_refused' end,'project',m.project_id,jsonb_build_object('mandate_id',m.id,'offer_id',o.id));
  perform dao_private.engineering_fee_notify(m,'architect','engineering_mandate_price_answered',o.id);
end; $$;

-- Mission refusée, annulée ou acceptée sans prix : un prix resté sans réponse se ferme avec elle.
create function dao_private.engineering_fee_mandate_answered() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update dao_private.engineering_fee_offers set state='withdrawn',answered_at=now(),answered_by=auth.uid() where mandate_id=new.id and state='open';
  return new;
end; $$;
create trigger engineering_fee_mandate_answered after update of status on public.engineering_mandates
  for each row when (old.status is distinct from new.status) execute function dao_private.engineering_fee_mandate_answered();

-- Le Client note ce qu'il a payé, même après la fin de la mission ; l'architecte confirme ou signale un désaccord.
create function public.engineering_fee_payment_v1(p_mandate_id uuid,p_installment_no integer,p_amount_millimes bigint,p_paid_on date,p_method text,p_idempotency_key text) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; o dao_private.engineering_fee_offers; v dao_private.engineering_fee_payments; v_due bigint; v_noted numeric;
begin
  m:=dao_private.engineering_fee_mandate(p_mandate_id,'client');
  select * into v from dao_private.engineering_fee_payments where mandate_id=m.id and idempotency_key=p_idempotency_key;
  if found then
    if (v.installment_no,v.amount_millimes,v.paid_on,v.method) is distinct from (p_installment_no,p_amount_millimes,p_paid_on,p_method) then
      raise exception using errcode='22023',message='idempotency key already used'; end if;
    return v.id;
  end if;
  select * into o from dao_private.engineering_fee_offers where mandate_id=m.id and state='accepted';
  if o.id is null then raise exception using errcode='23514',message='accepted price required',hint='fee_missing'; end if;
  if p_amount_millimes is null or p_amount_millimes not between 1 and 100000000000000 or coalesce(p_method,'') not in ('cash','transfer','cheque','other')
     or coalesce(p_idempotency_key,'') !~ '^[A-Za-z0-9._:-]{8,100}$' then raise exception using errcode='22023',message='invalid payment',hint='fee_amount'; end if;
  if p_paid_on is null or p_paid_on<date '2000-01-01' or p_paid_on>(now() at time zone 'Africa/Tunis')::date then
    raise exception using errcode='22023',message='payment date cannot be in the future',hint='fee_date'; end if;
  if o.kind='fixed' then
    v_due:=(o.installments->(p_installment_no-1)->>'amountMillimes')::bigint;
    if p_installment_no is null or p_installment_no<1 or v_due is null then raise exception using errcode='22023',message='planned payment required',hint='fee_installments'; end if;
    select coalesce(sum(amount_millimes),0) into v_noted from dao_private.engineering_fee_payments where offer_id=o.id and installment_no=p_installment_no and state<>'withdrawn';
    if v_noted+p_amount_millimes>v_due then raise exception using errcode='23514',message='more than the planned payment',hint='fee_over'; end if;
  elsif p_installment_no is not null then raise exception using errcode='22023',message='no planned payment',hint='fee_installments'; end if;
  insert into dao_private.engineering_fee_payments(mandate_id,offer_id,declared_by,installment_no,amount_millimes,paid_on,method,idempotency_key)
    values(m.id,o.id,auth.uid(),p_installment_no,p_amount_millimes,p_paid_on,p_method,p_idempotency_key) returning * into v;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'engineering_fee_payment_declared','project',m.project_id,jsonb_build_object('mandate_id',m.id,'payment_id',v.id));
  perform dao_private.engineering_fee_notify(m,'architect','engineering_mandate_paid',v.id);
  return v.id;
end; $$;
create function public.engineering_fee_payment_answer_v1(p_payment_id uuid,p_action text,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; v dao_private.engineering_fee_payments; v_mandate uuid; v_to text; v_reason text:=nullif(btrim(coalesce(p_reason,'')),'');
begin
  v_to:=case p_action when 'confirm' then 'confirmed' when 'dispute' then 'disputed' when 'withdraw' then 'withdrawn' end;
  if v_to is null then raise exception using errcode='22023',message='invalid action'; end if;
  select mandate_id into v_mandate from dao_private.engineering_fee_payments where id=p_payment_id;
  m:=dao_private.engineering_fee_mandate(v_mandate,case when p_action='withdraw' then 'client' else 'architect' end);
  select * into v from dao_private.engineering_fee_payments where id=p_payment_id for update;
  if v.state=v_to then return; end if;
  if v.state not in ('declared','disputed') then raise exception using errcode='23514',message='payment is closed',hint='fee_closed'; end if;
  if p_action='dispute' and (v_reason is null or length(v_reason) not between 5 and 500) then raise exception using errcode='22023',message='reason required',hint='fee_reason'; end if;
  update dao_private.engineering_fee_payments set state=v_to,answered_at=now(),reason=case when p_action='dispute' then v_reason else reason end where id=v.id;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'engineering_fee_payment_'||v_to,'project',m.project_id,jsonb_build_object('mandate_id',m.id,'payment_id',v.id));
  if p_action='dispute' then perform dao_private.engineering_fee_notify(m,'client','engineering_mandate_payment_disputed',v.id); end if;
end; $$;

-- Lecture commune : le Client pour un chantier, l'architecte pour toutes ses missions. Jamais un prix de lot ni d'offre d'Artisan.
create function public.engineering_fees_v1(p_project_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then raise exception using errcode='42501',message='active authentication required'; end if;
  if p_project_id is not null and not exists(select 1 from public.projects where id=p_project_id and client_id=auth.uid()) then
    raise exception using errcode='42501',message='project client required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('mandateId',m.id,'projectId',m.project_id,'status',m.status,'missions',to_jsonb(m.missions),'createdAt',m.created_at,
      'site',coalesce((select v.title from public.project_versions v where v.project_id=m.project_id order by v.version_no desc limit 1),'Chantier'),
      'name',coalesce(pro.practice_name,who.display_name),
      'offer',case when o.id is not null then jsonb_build_object('id',o.id,'kind',o.kind,'amountMillimes',o.amount_millimes::text,'installments',o.installments,'state',o.state,'createdAt',o.created_at,'answeredAt',o.answered_at) end,
      'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'installmentNo',p.installment_no,'amountMillimes',p.amount_millimes::text,'paidOn',p.paid_on,'method',p.method,
          'state',p.state,'reason',case when p.state='disputed' then p.reason end) order by p.paid_on desc,p.seq desc)
        from dao_private.engineering_fee_payments p where p.mandate_id=m.id and p.state<>'withdrawn'),'[]'::jsonb)) order by m.created_at desc,m.id)
    from public.engineering_mandates m join public.projects pr on pr.id=m.project_id join public.profiles who on who.user_id=m.professional_id
    left join public.engineering_professionals pro on pro.user_id=m.professional_id
    left join lateral (select x.* from dao_private.engineering_fee_offers x where x.mandate_id=m.id and x.state in ('open','accepted','refused') order by (x.state='accepted') desc,x.seq desc limit 1) o on true
    where cardinality(m.missions)>0 and case when p_project_id is not null then m.project_id=p_project_id else m.professional_id=auth.uid() end
      and (o.id is not null or m.status in ('proposed','active'))),'[]'::jsonb);
end; $$;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

-- Notifications. « Mission acceptée » n'est pas renvoyée au Client quand c'est lui qui vient d'accepter le prix.
select pg_temp.patch('dao_private.engineering_mandate_notification()','elsif new.action=''accepted'' then','elsif new.action=''accepted'' and new.actor_id=owner_id then return new;
  elsif new.action=''accepted'' then');
select pg_temp.patch('dao_private.notification_visible(public.notifications)','  elsif n.kind like ''technical\_control\_%'' then',
$b$  elsif n.kind in ('engineering_mandate_priced','engineering_mandate_payment_disputed') then
    return workspace='client' and dao_private.engineering_fee_party(dao_private.notification_uuid(n.payload->>'mandate_id'))='client';
  elsif n.kind in ('engineering_mandate_price_answered','engineering_mandate_paid') then
    return workspace='contractor' and dao_private.engineering_fee_party(dao_private.notification_uuid(n.payload->>'mandate_id'))='architect';
  elsif n.kind like 'technical\_control\_%' then$b$);

revoke all on function dao_private.engineering_fee_frozen(),dao_private.engineering_fee_party(uuid),dao_private.engineering_fee_mandate(uuid,text),
  dao_private.engineering_fee_notify(public.engineering_mandates,text,text,uuid),dao_private.engineering_fee_mandate_answered(),
  public.engineering_fee_offer_v1(uuid,text,bigint,jsonb),public.engineering_fee_answer_v1(uuid,boolean),
  public.engineering_fee_payment_v1(uuid,integer,bigint,date,text,text),public.engineering_fee_payment_answer_v1(uuid,text,text),
  public.engineering_fees_v1(uuid) from public,anon,authenticated;
grant execute on function public.engineering_fee_offer_v1(uuid,text,bigint,jsonb),public.engineering_fee_answer_v1(uuid,boolean),
  public.engineering_fee_payment_v1(uuid,integer,bigint,date,text,text),public.engineering_fee_payment_answer_v1(uuid,text,text),
  public.engineering_fees_v1(uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
