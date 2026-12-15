import { expect, test } from '@playwright/test'
import { detailValue, findReport, login, move, submitReport, uniqueTitle } from './helpers.ts'

test('Gumla borewell: citizen report through government PILOT', async ({ page }) => {
  const title = uniqueTitle()
  const projectTitle = `Water testing project ${title}`
  const teamName = `Gumla team ${Date.now()}`
  const milestoneTitle = `Filter prototype ${Date.now()}`

  await login(page, 'CITIZEN')
  const original = await submitReport(page, title)
  await page.goto('/my-challenges')
  await expect(await findReport(page, title, original, 'own')).toContainText('Status: Submitted')
  // Same text and affected count, roughly 111 metres north of the first report.
  const duplicate = await submitReport(page, title, '23.045')
  expect(duplicate).not.toBe(original)
  await page.goto('/my-challenges')
  await expect(await findReport(page, title, duplicate, 'own')).toContainText('Status: Submitted')

  await login(page, 'ADMIN')
  await page.goto('/admin/validation')
  let report = await findReport(page, title, duplicate, 'admin')
  await report.getByRole('button', {name:'View duplicate candidates'}).click()
  await expect(report.getByRole('region',{name:'Duplicate review',exact:true})
    .locator(`a[href="${original}"]`)).toBeVisible()
  await expect(report.getByText('Report to merge',{exact:true})).toBeVisible()
  await report.getByRole('button', {name:`Use ${title} as original`,exact:true}).click()
  await expect(report.getByLabel('Original report to keep', { exact: true })).toHaveValue(original.split('/').at(-1)!)
  await report.getByRole('button', { name: `Merge into ${title}`, exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `${title}: merged into` })).toBeVisible()
  await page.goto(original)
  await detailValue(page, 'Affected people', '10')

  await page.goto('/admin/validation')
  report = await findReport(page, title, original, 'admin')
  await report.locator('select').selectOption('WATER_SANITATION')
  await report.getByRole('button', { name: 'Confirm category', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `${title}: category confirmed.` })).toBeVisible()
  // Mutations rebuild the queue and may change pagination; rediscover by run title/ID.
  await page.goto('/admin/validation')
  report = await findReport(page, title, original, 'admin')
  await report.getByRole('button', { name: 'Validate', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `${title}: validated.` })).toBeVisible()
  await page.goto('/admin/validation')
  report = await findReport(page, title, original, 'admin')
  await report.locator('select').selectOption('WATER_SANITATION')
  await report.getByRole('button', { name: 'Categorize', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `${title}: categorized.` })).toBeVisible()

  await page.goto('/admin/allocation')
  report = await findReport(page, title, original, 'admin')
  await report.getByRole('button', { name: 'View ranked universities', exact: true }).click()
  // Explicitly select University 1 regardless of ranking position.
  await report.getByRole('button', { name: 'Select University 1', exact: true }).click()
  const universityId = await report.getByLabel('University ID', { exact: true }).inputValue()
  expect(universityId).toMatch(/^[0-9a-f-]{36}$/i)
  await report.getByRole('button', { name: 'Assign university', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: `${title}: university assigned.` })).toBeVisible()

  await login(page, 'UNIVERSITY')
  await page.goto(original)
  await detailValue(page, 'Private coordinates', '23.044, 84.542')
  await page.goto('/university/inbox')
  report = await findReport(page, title, original, 'inbox')
  await expect(report.getByRole('region', { name: 'Next action' })).toContainText('accept or decline')
  await report.getByRole('button', { name: 'Accept assignment', exact: true }).click()
  await expect(report.getByRole('region', { name: 'Next action' })).toContainText('Prepare and review the proposal')
  await expect(report.locator('dt').filter({hasText:/^Response$/}).locator('xpath=following-sibling::dd[1]')).toHaveText('Accepted')
  await report.getByRole('button', { name: 'Generate draft', exact: true }).click()
  await expect(report.getByRole('status').filter({ hasText: 'DRAFT — the team must review' })).toBeVisible()
  const draft = await report.locator('form textarea').inputValue()
  expect(draft.trim().length).toBeGreaterThan(0)
  await report.locator('input[name="title"]').fill(projectTitle)
  await report.locator('input[name="teamName"]').fill(teamName)
  await report.locator('form textarea').fill(`${draft}\nTeam reviewed: survey, test water and build a filter prototype.`)
  // The API persists the reviewed proposal and creates the project together.
  await report.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/i)
  await expect(page.getByRole('heading', { name: projectTitle, exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Next action' })).toContainText('Responsible role: INDUSTRY')
  const projectPath = new URL(page.url()).pathname
  await page.getByRole('button', { name: 'Generate draft', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Discard draft', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Discard draft', exact: true }).click()
  await page.getByRole('button', { name: 'Save proposal', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Your proposal was saved.' })).toBeVisible()

  await page.getByRole('button', { name: 'Add team member', exact: true }).click()
  await page.getByRole('button', { name: 'Add team member', exact: true }).click()
  await page.getByRole('combobox', { name: 'Faculty member', exact: true }).nth(0).selectOption({label:'Synthetic Profile 1'})
  await page.getByRole('combobox', { name: 'Team role', exact: true }).nth(0).selectOption('LEAD')
  await page.getByRole('combobox', { name: 'Faculty member', exact: true }).nth(1).selectOption({label:'Synthetic Profile 2'})
  await page.getByRole('combobox', { name: 'Team role', exact: true }).nth(1).selectOption('MEMBER')
  await page.getByRole('button', { name: 'Save team', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Your team was saved.' })).toBeVisible()
  await page.reload()
  await expect(page.getByText(/Synthetic Profile 1: LEAD/)).toBeVisible()
  await expect(page.getByText(/Synthetic Profile 2: MEMBER/)).toBeVisible()

  const add = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Add milestone', exact: true }) })
  await add.getByLabel('Milestone title', { exact: true }).fill(milestoneTitle)
  await add.getByLabel('Description', { exact: true }).fill('Build and bench test a borewell filter prototype')
  await add.getByLabel('Due date', { exact: true }).fill('2030-01-01')
  await add.getByRole('button', { name: 'Add milestone', exact: true }).click()
  await expect(add.getByRole('status').filter({ hasText: 'Your milestone was saved.' })).toBeVisible()
  const milestone = page.getByRole('article').filter({ has: page.getByRole('heading', { name: milestoneTitle, exact: true }) })
  await expect(milestone).toBeVisible()
  await milestone.locator('select').selectOption('COMPLETED')
  await milestone.getByLabel('Outcome', { exact: true }).fill('Prototype filter tested; water quality recorded for the pilot.')
  await milestone.getByRole('button', { name: 'Update milestone', exact: true }).click()
  await expect(milestone.locator('dt').filter({hasText:/^Outcome$/}).locator('xpath=following-sibling::dd[1]')).toHaveText('Prototype filter tested; water quality recorded for the pilot.')

  await login(page, 'INDUSTRY')
  await page.goto(projectPath)
  await page.getByRole('combobox', { name: 'Support type' }).selectOption('FUNDING')
  await page.getByLabel('Amount', { exact: true }).fill('50000')
  await page.getByLabel('Currency', { exact: true }).fill('INR')
  await page.getByLabel('Support description', { exact: true }).fill(`Fund borewell pilot for ${title}`)
  await page.getByRole('button', { name: 'Submit pledge', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Your pledge was recorded.' })).toBeVisible()
  await detailValue(page,'Status','INDUSTRY_CONNECTED')

  // Required state-machine edge before government approval; evidence exists above.
  await login(page, 'UNIVERSITY')
  await page.goto(projectPath)
  await move(page, 'PROTOTYPE')
  await detailValue(page,'Status','PROTOTYPE')

  await login(page, 'GOVERNMENT')
  await page.goto(projectPath)
  await move(page, 'PILOT', 'Reviewed completed prototype evidence; approve a supervised Gumla pilot.')
  await detailValue(page,'Status','PILOT')

  await page.goto(original)
  await detailValue(page, 'Status', 'PILOT')
  const timeline = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lifecycle timeline', exact: true }) }).getByRole('listitem')
  // Acceptance changes the response only; it does not add a lifecycle event.
  const expected = [
    'New report → SUBMITTED', 'SUBMITTED → VALIDATED', 'VALIDATED → CATEGORIZED',
    'CATEGORIZED → ASSIGNED', 'ASSIGNED → PROPOSAL_CREATED',
    'PROPOSAL_CREATED → INDUSTRY_CONNECTED', 'INDUSTRY_CONNECTED → PROTOTYPE', 'PROTOTYPE → PILOT',
  ]
  await expect(timeline).toHaveCount(expected.length)
  for (const [index, transition] of expected.entries()) await expect(timeline.nth(index)).toContainText(transition)
  const dates: number[] = []
  for (const time of await timeline.locator('time').all()) dates.push(Date.parse(await time.getAttribute('datetime') || ''))
  expect(dates.every(Number.isFinite)).toBe(true)
  expect(dates).toEqual([...dates].sort((a, b) => a - b))
})

test('the owner and admin can view a private photo and the admin can merge from detail', async ({ page }) => {
  const title = uniqueTitle('Private photo report')
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1kAAAAASUVORK5CYII=', 'base64')
  await login(page, 'CITIZEN')
  const original = await submitReport(page, title, '23.044', undefined, photo)
  const duplicate = await submitReport(page, title, '23.045')
  for (const role of ['CITIZEN', 'ADMIN'] as const) {
    if (role === 'ADMIN') await login(page, role)
    await page.goto(original)
    await page.getByRole('button', {name:'View private photo'}).click()
    const image = page.getByRole('img', {name:'Photo attached by the reporter'})
    await expect(image).toHaveJSProperty('naturalWidth', 1)
    await page.getByRole('button', {name:'Hide private photo'}).click()
    await expect(image).toHaveCount(0)
  }
  await page.goto(duplicate)
  await page.getByRole('button', {name:'View duplicate candidates'}).click()
  await page.getByRole('button', {name:`Use ${title} as original`,exact:true}).click()
  await page.getByRole('button', {name:`Merge into ${title}`,exact:true}).click()
  await expect(page).toHaveURL(new RegExp(original + '$'))
  await detailValue(page, 'Affected people', '10')
})
