import { test, expect } from '@playwright/test';

const content = 'قائمة اليوم\nشراء الحليب 🥛\nCall at 5';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await expect(editor).toBeFocused();
  await editor.fill(content);
});

test('Arabic text and pin survive reload and can be found by body text', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await expect(editor).toHaveCSS('direction', 'rtl');
  await page.getByRole('button', { name: 'Pin Note' }).click();
  await page.getByRole('button', { name: 'Back to notes' }).click();
  await page.reload();

  const search = page.getByRole('searchbox', { name: 'Search notes' });
  await search.fill('coffee');
  await expect(page.getByText('No Notes Found')).toBeVisible();
  await search.fill('الحليب');
  await page.getByRole('button', { name: /^Pinned note: قائمة اليوم/ }).click();
  await expect(editor).toHaveValue(content);
});

test('deleted notes are read-only until recovered', async ({ page }) => {
  await page.getByRole('button', { name: 'Delete note' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Recently Deleted' }).click();
  await expect(page.getByText('No Notes', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Recently Deleted' }).click();
  const note = page.getByRole('button', { name: /^Open note: قائمة اليوم/ });
  await note.click();
  const deleted = page.getByRole('textbox', { name: 'Deleted note text' });
  await expect(deleted).toHaveValue(content);
  await expect(deleted).not.toBeEditable();
  await page.getByRole('button', { name: 'Recover' }).click();
  await note.click();
  const editor = page.getByRole('textbox', { name: 'Note text' });
  await expect(editor).toBeEditable();
  await expect(editor).toHaveValue(content);
});

test('sharing falls back to manual selection without Web Share or Clipboard', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.getByRole('button', { name: 'Share Note' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Copy Note' }).click();
  const text = page.getByRole('textbox', { name: 'Note to copy' });
  await expect(text).toHaveValue(content);
  await expect(text).toBeFocused();
  await expect(text).toHaveJSProperty('selectionStart', 0);
  await expect(text).toHaveJSProperty('selectionEnd', content.length);
});
