-- Montant confirmé de chaque échéance, lu sur la version convenue. Un versement garde la version de son échéance :
-- le numéro seul ne suffit plus dès que les conditions changent. Lecture seule, aucun droit modifié.
begin;
create or replace function dao_private.lot_payment_installments(p_award_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', i.no, 'label', i.entry->>'label', 'dueDate', i.entry->>'due_date',
      'amountMillimes', i.entry->>'amount_millimes', 'status', coalesce(e.event_type, 'pending'),
      'confirmedMillimes', (select coalesce(sum(p.amount_millimes), 0)::text from public.lot_payments p
        where p.agreement_version_id = v.id and p.installment_no = i.no and dao_private.lot_payment_state(p.id) = 'confirmed')) order by i.no), '[]'::jsonb)
  from public.precontract_agreements ag
  cross join lateral dao_private.precontract_latest_agreed_version(ag.id) v
  cross join lateral jsonb_array_elements(coalesce(v.content#>'{terms,installments}', '[]'::jsonb)) with ordinality i(entry, no)
  left join lateral (select ev.event_type from public.precontract_installment_events ev
    where ev.agreement_version_id = v.id and ev.installment_no = i.no order by ev.created_at desc, ev.event_seq desc limit 1) e on true
  where ag.award_id = p_award_id and v.id is not null;
$$;
notify pgrst, 'reload schema';
commit;
