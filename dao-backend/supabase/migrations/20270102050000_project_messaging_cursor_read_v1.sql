begin;

-- Cursor stable across messages with the same timestamp; keep the original RPC as a compatibility surface.
create function dao_private.list_conversation_messages_page(
  p_conversation_id uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare safe_limit integer:=least(greatest(coalesce(p_limit,30),1),50);
begin
  if not dao_private.conversation(p_conversation_id) then
    raise exception using errcode='42501',message='Conversation non autorisée';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at,x.id) from (
    select m.id,m.created_at,m.author_id,m.body
    from public.messages m
    where m.conversation_id=p_conversation_id
      and (
        p_before is null
        or (p_before_id is null and m.created_at<p_before)
        or (p_before_id is not null and (m.created_at,m.id)<(p_before,p_before_id))
      )
    order by m.created_at desc,m.id desc
    limit safe_limit
  ) x),'[]'::jsonb);
end;
$$;

-- A page acknowledges only message notifications whose IDs were returned to this caller.
create function dao_private.mark_conversation_messages_read(p_conversation_id uuid,p_message_ids uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if not dao_private.conversation(p_conversation_id) then
    raise exception using errcode='42501',message='Conversation non autorisée';
  end if;
  if coalesce(cardinality(p_message_ids),0)=0 then return 0; end if;
  if cardinality(p_message_ids)>50 then
    raise exception using errcode='22023',message='Trop de messages à acquitter';
  end if;
  update public.notifications n set read_at=coalesce(n.read_at,now())
  where n.user_id=auth.uid() and n.kind='project_message' and n.read_at is null
    and n.payload->>'conversation_id'=p_conversation_id::text
    and exists (
      select 1 from public.messages m
      where m.conversation_id=p_conversation_id
        and m.id=any(p_message_ids)
        and m.id::text=n.payload->>'message_id'
    );
  get diagnostics changed=row_count;
  return changed;
end;
$$;

create index if not exists notifications_project_message_lookup_idx
  on public.notifications(user_id,(payload->>'conversation_id'),(payload->>'message_id'))
  where kind='project_message' and read_at is null;

create function public.list_conversation_messages_page(
  p_conversation_id uuid,p_before timestamptz default null,p_before_id uuid default null,p_limit integer default 30
)
returns jsonb language sql security invoker set search_path='' as $$
  select dao_private.list_conversation_messages_page($1,$2,$3,$4);
$$;
create function public.mark_conversation_messages_read(p_conversation_id uuid,p_message_ids uuid[])
returns integer language sql security invoker set search_path='' as $$
  select dao_private.mark_conversation_messages_read($1,$2);
$$;

revoke all on function dao_private.list_conversation_messages_page(uuid,timestamptz,uuid,integer),
  dao_private.mark_conversation_messages_read(uuid,uuid[]) from public,anon,authenticated;
grant execute on function dao_private.list_conversation_messages_page(uuid,timestamptz,uuid,integer),
  dao_private.mark_conversation_messages_read(uuid,uuid[]) to authenticated,service_role;
revoke all on function public.list_conversation_messages_page(uuid,timestamptz,uuid,integer),
  public.mark_conversation_messages_read(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.list_conversation_messages_page(uuid,timestamptz,uuid,integer),
  public.mark_conversation_messages_read(uuid,uuid[]) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
