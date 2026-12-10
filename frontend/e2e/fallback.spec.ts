// Requires the AI service to be STOPPED, while core (dev profile) and Vite stay up.
// Opt in explicitly: E2E_AI_DOWN=1 npm run e2e:fallback
// MANUAL_REVIEW is asserted from the real submission UI; no responses are mocked.
import { expect, test } from '@playwright/test'
import { findReport, login, submitReport, uniqueTitle } from './helpers.ts'

test('AI outage preserves submission and routes it to admin moderation', async ({ page }) => {
  test.skip(process.env.E2E_AI_DOWN !== '1', 'Stop AI and set E2E_AI_DOWN=1 to exercise the real outage fallback')
  const title = uniqueTitle('Gumla borewell AI outage')
  await login(page, 'CITIZEN')
  const challenge = await submitReport(page, title)
  await expect(page.getByRole('status').filter({ hasText: 'Your report is saved and awaiting manual review by a moderator.' })).toBeVisible()
  await page.goto('/my-challenges')
  await expect(await findReport(page, title, challenge, 'own')).toContainText('Status: Submitted')

  await login(page, 'ADMIN')
  await page.goto('/admin/validation')
  const report = await findReport(page, title, challenge, 'admin')
  await expect(report.locator('dt').filter({hasText:/^Status$/}).locator('xpath=following-sibling::dd[1]')).toHaveText('Submitted')
  await expect(report.locator('dt').filter({ hasText: /^AI suggestion$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('None')
  await expect(report.locator('dt').filter({ hasText: /^Review reason$/ }).locator('xpath=following-sibling::dd[1]')).not.toHaveText('No moderation reason recorded.')
  await expect(report.getByRole('button', { name: 'Validate', exact: true })).toBeVisible()
})
