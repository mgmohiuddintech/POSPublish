CREATE OR REPLACE FUNCTION pos.shift_totals(p_shift_ids uuid[])
RETURNS TABLE (shift_id uuid, kind text, method text, platform text, sales_count bigint, amount numeric)
LANGUAGE sql
STABLE
SET search_path TO 'pos', 'public'
AS $function$
  SELECT r.shift_id, 'sales'::text, ''::text, ''::text, count(*), coalesce(sum(r.total), 0)
  FROM pos.retails r
  WHERE r.shift_id = ANY (p_shift_ids) AND r.status <> 'voided'
  GROUP BY r.shift_id
  UNION ALL
  SELECT r.shift_id, 'payment'::text, rp.method, coalesce(rp.platform, ''), count(*), coalesce(sum(rp.amount), 0)
  FROM pos.retail_payments rp
  JOIN pos.retails r ON r.id = rp.retail_id
  WHERE r.shift_id = ANY (p_shift_ids) AND r.status <> 'voided'
  GROUP BY r.shift_id, rp.method, coalesce(rp.platform, '');
$function$;

REVOKE EXECUTE ON FUNCTION pos.shift_totals(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pos.shift_totals(uuid[]) TO service_role;