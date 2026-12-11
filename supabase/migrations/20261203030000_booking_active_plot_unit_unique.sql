-- S.R. Developers CRM: database-level duplicate prevention for active plot/unit bookings.
-- SOURCE-ONLY PROPOSAL. Do not apply until the live schema/migration history is reconciled,
-- a verified backup exists, and the repository owner approves the migration.
-- This migration is additive: it adds one partial unique index and does not mutate rows.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.bookings
    WHERE project_id IS NOT NULL
      AND nullif(btrim(plot_or_unit), '') IS NOT NULL
      AND lower(btrim(coalesce(status, ''))) NOT IN ('cancelled', 'rejected', 'lost')
    GROUP BY project_id, lower(btrim(plot_or_unit))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot add active booking uniqueness: duplicate project/plot groups exist; reconcile them manually before retrying.';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_project_plot_unit_unique
  ON public.bookings (project_id, lower(btrim(plot_or_unit)))
  WHERE project_id IS NOT NULL
    AND nullif(btrim(plot_or_unit), '') IS NOT NULL
    AND lower(btrim(coalesce(status, ''))) NOT IN ('cancelled', 'rejected', 'lost');
