import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sql = fs.readFileSync(new URL('../supabase/followup_direct_notifications_migration.sql', import.meta.url), 'utf8');

test('direct followups table gets an insert notification trigger', () => {
  assert.match(sql, /create trigger sr_notify_direct_followup_trg[\s\S]*?after insert on public\.followups/i);
  assert.match(sql, /execute function public\.sr_notify_direct_followup\(\)/i);
});

test('followup notification uses the lead assignee, falling back to creator', () => {
  assert.match(sql, /coalesce\(v_lead\.assigned_to, new\.created_by\)/i);
  assert.match(sql, /perform public\.sr_notify_admins\([\s\S]*?'followup_created'/i);
});

test('notification function is not client executable and migration is transactional', () => {
  assert.match(sql, /begin;[\s\S]*commit;/i);
  assert.match(sql, /revoke all on function public\.sr_notify_direct_followup\(\) from public, anon, authenticated;/i);
});

test('migration documents ordering and production approval gate', () => {
  assert.match(sql, /AFTER activity_notifications_migration\.sql and notification_reporting_chain_migration\.sql/i);
  assert.match(sql, /backup\/restore preflight and owner approval/i);
});
