import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

test('Paid Closings imports the named custom DatePicker component', () => {
  const page = read('../pages/Closings.jsx');
  const picker = read('../components/DatePicker.jsx');
  assert.match(page, /import\s*\{\s*DatePicker\s*\}\s*from\s*['"]\.\.\/components\/DatePicker['"]/);
  assert.match(page, /<DatePicker\b/);
  assert.match(picker, /export\s+function\s+DatePicker\s*\(/);
});

test('Paid-closing toast is mounted globally beside the route outlet shell', () => {
  const layout = read('../components/Layout.jsx');
  assert.match(layout, /<AnnouncementsProvider>[\s\S]*<FinancialDataProvider>[\s\S]*<LayoutShell\s*\/>[\s\S]*<DashboardClosingToasts\s*\/>[\s\S]*<\/FinancialDataProvider>[\s\S]*<\/AnnouncementsProvider>/);
});

test('Paid-closing announcements listen for Appwrite row-create events with a polling fallback', () => {
  const announcements = read('../components/Announcements.jsx');
  assert.match(announcements, /Channel\.tablesdb\(cfg\.db\)\.table\(T\.closings\)\.row\(\)\.create\(\)/);
  assert.match(announcements, /event\?\.events\?\.some/);
  assert.match(announcements, /const POLL_MS = 90 \* 1000/);
});
