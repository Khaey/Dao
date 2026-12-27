-- #836 — Sept prix estimés D.A.O. relevés d'après des devis et listes de prix tunisiens de novembre et décembre 2026 (accord d'Ahmed, 28/12/2026).
-- Main-d'œuvre et matériaux compris, HT. Les documents donnent la main-d'œuvre et une partie des matériaux ; sable, carrelage et colle restent
-- des hypothèses : les prix demeurent des estimations. Un prix changé entre-temps dans l'Admin est gardé. Rejouée, la migration ne change rien.
do $$
declare v_mark constant text:='Devis et listes de prix tunisiens, novembre et décembre 2026';
  v_previous constant text:='Baisse générale de 30 % (27/12/2026)'; v_done integer;
begin
  perform 1 from public.btp_sim_rates where measure='work_price' for update;
  with target(code,low,average,high) as (values
    ('btp_work_masonry',36000,45000,54000),('dao_price_inner_plaster',16000,19000,23000),('btp_work_facade_render',22000,26000,31500),
    ('btp_work_tiling',45000,60000,75000),('btp_work_floor_screed_surface',15000,18000,21000),
    ('btp_work_demolition_surface',14000,18000,30000),('btp_work_terrace',92000,110000,135000)
  ), current_price as (
    select r.id,v.revision,v.source_id,v.note,t.low,t.average,t.high
    from target t join public.btp_sim_rates r on r.code=t.code and r.measure='work_price' and r.status='verified' and r.verified_revision=r.current_revision
    join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision and v.source_locator=v_previous
  ), revisions as (
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_avg,value_max,source_id,source_locator,note)
    select id,revision+1,low,average,high,source_id,v_mark,note from current_price returning rate_id,revision
  ), events as (
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select rate_id,revision,'revised',v_mark from revisions
  )
  update public.btp_sim_rates r set current_revision=v.revision,verified_revision=v.revision,verified_by=null,verified_at=now(),updated_at=now()
    from revisions v where v.rate_id=r.id;
  get diagnostics v_done=row_count;
  raise notice 'field prices applied: % of 7',v_done;
end $$;
