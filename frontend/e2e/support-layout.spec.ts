/// <reference lib="dom" />
import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const pageOf=(content:unknown[])=>({content,number:0,size:20,totalElements:content.length,totalPages:1,last:true})
const title='Community water inspection and treatment project '+ 'LongTitle'.repeat(8)

// Synthetic responses cover layout and failed reads/writes; sponsor-pilot.spec.ts verifies persistence.
for(const width of [1280,320]) test(`support, receipts and government follow-up at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.addInitScript(()=>sessionStorage.setItem('sih.auth',JSON.stringify({accessToken:'synthetic-support-layout',tokenType:'Bearer',expiresAt:new Date(Date.now()+3600000).toISOString()})))
  let reader='INDUSTRY',delivered=false,received=false,reviewed=false,empty=false
  let failTotals=false,deliveryAttempts=0,reviews=0
  const keys:string[]=[]
  const summary=()=>({id:'pledge',projectId:'project',supportType:'FUNDING',description:'Water treatment support',unit:'INR',promised:'40000.99',delivered:delivered?'15000.01':'0.00',received:received?'12000.01':'0.00',remaining:delivered?'25000.98':'40000.99',awaitingReceipt:received?'3000.00':delivered?'15000.01':'0.00'})
  const project={id:'project',challengeId:'report',universityId:'university',title,proposalText:null,impactSummary:'Two supply sites inspected.',status:'INDUSTRY_CONNECTED',team:null,milestones:[]}
  const followUp=()=>({id:'followup',explanation:'The water issue recurred.',reportedAt:'2026-12-10T00:00:00Z',canReview:!reviewed,reviewNote:reviewed?'Inspection scheduled':null,reviewedAt:reviewed?'2026-12-10T01:00:00Z':null})
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname
    const send=(json:unknown)=>route.fulfill({json})
    if(path==='/api/users/me')return send({id:`synthetic-${reader}`,name:'Synthetic support reviewer',role:reader,organizationId:reader==='UNIVERSITY'?'university':'industry'})
    if(path==='/api/notifications' || path==='/api/sponsor-pilots')return send(pageOf([]))
    if(path==='/api/industry/projects')return send(pageOf([{...project,id:'seeking',title:'Water survey seeking support',status:'PROPOSAL_CREATED'},project]))
    if(path==='/api/industry/pledges'){
      if(failTotals){failTotals=false;return route.fulfill({status:503,json:{message:'Recorded totals unavailable'}})}
      return send(pageOf([
        {id:'pledge',projectId:'project',industryOrganizationId:'industry',supportType:'FUNDING',description:'Water treatment support',amount:40000.99,currency:'INR',fulfillment:summary()},
        {id:'usd',projectId:'project',industryOrganizationId:'industry',supportType:'FUNDING',description:'Imported testing materials',amount:50.25,currency:'USD',fulfillment:{...summary(),id:'usd',description:'Imported testing materials',unit:'USD',promised:'50.25',delivered:'0.00',received:'0.00',remaining:'50.25',awaitingReceipt:'0.00'}},
        {id:'training',projectId:'project',industryOrganizationId:'industry',supportType:'MENTORSHIP',description:'Water sampling training',amount:null,currency:null,fulfillment:{...summary(),id:'training',description:'Water sampling training',unit:'hours',promised:'12.50',delivered:'4.25',received:'3.00',remaining:'8.25',awaitingReceipt:'1.25'}},
      ]))
    }
    if(path==='/api/pledges/pledge/deliveries'){
      const input=request.postDataJSON();keys.push(input.submissionKey);deliveryAttempts++
      expect(input.value).toBe('15000.01');delivered=true
      if(deliveryAttempts===1)return route.fulfill({status:503,json:{message:'Delivery response lost'}})
      expect(keys[1]).toBe(keys[0]);failTotals=true
      return send({id:'delivery',deliveryId:null,actorId:'industry',createdAt:'2026-12-10T00:00:00Z',value:'15000.01',received:'0.00'})
    }
    if(path==='/api/projects/project')return send(project)
    if(path==='/api/projects/project/pledges')return send(pageOf([summary()]))
    if(path==='/api/pledges/pledge/entries')return send(pageOf([{id:'delivery',deliveryId:null,actorId:'industry',createdAt:'2026-12-10T00:00:00Z',value:'15000.01',received:received?'12000.01':'0.00',remaining:received?'3000.00':'15000.01'}]))
    if(path==='/api/pledges/pledge/deliveries/delivery/receipts'){expect(request.postDataJSON().value).toBe('12000.01');received=true;return send({})}
    if(path==='/api/challenges/report')return send({id:'report',title,description:'Inspect two water supply sites.',district:'Gumla',latitude:reader==='UNIVERSITY'?23:null,longitude:reader==='UNIVERSITY'?84:null,category:'WATER_SANITATION',status:project.status,followUpAvailable:reader==='GOVERNMENT',hasPhoto:false,hasAudio:false,affectedPeople:12,createdAt:'2026-12-01T00:00:00Z',fixedConfirmedAt:null,allowedTransitions:[],timeline:[],nextAction:{responsibleRole:'GOVERNMENT',instruction:'Review the pending citizen concern.',deadline:null}})
    if(path==='/api/government/follow-ups')return send(pageOf(reviewed?[]:[{id:'followup',challengeId:'report',title:'Recurring water issue',district:'Gumla',reportedAt:'2026-12-10T00:00:00Z'}]))
    if(path==='/api/government/projects')return send(pageOf([project]))
    if(path==='/api/government/analytics')return send({publicStatuses:['DEPLOYED'],publicDistricts:['Gumla'],publicCategories:['WATER_SANITATION'],byStatus:empty?{}:{SUBMITTED:3,DEPLOYED:2},byCategory:empty?{}:{WATER_SANITATION:4,UNCATEGORIZED:1},byDistrict:empty?{}:{Gumla:5},uniqueIncidents:empty?0:4,uniqueIncidentsByDistrict:empty?{}:{Gumla:4},open:empty?0:3,resolved:empty?0:2,rejected:0,universityParticipation:{},industryPledges:{},industryNames:{},pledgesByType:{},fundingByCurrency:empty?{}:{INR:40000.99,USD:50.25},averageStageSeconds:empty?{}:{CATEGORIZED:12.3456789},stageSamples:empty?{}:{CATEGORIZED:2}})
    if(path==='/api/challenges/report/follow-ups'){
      if(url.searchParams.get('page')==='1')return send({canReport:false,history:{...pageOf([followUp()]),number:1,totalPages:2}})
      return send({canReport:false,history:{...pageOf([{...followUp(),id:'older',canReview:false,reviewedAt:'2026-12-01T00:00:00Z',reviewNote:'Prior inspection'}]),last:false,totalPages:2}})
    }
    if(path==='/api/challenges/report/follow-ups/followup/review'){
      reviews++;if(reviews===1)return route.fulfill({status:409,json:{message:'Review not accepted'}})
      expect(request.postDataJSON()).toEqual({reviewNote:'Inspection scheduled'});reviewed=true;return send(followUp())
    }
    return route.fulfill({status:404,json:{message:'No synthetic response for this request.'}})
  })
  await mkdir('/tmp/sih-m49-evidence',{recursive:true})
  await page.goto('/industry')
  const pledge=page.locator('.pledge-list > article').filter({hasText:'Water treatment support'})
  await expect(pledge.getByRole('row',{name:'Promised 40000.99 INR'})).toBeVisible()
  await expect(page.getByRole('row',{name:'Promised 50.25 USD'})).toBeVisible()
  await expect(page.getByRole('row',{name:'Promised 12.50 hours'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Water survey seeking support'})).toBeVisible()
  await pledge.getByLabel('Delivered increment',{exact:true}).fill('15000.01')
  await pledge.getByRole('button',{name:'Review entry'}).click()
  await expect(pledge.getByText('Confirm delivery of 15000.01 INR for this installment.')).toBeVisible()
  await pledge.getByRole('button',{name:'Confirm entry'}).focus();await page.keyboard.press('Enter')
  await expect(pledge.getByRole('alert')).toContainText('Delivery response lost')
  await expect(pledge.getByLabel('Delivered increment',{exact:true})).toHaveValue('15000.01')
  await pledge.getByRole('button',{name:'Confirm entry'}).click()
  await expect(pledge.getByRole('status')).toContainText('Your entry was saved. Refresh failed')
  await expect(pledge.getByLabel('Delivered increment',{exact:true})).toHaveCount(0)
  await pledge.getByRole('button',{name:'Reload recorded totals'}).click()
  await expect(pledge.getByRole('row',{name:'Reported delivered 15000.01 INR'})).toBeVisible()
  await expect(pledge.locator('[tabindex="-1"]').filter({hasText:'Recorded totals are up to date.'})).toBeFocused()
  expect(deliveryAttempts).toBe(2)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await page.screenshot({path:`/tmp/sih-m49-evidence/saved-industry-${width}.png`,fullPage:true})
  reader='UNIVERSITY';await page.goto('/projects/project')
  await page.getByRole('button',{name:'Refresh pledge fulfillment'}).click();await page.getByRole('button',{name:'View installment history'}).click()
  await page.getByLabel('Received increment',{exact:true}).fill('12000.01')
  await page.getByRole('button',{name:'Review entry'}).click();await expect(page.getByText('Confirm receipt of 12000.01 INR for this installment.')).toBeVisible()
  await page.getByRole('button',{name:'Confirm entry'}).click();await expect(page.getByRole('row',{name:'Acknowledged received 12000.01 INR'})).toBeVisible()
  reader='GOVERNMENT';await page.goto('/government')
  await expect(page.getByRole('link',{name:'Recurring water issue'})).toBeVisible()
  const headings=await page.getByRole('heading',{level:2}).allTextContents()
  expect(headings.slice(0,3)).toEqual(['Issue reports awaiting government review','Project outcomes','Report analytics'])
  await expect(page.getByRole('row',{name:'Total reports 5'})).toBeVisible();await expect(page.getByRole('row',{name:'Unique incidents 4'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Submitted'})).toHaveCount(0)
  await expect(page.getByRole('link',{name:'Deployed'})).toHaveAttribute('href','/explore?status=DEPLOYED')
  await expect(page.getByRole('table',{name:'Funding by currency'}).getByRole('row',{name:'USD 50.25'})).toBeVisible()
  await expect(page.getByRole('table',{name:'Completed lifecycle stage visits'}).getByRole('row',{name:'Categorized 12.35 2'})).toBeVisible()
  await expect(page.getByRole('table',{name:'Completed lifecycle stage visits'}).getByRole('rowheader',{name:'Categorized',exact:true})).toHaveCSS('overflow-wrap','normal')
  await expect(page.getByRole('columnheader',{name:'Samples',exact:true})).toHaveCSS('overflow-wrap','normal')
  const chart=page.getByRole('figure',{name:'Reports by status chart'})
  await chart.focus();await expect(chart).toBeFocused();await expect(chart).toHaveCSS('outline-style','solid')
  if(width===320){await page.keyboard.press('ArrowRight');await expect.poll(()=>chart.evaluate(element=>element.scrollLeft)).toBeGreaterThan(0)}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await page.screenshot({path:`/tmp/sih-m49-evidence/saved-government-${width}.png`,fullPage:true})
  await page.getByRole('link',{name:`Open ${title}`,exact:true}).click();await page.getByRole('button',{name:'Refresh pledge fulfillment'}).click()
  await expect(page.getByRole('row',{name:'Promised 40000.99 INR'})).toBeVisible();await expect(page.getByRole('row',{name:'Reported delivered 15000.01 INR'})).toBeVisible();await expect(page.getByRole('row',{name:'Acknowledged received 12000.01 INR'})).toBeVisible()
  await expect(page.getByLabel('Delivered increment')).toHaveCount(0);await expect(page.getByLabel('Received increment')).toHaveCount(0)
  await page.goto('/government');await page.getByRole('link',{name:'Recurring water issue'}).click();await page.getByRole('button',{name:'Open issue follow-up'}).click()
  await expect(page.getByText(/Follow-up history page 2/)).toBeVisible()
  await page.getByRole('textbox',{name:'Government review note',exact:true}).fill('Inspection scheduled');await page.getByRole('button',{name:'Record government review'}).click()
  await expect(page.getByRole('alert')).toContainText('Review not accepted');await expect(page.getByRole('textbox',{name:'Government review note',exact:true})).toHaveValue('Inspection scheduled')
  await page.getByRole('button',{name:'Record government review'}).click();await expect(page.getByText('Review note: Inspection scheduled',{exact:true})).toBeVisible()
  await page.goto('/government');await expect(page.getByText('No issue reports awaiting review.')).toBeVisible()
  empty=true;await page.getByRole('button',{name:'Refresh analytics'}).click()
  await expect(page.getByRole('row',{name:'Total reports 0'})).toBeVisible();await expect(page.getByText('No chart data available.')).toHaveCount(2)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
})
