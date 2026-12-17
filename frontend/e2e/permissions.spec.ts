import { expect, test } from '@playwright/test'
import { login, phones, phoneSignIn, requestOtp, uniqueTitle } from './helpers.ts'

test('citizen returns from sign-in, corrects the report and finds it again',async({page})=>{
  await page.goto('/submit')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText(/You will return to the report form/)).toBeVisible()
  const code=await requestOtp(page,phones.CITIZEN)
  await page.getByLabel('OTP',{exact:true}).fill(code)
  await page.getByRole('button',{name:'Verify and log in',exact:true}).click()
  await expect(page).toHaveURL(/\/submit$/)
  const title=uniqueTitle('Citizen correction')
  await page.getByLabel('Title',{exact:true}).fill(title)
  await page.getByRole('button',{name:'Submit challenge',exact:true}).click()
  await expect(page.locator('.submission-feedback')).toBeFocused()
  await page.getByRole('link',{name:'description is required.'}).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Description',{exact:true})).toBeFocused()
  await page.getByLabel('Description',{exact:true}).fill('The village borewell needs inspection.')
  await page.getByLabel('District',{exact:true}).fill('Gumla')
  await page.getByLabel('Latitude',{exact:true}).fill('23.044')
  await page.getByLabel('Longitude',{exact:true}).fill('84.542')
  await expect(page.getByLabel('Title',{exact:true})).toHaveValue(title)
  await page.getByRole('button',{name:'Submit challenge',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Your report was submitted.'})).toBeFocused()
  const path=await page.getByRole('link',{name:'View your challenge'}).getAttribute('href')
  await page.getByRole('link',{name:'Follow progress in My challenges'}).click()
  await expect(page.getByRole('link',{name:title,exact:true})).toHaveAttribute('href',path!)
})

test('citizen visiting an admin route reaches not allowed', async ({ page }) => {
  await login(page, 'CITIZEN')
  await page.goto('/admin/validation')
  await expect(page).toHaveURL(/\/not-allowed$/)
  await expect(page.getByRole('heading', { name: 'Not allowed', exact: true })).toBeVisible()
})

test('logged-out visitor to a protected route reaches login', async ({ page }) => {
  // Each test receives an isolated browser context with no saved authentication.
  await page.goto('/admin/allocation')
  await expect(page).toHaveURL(/\/login$/)
  await expect(phoneSignIn(page)).toBeVisible()
  const code=await requestOtp(page,phones.ADMIN)
  await page.getByLabel('OTP',{exact:true}).fill(code)
  await page.getByRole('button',{name:'Verify and log in'}).click()
  await expect(page).toHaveURL(/\/admin\/allocation$/)
})

test('wrong OTP displays the actual backend message', async ({ page }) => {
  await page.goto('/login')
  const valid = await requestOtp(page, phones.CITIZEN)
  // Deterministically wrong, even when the real OTP happens to be 000000.
  const wrong = valid === '000000' ? '000001' : '000000'
  await page.getByLabel('OTP', { exact: true }).fill(wrong)
  const failure = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/otp/verify' && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Verify and log in', exact: true }).click()
  const response = await failure
  // Never inspect a successful verification body (which contains a token).
  expect(response.ok()).toBe(false)
  const body: { message: string } = await response.json()
  expect(typeof body.message).toBe('string')
  expect(body.message.length).toBeGreaterThan(0)
  await expect(page.getByRole('alert')).toContainText(body.message)
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toHaveCount(0)
})
