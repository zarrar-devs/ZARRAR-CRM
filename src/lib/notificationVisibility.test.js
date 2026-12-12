import test from 'node:test';
import assert from 'node:assert/strict';
import { canShowDashboardNotifications } from './notificationVisibility.js';

const activeTab = { pathname: '/', visibilityState: 'visible', hasFocus: true, online: true };

test('shows paid-closing popups on the active dashboard', () => {
  assert.equal(canShowDashboardNotifications(activeTab), true);
});

test('shows paid-closing popups on every active CRM route', () => {
  for (const pathname of ['/closings', '/clients', '/tools', '/finance', '/materials']) {
    assert.equal(canShowDashboardNotifications({ ...activeTab, pathname }), true, `Expected popup on ${pathname}`);
  }
});

test('does not show popups in a hidden browser tab or an unfocused window', () => {
  assert.equal(canShowDashboardNotifications({ ...activeTab, visibilityState: 'hidden' }), false);
  assert.equal(canShowDashboardNotifications({ ...activeTab, hasFocus: false }), false);
});

test('does not show popups while offline', () => {
  assert.equal(canShowDashboardNotifications({ ...activeTab, online: false }), false);
});
