import { expect, test } from '@playwright/test'

// Synthetic responses isolate layout and recovery checks from backend availability.
const title = 'Contaminated water from the shared village borewell after rainfall ' + 'LongReportTitle'.repeat(12)
const report = {id:'layout-report',title,description:'Residents request inspection of the shared water supply.',district:'Gumla',category:'WATER_SANITATION',status:'VALIDATED',hasAudio:false}

for (const width of [1280, 320]) test(`public discovery and recovery at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:900})
  let fail = false
  await page.route('**/api/challenges?*', route => {
    if (fail) return route.fulfill({status:503,json:{message:'Reports are temporarily unavailable. Please try again.'}})
    const params = new URL(route.request().url()).searchParams
    const number = Number(params.get('page') || 0)
    const empty = params.get('district') === 'Empty'
    return route.fulfill({json:{content:empty ? [] : [report],number,size:20,totalElements:empty ? 0 : 21,totalPages:empty ? 0 : 2,last:empty || number===1}})
  })
  await page.goto('/')
  await expect(page.getByRole('link',{name:title})).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link',{name:'Skip to main content'})).toBeFocused()
  await expect(page.getByRole('link',{name:'Skip to main content'})).toHaveCSS('outline-style','solid')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link',{name:'Report a problem'})).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link',{name:'Browse reports'})).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/explore$/)
  await expect(page.getByRole('main')).toBeFocused()
  expect(await page.evaluate(()=>window.scrollY)).toBe(0)
  await page.getByLabel('District',{exact:true}).fill('Gumla')
  await page.getByRole('combobox',{name:'Category',exact:true}).selectOption('WATER_SANITATION')
  await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('VALIDATED')
  await page.getByRole('button',{name:'Apply filters'}).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/district=Gumla&category=WATER_SANITATION&status=VALIDATED$/)
  await expect(page.locator('.report-meta')).toContainText('Water and sanitation')
  await expect(page.locator('.report-meta')).toContainText('Validated')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await expect.poll(async () => (await page.getByRole('link',{name:title}).boundingBox())?.height ?? 0).toBeGreaterThan(25)
  await page.getByRole('button',{name:'Next',exact:true}).click()
  await expect(page).toHaveURL(/status=VALIDATED&page=1$/)
  await expect(page.getByRole('button',{name:'Next',exact:true})).toBeDisabled()
  await page.getByRole('combobox',{name:'Sort by',exact:true}).selectOption('TITLE')
  const sortedRequest = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === '/api/challenges' && url.searchParams.get('sort') === 'TITLE' &&
      url.searchParams.get('district') === 'Gumla' && url.searchParams.get('page') === '0'
  })
  await page.getByRole('button',{name:'Apply filters'}).click()
  await sortedRequest
  await expect(page).toHaveURL(/status=VALIDATED&sort=TITLE$/)
  await expect(page.getByRole('button',{name:'Previous',exact:true})).toBeDisabled()
  await page.goBack()
  await expect(page.getByRole('combobox',{name:'Sort by',exact:true})).toHaveValue('NEWEST')
  await page.goBack()
  await expect(page.getByLabel('District',{exact:true})).toHaveValue('Gumla')
  await expect(page.getByRole('button',{name:'Previous',exact:true})).toBeDisabled()
  fail = true
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Reports are temporarily unavailable')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  fail = false
  await page.getByRole('button',{name:'Retry loading reports'}).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link',{name:title})).toBeVisible()
  await expect(page.getByLabel('District',{exact:true})).toHaveValue('Gumla')
  await page.getByLabel('District',{exact:true}).fill('Empty')
  await page.getByRole('button',{name:'Apply filters'}).click()
  await expect(page.getByText(/No reports found/)).toBeVisible()
  await page.getByRole('button',{name:'Clear filters'}).click()
  await expect(page.getByRole('link',{name:title})).toBeVisible()
  fail = true
  await page.getByRole('link',{name:'Societal Innovation Platform'}).click()
  await expect(page.getByRole('alert')).toBeVisible()
  fail = false
  await page.getByRole('button',{name:'Retry loading reports'}).click()
  await expect(page.getByRole('link',{name:title})).toBeVisible()
  await page.goto('/explore?status=SUBMITTED&district=Gumla')
  await expect(page.getByText(/Submitted reports are private/)).toBeVisible()
  await expect(page.getByRole('option',{name:/Submitted|Rejected/})).toHaveCount(0)
  await expect(page.getByLabel('District',{exact:true})).toHaveValue('Gumla')
})

test('signed-in navigation wraps and has one notification destination for every role',async ({page})=>{
  await page.addInitScript(()=>sessionStorage.setItem('sih.auth',JSON.stringify({accessToken:'synthetic-layout-session',tokenType:'Bearer',expiresAt:new Date(Date.now()+3600000).toISOString()})))
  let role='CITIZEN'
  const destinations: Record<string,string> = {CITIZEN:'/submit',ADMIN:'/admin/validation',UNIVERSITY:'/university/inbox',INDUSTRY:'/industry',GOVERNMENT:'/government'}
  const emptyPage = {content:[],number:0,size:100,totalElements:0,totalPages:0,last:true}
  await page.route('**/api/users/me',route=>route.fulfill({json:{id:'layout-user',name:'Synthetic reader with a long display name',role}}))
  await page.route('**/api/notifications?*',route=>route.fulfill({json:emptyPage}))
  await page.route('**/api/challenges?*',route=>route.fulfill({json:emptyPage}))
  for (const width of [1280,320]) for (role of ['CITIZEN','ADMIN','UNIVERSITY','INDUSTRY','GOVERNMENT']) {
    await page.setViewportSize({width,height:900})
    await page.goto('/')
    await expect(page.getByRole('link',{name:'Notifications (0 unread)',exact:true})).toBeVisible()
    await expect(page.getByRole('link',{name:/Notifications/})).toHaveCount(1)
    await expect(page.locator('.home-primary')).toHaveAttribute('href',destinations[role])
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  }
})
