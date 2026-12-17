/// <reference lib="dom" />
import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const title='Water inspection and treatment project ' + 'LongTitle'.repeat(8)
const pageOf=(content:unknown[])=>({content,number:0,size:20,totalElements:content.length,totalPages:1,last:true})
const nextAction={responsibleRole:'UNIVERSITY',instruction:'Review the assignment and its response deadline.',deadline:null}
const assignment={id:'report',title,description:'Inspect the water supply and review treatment options.',category:'WATER_SANITATION',status:'ASSIGNED',hasAudio:false,assignmentResponse:'PENDING',responseDeadline:'2026-12-17T00:00:00Z',overdue:false,projectId:null,nextAction}

// Synthetic fixtures verify layout, focus and scoped controls; the sponsor journey uses live services.
for(const width of [1280,320]) test(`university decisions and reviewed project work at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.addInitScript(()=>sessionStorage.setItem('sih.auth',JSON.stringify({accessToken:'synthetic-university-layout',tokenType:'Bearer',expiresAt:new Date(Date.now()+3600000).toISOString()})))
  let accepted=false, partial=true, evaluated=false, reader='UNIVERSITY'
  let proposal='Original saved proposal',team={id:'team',name:'Water research team',members:[] as unknown[]}
  let milestones:unknown[]=[]
  const edits:Record<string,unknown>[]=[]
  let receipts=0
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url()),path=url.pathname,method=route.request().method()
    const send=(json:unknown)=>route.fulfill({json})
    const project=()=>({id:'project',challengeId:'report',universityId:'university',title,proposalText:proposal,impactSummary:evaluated?'Final government assessment':null,status:evaluated?'IMPACT_EVALUATED':'INDUSTRY_CONNECTED',team,milestones})
    if(path==='/api/users/me')return send({id:`synthetic-${reader}`,name:'Synthetic university lead',role:reader,organizationId:reader==='UNIVERSITY'?'university':null})
    if(path==='/api/notifications')return send(pageOf([]))
    if(path==='/api/university/inbox'){
      const filter=url.searchParams.get('assignmentResponse')
      const rows=[{...assignment,assignmentResponse:accepted?'ACCEPTED':'PENDING'},{...assignment,id:'expired',title:'Expired inspection assignment',overdue:true,responseDeadline:'2026-12-01T00:00:00Z'}]
      if (url.searchParams.get('sort') === 'TITLE') rows.sort((a, b) => a.title.localeCompare(b.title))
      return send(pageOf(rows.filter(row=>!filter || row.assignmentResponse===filter)))
    }
    if(path==='/api/organizations/university/departments' || path==='/api/university/departments')return send({Engineering:[{id:'faculty',name:'Dr Water',expertiseTags:['water'],bio:''}]})
    if(path==='/api/challenges/report/assignment-response'){accepted=true;return send({})}
    if(path==='/api/sponsor-pilots')return send(pageOf([{challengeId:'pilot',title:'Community water sensor pilot',status:'CATEGORIZED',stage:partial?'PARTIAL':'APPROVED',universityId:'university',sponsorId:'industry',facultyId:'faculty',approach:'Survey two water supply sites.',estimate:'50000.00',offer:'40000.00',estimateMinutes:30,proposalMinutes:null,projectId:null,pledgeId:null,decisions:partial?[]:[{action:'ACCEPT_PARTIAL',actorId:'university',decidedAt:'2026-12-10T00:00:00Z',reason:'Two sites'}]}]))
    if(path==='/api/sponsor-pilots/pilot'){expect(route.request().postDataJSON()).toEqual({action:'ACCEPT_PARTIAL',text:'Two sites'});partial=false;return send({})}
    if(path.endsWith('/proposal-draft'))return send({proposal:'Generated assessment and pilot draft',aiStatus:'TEMPLATE_FALLBACK',draft:true})
    if(path==='/api/challenges/report/project')return send(project())
    if(path==='/api/projects/project'){
      if(method==='PATCH'){const input=route.request().postDataJSON();edits.push(input);if(input.proposalText)proposal=input.proposalText}
      return send(project())
    }
    if(path==='/api/challenges/report')return send({...assignment,projectId:accepted && reader === 'UNIVERSITY' ? 'project' : null,status:project().status,allowedTransitions:[],timeline:[],nextAction})
    if(path==='/api/projects/project/team'){const input=route.request().postDataJSON();team={id:'team',...input};return send(project())}
    if(path==='/api/projects/project/milestones'){const input=route.request().postDataJSON();const entry={...input,id:'milestone',completedAt:null};milestones=[entry];return send(entry)}
    if(path==='/api/projects/project/pledges')return send(pageOf([{id:'pledge',projectId:'project',supportType:'FUNDING',description:'Water sensor support',unit:'INR',promised:'40000.00',delivered:'15000.00',received:receipts?'15000.00':'12000.00',remaining:'25000.00',awaitingReceipt:receipts?'0.00':'3000.00'}]))
    if(path==='/api/pledges/pledge/entries')return send(pageOf([{id:'delivery',deliveryId:null,actorId:'industry',createdAt:'2026-12-10T00:00:00Z',value:'15000.00',received:receipts?'15000.00':'12000.00',remaining:receipts?'0.00':'3000.00'}]))
    if(path==='/api/pledges/pledge/deliveries/delivery/receipts'){expect(route.request().postDataJSON().value).toBe('3000');receipts++;return send({})}
    return route.fulfill({status:404,json:{message:'No synthetic response for this request.'}})
  })
  await page.goto('/university/inbox')
  await expect(page.getByRole('option',{name:'Declined'})).toHaveCount(0)
  await page.getByRole('link',{name:'My departments'}).click()
  await page.getByLabel('New department name').fill('Water studies')
  await page.getByRole('button',{name:'Add department faculty'}).click()
  await page.getByRole('button',{name:'Cancel'}).click()
  await expect(page.getByText('Water studies',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Dr Water',{exact:true})).toBeVisible()
  await page.goBack()
  const assignments=page.locator('.assignment-list > article')
  await expect(assignments).toHaveCount(2)
  await expect(assignments.first().getByRole('heading',{level:2})).toHaveText(title)
  await expect(assignments.last().getByRole('button',{name:'Accept assignment'})).toBeDisabled()
  await page.getByRole('combobox',{name:'Sort by',exact:true}).selectOption('TITLE')
  await expect(assignments.first().getByRole('heading',{level:2})).toHaveText('Expired inspection assignment')
  await page.getByRole('combobox',{name:'Sort by',exact:true}).selectOption('NEWEST')
  await expect(assignments.first().getByRole('heading',{level:2})).toHaveText(title)
  await page.getByRole('button',{name:'View sponsor pilots'}).click()
  const funding=page.getByRole('region',{name:'Partial funding decision'})
  await expect(funding).toContainText('INR 50000.00');await expect(funding).toContainText('INR 40000.00')
  await funding.getByLabel('Deliverable scope',{exact:true}).fill('Two sites')
  await funding.getByRole('button',{name:'Accept partial funding'}).click()
  await expect(page.getByText('Revised scope: Two sites',{exact:true})).toBeVisible()
  await expect(page.locator('.pilot-inbox [tabindex="-1"]').filter({hasText:'Your pilot decision was saved.'})).toBeFocused()
  await assignments.first().getByRole('button',{name:'Accept assignment'}).click()
  await page.getByRole('button',{name:'Generate draft',exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Proposal text',exact:true})).toBeFocused()
  await expect(page.getByText(/A template fallback was used/)).toBeVisible()
  await page.getByLabel('Project title',{exact:true}).fill(title)
  await page.getByLabel('Team name',{exact:true}).fill('Water research team')
  await page.getByRole('button',{name:'Create project'}).click()
  await expect(page).toHaveURL(/\/projects\/project$/)
  await page.getByRole('link',{name:'Challenge details',exact:true}).click()
  const openWorkspace = page.getByRole('link',{name:'Open project workspace',exact:true})
  await expect(openWorkspace).toBeVisible()
  await openWorkspace.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/projects\/project$/)
  await page.getByRole('button',{name:'Generate draft',exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Proposal text',exact:true})).toBeFocused()
  expect(edits).toHaveLength(0)
  await page.getByRole('button',{name:'Discard draft'}).click()
  await expect(page.getByRole('textbox',{name:'Proposal text',exact:true})).toHaveValue('Original saved proposal')
  await page.getByRole('textbox',{name:'Proposal text',exact:true}).fill('Reviewed university proposal')
  await page.getByRole('button',{name:'Save proposal',exact:true}).focus();await page.keyboard.press('Enter')
  await expect(page.getByText('Your proposal was saved.',{exact:true})).toBeVisible()
  await expect(page.locator('.editor-feedback').filter({hasText:'Your proposal was saved.'})).toBeFocused()
  expect(edits).toEqual([{proposalText:'Reviewed university proposal'}])
  await page.getByRole('button',{name:'Add team member'}).click()
  await page.getByRole('combobox',{name:'Faculty member',exact:true}).selectOption({label:'Dr Water'})
  await page.getByRole('combobox',{name:'Team role',exact:true}).selectOption('LEAD')
  await page.getByRole('button',{name:'Save team',exact:true}).click()
  await expect(page.locator('.editor-feedback').filter({hasText:'Your team was saved.'})).toBeFocused()
  const add=page.locator('form').filter({has:page.getByRole('heading',{name:'Add milestone',exact:true})})
  await add.getByLabel('Milestone title',{exact:true}).fill('Site survey')
  await add.getByRole('textbox',{name:'Description',exact:true}).fill('Inspect the two sites')
  await add.getByLabel('Due date',{exact:true}).fill('2026-12-20')
  await add.getByRole('button',{name:'Add milestone',exact:true}).click()
  await expect(add.locator('.editor-feedback')).toBeFocused()
  await expect(add.getByRole('status')).toHaveText('Your milestone was saved.')
  await page.getByRole('button',{name:'Refresh pledge fulfillment'}).click()
  await page.getByRole('button',{name:'View installment history'}).click()
  await page.getByLabel('Received increment',{exact:true}).fill('3000')
  await page.getByRole('button',{name:'Review entry'}).click()
  await page.getByRole('button',{name:'Confirm entry'}).click()
  await expect(page.getByRole('status').filter({hasText:'Your entry was saved.'})).toBeVisible()
  expect(receipts).toBe(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await mkdir('/tmp/sih-m48-evidence',{recursive:true})
  await page.screenshot({path:`/tmp/sih-m48-evidence/saved-work-${width}.png`,fullPage:true})
  evaluated=true
  await page.reload()
  await expect(page.getByText('Final government assessment',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Save impact summary'})).toHaveCount(0)
  await page.getByRole('textbox',{name:'Proposal text',exact:true}).fill('Corrected final proposal')
  await page.getByRole('button',{name:'Save proposal',exact:true}).click()
  await expect(page.getByText('Your proposal was saved.',{exact:true})).toBeVisible()
  expect(edits.at(-1)).toEqual({proposalText:'Corrected final proposal'})
  reader='GOVERNMENT'
  await page.reload()
  await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Save proposal',exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Save team',exact:true})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
})
