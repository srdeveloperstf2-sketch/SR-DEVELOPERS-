import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync('app.js', 'utf8');
const helperStart = app.indexOf('function nameOf(id){');
const helperEnd = app.indexOf('window.markFollowupDone=', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'CRM view helpers are present');

test('normal CRM views omit follow-ups, visits, bookings and calls whose lead is archived', () => {
  const db = {
    leads: [{ id: 'active-lead', name: 'Visible customer' }],
    followups: [
      { id: 'active-followup', lead: 'active-lead', notes: 'visible note' },
      { id: 'archived-followup', lead: 'archived-lead', notes: 'private archived note' },
      { id: 'legacy-archived-followup', lead_id: 'archived-lead', notes: 'legacy private note' },
    ],
    visits: [
      { id: 'active-visit', lead: 'active-lead', notes: 'visible visit' },
      { id: 'archived-visit', client_id: 'archived-lead', notes: 'private archived visit' },
    ],
    bookings: [
      { id: 'active-booking', lead: 'active-lead', notes: 'visible booking' },
      { id: 'archived-booking', leadId: 'archived-lead', notes: 'private archived booking' },
    ],
    callLogs: [
      { id: 'active-call', lead: 'active-lead', notes: 'visible call' },
      { id: 'archived-call', lead_id: 'archived-lead', notes: 'private archived call' },
    ],
    messages: [{ id: 'unrelated-message', text: 'not lead activity' }],
  };
  const window = {};
  const context = { db, window };
  const source = app.slice(helperStart, helperEnd) + `
    window.visibleRows = {
      followups: list('followups', x => nameOf(x.lead ?? x.lead_id) + ' ' + x.id + ' ' + x.notes),
      visits: list('visits', x => nameOf(x.lead ?? x.client_id) + ' ' + x.id + ' ' + x.notes),
      bookings: list('bookings', x => nameOf(x.lead ?? x.leadId) + ' ' + x.id + ' ' + x.notes),
      callLogs: list('callLogs', x => nameOf(x.lead ?? x.lead_id) + ' ' + x.id + ' ' + x.notes),
      messages: list('messages', x => x.text)
    };
  `;
  vm.runInNewContext(source, context);

  for (const module of ['followups', 'visits', 'bookings', 'callLogs']) {
    assert.match(window.visibleRows[module], /Visible customer/);
    assert.doesNotMatch(window.visibleRows[module], /archived-lead|private archived|Lead (?:deleted|unavailable)/);
  }
  assert.doesNotMatch(window.visibleRows.followups, /legacy-archived-followup/);
  assert.match(window.visibleRows.messages, /not lead activity/);
});

