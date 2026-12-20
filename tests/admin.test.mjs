import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAdminKey } from '../src/admin.js';

test('어드민 키: 정확히 같아야 하고, 설정이 없거나 짧으면 항상 거부', async () => {
  const key = 'x'.repeat(20);
  assert.equal(await isAdminKey(key, key), true);
  assert.equal(await isAdminKey(key, key + 'y'), false);
  assert.equal(await isAdminKey(key, null), false);
  assert.equal(await isAdminKey(undefined, undefined), false);
  assert.equal(await isAdminKey('', ''), false);
  assert.equal(await isAdminKey('short', 'short'), false);
});
