import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTheme, nextTheme, themeColor } from '../src/utils/theme.ts';

test('theme follows system preference unless an in-memory override is selected', () => {
  assert.equal(resolveTheme(true, null), 'dark');
  assert.equal(resolveTheme(false, null), 'light');
  assert.equal(resolveTheme(true, 'light'), 'light');
  assert.equal(resolveTheme(false, 'dark'), 'dark');
  assert.equal(nextTheme('dark'), 'light');
  assert.equal(nextTheme('light'), 'dark');
  assert.equal(themeColor('dark'), '#07112E');
  assert.equal(themeColor('light'), '#F5F7FF');
});
