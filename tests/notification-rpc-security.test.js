import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/notification_rpc_security_migration.sql', import.meta.url), 'utf8');

test('notification helper is not executable by client roles', () => {
  assert.match(migration, /revoke all on function public\.sr_notify_admins\([\s\S]*?\) from public, anon, authenticated;/i);
});

test('recipients can update read_at only, not notification content', () => {
  assert.match(migration, /revoke update on table public\.admin_notifications from authenticated;/i);
  assert.match(migration, /grant update \(read_at\) on table public\.admin_notifications to authenticated;/i);
});

test('migration is transactional and explicitly gated from production application', () => {
  assert.match(migration, /^begin;/m);
  assert.match(migration, /^commit;/m);
  assert.match(migration, /do not apply to production until backup\/restore preflight and owner approval/i);
});
