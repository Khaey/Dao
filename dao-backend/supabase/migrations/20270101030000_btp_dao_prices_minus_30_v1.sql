-- #836 — Baisse générale de 30 % des prix estimés D.A.O. (décision d'Ahmed, 27/12/2026 : prix trop chers par rapport à la réalité).
-- Seule la liste « work_price » de source liste-prix-dao change : ni tarif vérifié ou observé (btp_price_*), ni devis, ni offre,
-- ni estimation déjà enregistrée. Chaque prix reçoit une nouvelle révision ; l'ancienne reste dans l'historique.
-- Arrondis : 0,5 TND sous 100 TND, 5 TND sous 1 000 TND, 50 TND au-delà. Rejouée, la migration ne baisse rien une seconde fois.
do $$
declare v_mark constant text:='Baisse générale de 30 % (27/12/2026)'; v_total integer; v_before integer; v_done integer;
begin
  perform 1 from public.btp_sim_rates where measure='work_price' for update;
  select count(*),count(*) filter (where exists(select 1 from public.btp_sim_rate_revisions m where m.rate_id=r.id and m.source_locator=v_mark))
    into v_total,v_before
    from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision
    join public.btp_sim_sources s on s.id=v.source_id
    where r.measure='work_price' and r.status='verified' and r.verified_revision=r.current_revision and s.code='liste-prix-dao';
  if v_before>0 then raise notice 'prices already lowered: % of %',v_before,v_total; return; end if;
  if v_total<28 then raise exception 'at least 28 estimated prices expected, found %',v_total; end if;

  with current_price as (
    select r.id,r.code,v.revision,v.value_min,v.value_avg,v.value_max,v.source_id,v.note
    from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision
    join public.btp_sim_sources s on s.id=v.source_id
    where r.measure='work_price' and r.status='verified' and r.verified_revision=r.current_revision and s.code='liste-prix-dao'
  ), lowered as (
    select c.*,x.step from current_price c
      cross join lateral (select case when c.value_avg<100000 then 500 when c.value_avg<1000000 then 5000 else 50000 end::bigint as step) x
  ), revisions as (
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_avg,value_max,source_id,source_locator,note)
    select id,revision+1,greatest(1,round(value_min*0.7/step)*step)::bigint,greatest(1,round(value_avg*0.7/step)*step)::bigint,
      greatest(1,round(value_max*0.7/step)*step)::bigint,source_id,v_mark,
      case when code='dao_price_misc' then 'Lot de petits travaux divers : réparations, ferronnerie, ascenseur, évacuation' else note end
    from lowered returning rate_id,revision
  ), events as (
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select rate_id,revision,'revised',v_mark from revisions
  )
  update public.btp_sim_rates r set current_revision=v.revision,verified_revision=v.revision,verified_by=null,verified_at=now(),updated_at=now()
    from revisions v where v.rate_id=r.id;
  get diagnostics v_done=row_count;
  if v_done<>v_total then raise exception 'lowered % prices, expected %',v_done,v_total; end if;
  if (select count(*) from dao_private.btp_dao_price_list_v1())<v_total then raise exception 'a price left the list'; end if;
end $$;
