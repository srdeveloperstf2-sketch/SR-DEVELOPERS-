-- Database-enforced active plot/unit uniqueness for the cloud-synced booking records.
-- Pre-check aborts safely if existing active duplicates are found; no CRM data is deleted or changed.
-- Apply only after verified backup and production approval.
BEGIN;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.crm_records
    WHERE record_type='booking'
      AND coalesce(lower(payload->>'status'),'') NOT IN ('cancelled','rejected','lost')
      AND nullif(btrim(payload->>'project'),'') IS NOT NULL
      AND nullif(btrim(payload->>'unit'),'') IS NOT NULL
    GROUP BY lower(btrim(payload->>'project')), lower(btrim(payload->>'unit'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate active booking groups found; resolve before creating unique index';
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS crm_records_active_booking_project_unit_uq
  ON public.crm_records (lower(btrim(payload->>'project')), lower(btrim(payload->>'unit')))
  WHERE record_type='booking'
    AND coalesce(lower(payload->>'status'),'') NOT IN ('cancelled','rejected','lost')
    AND nullif(btrim(payload->>'project'),'') IS NOT NULL
    AND nullif(btrim(payload->>'unit'),'') IS NOT NULL;
COMMIT;
