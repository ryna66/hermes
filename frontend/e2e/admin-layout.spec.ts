/// <reference lib="dom" />
import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const reportId='33333333-3333-3333-3333-333333333333'
const originalId='11111111-1111-1111-1111-111111111111'
const universityId='22222222-2222-2222-2222-222222222222'
const title='Water inspection after rainfall ' + 'LongTitle'.repeat(8)
const originalTitle='Original drinking water inspection report'
const universityName='University of Water Treatment and Community Research'
const pageOf=(content:unknown[])=>({content,number:0,size:20,totalElements:content.length,totalPages:1,last:true})

// Synthetic fixtures verify layout and recovery; live journeys verify the service contracts.
for(const width of [1280,320]) test(`admin merge decisions and recovery at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.addInitScript(()=>sessionStorage.setItem('sih.auth',JSON.stringify({accessToken:'synthetic-admin-layout',tokenType:'Bearer',expiresAt:new Date(Date.now()+3600000).toISOString()})))
  let mergeCalls=0, queueReads=0
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url()), path=url.pathname
    const send=(json:unknown)=>route.fulfill({json})
    if(path==='/api/users/me')return send({id:'synthetic-admin',name:'Synthetic administrator',role:'ADMIN'})
    if(path==='/api/notifications')return send(pageOf([]))
    if(path==='/api/admin/challenges'){
      queueReads++
      const queue=url.searchParams.get('queue')
      return send(pageOf([{challenge:{id:reportId,title,description:'Residents request inspection of their water supply.',district:'Gumla',category:null,status:queue==='allocation'?'CATEGORIZED':queue==='overdue'?'ASSIGNED':'SUBMITTED',affectedPeople:12,hasAudio:false,hasPhoto:false,createdAt:'2026-12-10T00:00:00Z',aiStatus:'MANUAL_REVIEW'},suggestedCategory:'WATER_SANITATION',confidence:0.65,moderationRequired:true,moderationReason:'Classification needs manual review.',duplicateCandidate:true,duplicateOfId:null,assignedUniversityId:queue==='overdue'?universityId:null,assignmentResponse:'PENDING',responseDeadline:'2026-12-01T00:00:00Z',reassignmentRequired:queue==='overdue',clarificationPending:false}]))
    }
    if(path.endsWith('/duplicates'))return send([{id:originalId,title:originalTitle,similarity:0.95,distanceKm:1.2}])
    if(path.endsWith('/merge')){mergeCalls++;return route.fulfill({status:409,json:{message:'Original report changed; review your selection.'}})}
    if(path.endsWith('/university-matches'))return send([{id:universityId,name:universityName,score:0.86,reasons:['Water treatment expertise','Available faculty workload'],faculty:[]}])
    if(path.endsWith('/publication'))return send({canRequest:false,entries:pageOf([{id:'request',request:'CORRECTION',explanation:'Please correct the report text.',createdAt:'2026-12-10T00:00:00Z',decision:null,reason:null,reviewedAt:null,moderatorId:null}])})
    return route.fulfill({status:404,json:{message:'No synthetic response for this request.'}})
  })
  await page.goto('/admin/validation')
  await expect(page.getByRole('heading',{name:'Moderation queue'})).toBeVisible()
  const queueNav=page.getByRole('navigation',{name:'Challenge queues'})
  await expect(queueNav.getByRole('button',{name:'Moderation',exact:true})).toHaveAttribute('aria-pressed','true')
  let report=page.getByRole('article',{name:title})
  await expect(report.getByText('Classification needs manual review.')).toBeVisible()
  const classification=report.getByRole('region',{name:'Classification',exact:true})
  await expect(classification).toContainText('Water and sanitation')
  await expect(classification).toContainText('0.65')
  await report.getByLabel('Rejection reason',{exact:true}).fill('Keep this reason while reviewing the original.')
  await report.getByRole('button',{name:'View duplicate candidates'}).click()
  await expect(report.getByText('Report to merge',{exact:true})).toBeVisible()
  await report.getByRole('button',{name:`Use ${originalTitle} as original`,exact:true}).click()
  const duplicateReview=report.getByRole('region',{name:'Duplicate review',exact:true})
  await expect(duplicateReview).toContainText('0.95')
  await expect(duplicateReview).toContainText('1.2 km')
  await expect(duplicateReview.getByLabel('Original report to keep',{exact:true})).toHaveValue(originalId)
  const readsBefore=queueReads
  await report.getByRole('button',{name:`Merge into ${originalTitle}`,exact:true}).focus()
  await page.keyboard.press('Enter')
  await expect(report.getByRole('alert')).toContainText('Original report changed; review your selection.')
  await expect(report.locator('[tabindex="-1"]')).toBeFocused()
  await expect(report.getByRole('textbox',{name:'Rejection reason',exact:true})).toHaveValue('Keep this reason while reviewing the original.')
  await expect(report.getByLabel('Original report to keep',{exact:true})).toHaveValue(originalId)
  expect(queueReads).toBe(readsBefore);expect(mergeCalls).toBe(1)
  await expect(page.getByRole('status').filter({hasText:'merged into'})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await mkdir('/tmp/sih-m47-evidence',{recursive:true})
  await page.screenshot({path:`/tmp/sih-m47-evidence/error-${width}.png`,fullPage:true})
  await queueNav.getByRole('button',{name:'Allocation',exact:true}).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/queue=allocation$/)
  await expect(page.getByRole('heading',{name:'Allocation queue'})).toBeVisible()
  report=page.getByRole('article',{name:title})
  await report.getByRole('button',{name:'View ranked universities'}).click()
  await expect(report.getByText('Water treatment expertise',{exact:true})).toBeVisible()
  await report.getByRole('button',{name:`Select ${universityName}`,exact:true}).click()
  await expect(report.getByLabel('University ID',{exact:true})).toHaveValue(universityId)
  await report.getByLabel('University ID',{exact:true}).fill(originalId)
  await expect(report.getByText(`Selected university: ${originalId}`,{exact:true})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await queueNav.getByRole('button',{name:'Overdue',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Overdue queue'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Recall overdue assignment'})).toBeVisible()
  await queueNav.getByRole('button',{name:'Publication',exact:true}).click()
  await page.getByRole('button',{name:'Review publication'}).click()
  await expect(page.getByText('Correction request: Please correct the report text.',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Reason for decision',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Validate',exact:true})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
})
