import test from 'node:test';
import assert from 'node:assert/strict';
import { isManager } from './roles.js';

test('financial alerts and weekly financial brief are manager-only', () => {
  assert.equal(isManager('owner'), true);
  assert.equal(isManager('admin'), true);
  assert.equal(isManager('sales'), false);
  assert.equal(isManager('outreach'), false);
  assert.equal(isManager('developer'), false);
});
