import { readFile, stat } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { phones, requestOtp, submitReport, uniqueTitle } from './helpers.ts'

const mailLog = process.env.SIH_TEST_MAIL_LOG
const password = 'Synthetic pilot passphrase only'
test.skip(!mailLog, 'Set SIH_TEST_MAIL_LOG for the local SMTP capture.')

async function mailValue(address: string, content: RegExp, offset = 0) {
  let value = ''
  await expect.poll(async () => {
    const log = (await readFile(mailLog!)).subarray(offset).toString('utf8')
    const messages = log.split('---------- MESSAGE FOLLOWS ----------')
    value = messages.filter(message => message.includes(address) && content.test(message)).at(-1)?.match(content)?.[1] || ''
    return Boolean(value)
  }, {message: 'Expected synthetic mail in the local SMTP capture'}).toBe(true)
  return value
}

async function activate(page: Page, email: string) {
  const token = await mailValue(email, /#([\w-]{43})/)
  await page.goto(`/activate-account#${token}`)
  await expect.poll(() => new URL(page.url()).hash.length).toBe(0)
  await page.getByLabel('New password', {exact: true}).fill(password)
  await page.getByLabel('Confirm password', {exact: true}).fill(password)
  await page.getByRole('button', {name: 'Save password', exact: true}).click()
  await expect(page.getByText('Your password was saved.')).toBeVisible()
}

async function signIn(page: Page, email: string, returnFromReport = false) {
  await page.goto(returnFromReport ? '/submit' : '/login')
  await page.getByLabel('Email', {exact: true}).fill(email)
  await page.getByLabel('Password', {exact: true}).fill(password)
  const offset = (await stat(mailLog!)).size
  await page.getByRole('button', {name: 'Send sign-in code', exact: true}).click()
  const code = await mailValue(email, /code is (\d{6})/, offset)
  await page.getByLabel('Email code', {exact: true}).fill(code)
  await page.getByRole('button', {name: 'Verify and sign in', exact: true}).click()
  await expect(page.getByRole('button', {name: 'Log out', exact: true})).toBeVisible()
}

async function apply(page: Page, email: string, name: string, role: 'UNIVERSITY' | 'INDUSTRY') {
  await page.goto('/login')
  await page.getByRole('button', {name: 'Apply for university or industry access'}).click()
  await page.getByLabel('Name', {exact: true}).fill(name)
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Requested role').selectOption(role)
  await page.getByLabel('Organization name').fill(role === 'UNIVERSITY' ? 'University 1' : 'Industry 1')
  await page.getByLabel('Job title or department').fill('Pilot lead')
  await page.getByRole('button', {name: 'Submit application'}).click()
  await expect(page.getByText('Application status pending.')).toBeVisible()
  return (await page.locator('code').textContent())!
}

test('email citizen and approved partners can activate and sign in', async ({browser}) => {
  const civic = await browser.newPage({viewport: {width: 390, height: 844}})
  const admin = await browser.newPage()
  const partner = await browser.newPage()
  const stamp = Date.now()
  const citizen = `citizen-${stamp}@example.invalid`
  const university = `university-${stamp}@example.invalid`
  const industry = `industry-${stamp}@example.invalid`
  const rejected = `rejected-${stamp}@example.invalid`
  await civic.goto('/login')
  await civic.getByRole('button', {name: 'Create a citizen account'}).click()
  await civic.getByLabel('Name', {exact: true}).fill('Pilot citizen')
  await civic.getByLabel('Email', {exact: true}).fill(citizen)
  await civic.getByRole('button', {name: 'Send link'}).click()
  await expect(civic.getByRole('status').filter({hasText: 'check your inbox'})).toBeVisible()
  await activate(civic, citizen)
  await signIn(civic, citizen, true)
  await expect(civic).toHaveURL(/\/submit$/)
  const title = uniqueTitle('Email sign-in pilot report')
  const report = await submitReport(civic, title)
  await civic.getByRole('button', {name: 'Log out', exact: true}).click()
  await signIn(civic, citizen)
  await expect(civic.getByRole('link', {name: title, exact: true})).toHaveAttribute('href', report)

  const faculty = `Faculty ${stamp}`
  const sponsor = `Sponsor ${stamp}`
  const denied = `Denied ${stamp}`
  const facultyReference = await apply(partner, university, faculty, 'UNIVERSITY')
  await apply(partner, industry, sponsor, 'INDUSTRY')
  const deniedReference = await apply(partner, rejected, denied, 'INDUSTRY')
  await admin.goto('/login')
  await admin.getByRole('button', {name: 'Sign in with phone'}).click()
  await expect(admin.getByRole('button', {name: 'Sign in with email'})).toBeVisible()
  await expect(admin.getByRole('button', {name: 'Apply for university or industry access'})).toBeVisible()
  const otp = await requestOtp(admin, phones.ADMIN)
  await admin.getByLabel('OTP', {exact: true}).fill(otp)
  await admin.getByRole('button', {name: 'Verify and log in'}).click()
  await expect(admin.locator('header')).toContainText('(ADMIN)')
  await admin.goto('/admin/accounts')
  for (const [name, organization] of [[faculty, 'University 1'], [sponsor, 'Industry 1']]) {
    await admin.getByRole('button', {name: `Review ${name} at ${organization}`}).click()
    const review = admin.locator('article').filter({has: admin.getByRole('heading', {name, exact: true})})
    const option = review.getByRole('option', {name: organization, exact: true})
    await expect(option).toBeAttached()
    await review.getByRole('combobox', {name: 'Organization'}).selectOption({label: organization})
    await review.getByLabel('Internal verification note').fill('Affiliation verified using a synthetic fixture.')
    await review.getByRole('button', {name: 'Approve application'}).click()
    await expect(admin.getByText('Approval saved and activation email sent.')).toBeVisible()
    await expect(review).toHaveCount(0)
  }
  await admin.getByRole('button', {name: `Review ${denied} at Industry 1`}).click()
  await admin.getByRole('combobox', {name: 'Application decision'}).selectOption('REJECTED')
  await admin.getByLabel('Message to applicant').fill('Affiliation could not be verified.')
  await admin.getByRole('button', {name: 'Reject application'}).click()
  await expect(admin.getByText('Rejection saved.')).toBeVisible()

  await partner.getByRole('button', {name: 'Check application status', exact: true}).first().click()
  await partner.getByLabel('Private reference').fill(facultyReference)
  await partner.getByRole('button', {name: 'Check status', exact: true}).click()
  await expect(partner.getByText('Application status approved.')).toBeVisible()
  await partner.getByLabel('Private reference').fill(deniedReference)
  await partner.getByRole('button', {name: 'Check status', exact: true}).click()
  await expect(partner.getByText('Affiliation could not be verified.')).toBeVisible()
  await activate(partner, university)
  await signIn(partner, university)
  await expect(partner).toHaveURL(/\/university\/inbox$/)
  await partner.getByRole('button', {name: 'Log out', exact: true}).click()
  await activate(partner, industry)
  await signIn(partner, industry)
  await expect(partner).toHaveURL(/\/industry$/)
  await Promise.all([civic.close(), admin.close(), partner.close()])
})
