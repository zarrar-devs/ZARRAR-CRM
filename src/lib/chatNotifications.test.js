import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMessageNotificationBody,
  buildTabTitle,
  buildUnreadFaviconDataUrl,
  applyChatTabIndicator,
  clearNotificationDeduperForUser,
  clampUnreadCount,
  createNotificationDeduper,
  formatUnreadCount,
  getNotificationPermissionState,
  shouldSuppressDesktopNotification,
} from './chatNotifications.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

test('unread badge count clamps invalid values and formats 99+', () => {
  assert.equal(clampUnreadCount(-2), 0);
  assert.equal(clampUnreadCount('5.9'), 5);
  assert.equal(formatUnreadCount(99), '99');
  assert.equal(formatUnreadCount(100), '99+');
});

test('tab title and generated favicon reflect unread count without overwriting original favicon', () => {
  assert.equal(buildTabTitle('Clients · ZARRAR CRM', 5), '(5) Clients · ZARRAR CRM');
  assert.equal(buildTabTitle('Clients · ZARRAR CRM', 0), 'Clients · ZARRAR CRM');
  assert.equal(buildUnreadFaviconDataUrl(0), '/favicon.svg');
  assert.match(buildUnreadFaviconDataUrl(12), /^data:image\/svg\+xml/);
  assert.match(decodeURIComponent(buildUnreadFaviconDataUrl(12).split(',')[1]), />12<\/text>/);
});

test('permission state never reports enabled when browser permission is denied', () => {
  assert.equal(getNotificationPermissionState({ supported: true, permission: 'denied', desktopEnabled: true }), 'blocked');
  assert.equal(getNotificationPermissionState({ supported: true, permission: 'default', desktopEnabled: true }), 'disabled');
  assert.equal(getNotificationPermissionState({ supported: false, permission: 'granted', desktopEnabled: true }), 'unsupported');
  assert.equal(getNotificationPermissionState({ supported: true, permission: 'granted', desktopEnabled: true }), 'enabled');
});

test('self messages, active viewed conversations and muted conversations are suppressed', () => {
  assert.equal(shouldSuppressDesktopNotification({ senderId: 'p1', currentProfileId: 'p1' }), true);
  assert.equal(shouldSuppressDesktopNotification({ conversationId: 'c1', activeConversationId: 'c1', isDocumentVisible: true, hasWindowFocus: true }), true);
  assert.equal(shouldSuppressDesktopNotification({ conversationId: 'c1', activeConversationId: 'c1', isDocumentVisible: false, hasWindowFocus: false }), false);
  assert.equal(shouldSuppressDesktopNotification({ mutedUntil: '2099-01-01T00:00:00.000Z', now: Date.parse('2026-01-01') }), true);
});

test('notification body supports message previews, private previews and attachment summaries', () => {
  assert.equal(buildMessageNotificationBody({ content: 'hello world' }), 'hello world');
  assert.equal(buildMessageNotificationBody({ content: '<p><strong>Contract</strong> is ready</p>' }), 'Contract is ready');
  assert.equal(buildMessageNotificationBody({ content: 'hello world' }, { showPreview: false }), 'New message');
  assert.equal(buildMessageNotificationBody({ attachments: [{ mime_type: 'image/png' }] }), 'Sent an image');
  assert.equal(buildMessageNotificationBody({ attachments: [{ file_name: 'budget.pdf', mime_type: 'application/pdf' }] }), 'Sent a file: budget.pdf');
});

test('deduper rejects the same message for the same employee but isolates other employees', async () => {
  const storage = new MemoryStorage();
  const dedupe = createNotificationDeduper({ storage, locks: null });
  assert.equal(await dedupe('employee-1', 'message-1'), true);
  assert.equal(await dedupe('employee-1', 'message-1'), false);
  assert.equal(await dedupe('employee-2', 'message-1'), true);
});


test('favicon indicator updates a temporary link href and restores the original href at zero', () => {
  const link = { href: '', getAttribute(name) { return name === 'href' ? '/brand-original.svg' : null; }, setAttribute(name, value) { if (name === 'href') this.href = value; } };
  const head = { appendChild() {} };
  const doc = { head, querySelector: () => link, createElement: () => ({ rel: '', href: '' }) };
  applyChatTabIndicator(3, doc);
  assert.match(link.href, /^data:image\/svg\+xml/);
  applyChatTabIndicator(0, doc);
  assert.equal(link.href, '/brand-original.svg');
});

test('notification de-duplication survives a new document instance through its bounded ID store', async () => {
  const storage = new MemoryStorage();
  const firstDocument = createNotificationDeduper({ storage, locks: null });
  const secondDocument = createNotificationDeduper({ storage, locks: null });
  assert.equal(await firstDocument('employee-1', 'message-2'), true);
  assert.equal(await secondDocument('employee-1', 'message-2'), false);
});


test('logout cleanup removes only the signed-out employee notification dedupe state', () => {
  const storage = new MemoryStorage();
  storage.setItem('zarrar-chat-notified:employee-1', '["message-1"]');
  storage.setItem('zarrar-chat-notified:employee-2', '["message-2"]');
  clearNotificationDeduperForUser('employee-1', storage);
  assert.equal(storage.getItem('zarrar-chat-notified:employee-1'), null);
  assert.equal(storage.getItem('zarrar-chat-notified:employee-2'), '["message-2"]');
});
