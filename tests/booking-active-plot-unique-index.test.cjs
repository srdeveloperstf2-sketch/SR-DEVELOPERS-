const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const sql = fs.readFileSync(
  'supabase/migrations/20261203030000_booking_active_plot_unit_unique.sql',
  'utf8'
);

test('booking uniqueness migration checks existing active duplicates before creating the index', () => {
  const preflight = sql.indexOf('DO $$');
  const index = sql.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_project_plot_unit_unique');
  assert.ok(preflight >= 0 && index > preflight, 'duplicate preflight must run before index creation');
  assert.match(sql, /GROUP BY project_id, lower\(btrim\(plot_or_unit\)\)/i);
  assert.match(sql, /HAVING count\(\*\) > 1/i);
  assert.match(sql, /RAISE EXCEPTION/i);
});

test('active plot/unit uniqueness normalizes case and surrounding whitespace', () => {
  assert.match(sql, /ON public\.bookings\s*\(\s*project_id\s*,\s*lower\(btrim\(plot_or_unit\)\)\s*\)/i);
  assert.match(sql, /nullif\(btrim\(plot_or_unit\),\s*''\)\s+IS NOT NULL/i);
});

test('cancelled, rejected, and lost bookings do not block a future active booking', () => {
  assert.match(sql, /lower\(btrim\(coalesce\(status,\s*''\)\)\)\s+NOT IN\s*\('cancelled',\s*'rejected',\s*'lost'\)/i);
});

test('migration is additive and idempotent; it does not alter customer or staff rows', () => {
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS/i);
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE FROM|UPDATE|INSERT INTO|ALTER TABLE)\b/i);
});
