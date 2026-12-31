-- #1014 — Le Client confie une mission de plus à un architecte déjà présent sur le chantier, par exemple le contrôle.
-- C'est une nouvelle mission : l'architecte l'accepte à part, avec son propre prix. La même mission n'est jamais confiée deux fois.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

select pg_temp.patch('public.engineering_invite_v1(uuid,text,uuid,text[],boolean)','m.professional_id=v_to and cardinality(m.missions)>0','m.professional_id=v_to and m.missions && v_missions');
select pg_temp.patch('public.engineering_team_v1(uuid)','jsonb_build_object(''id'',m.id,''name''','jsonb_build_object(''id'',m.id,''professionalId'',m.professional_id,''name''');

notify pgrst,'reload schema';
commit;
