/// <reference lib="dom" />
import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

// Synthetic API responses isolate layout, focus and privacy presentation from service availability.
const title='Borewell inspection after rainfall ' + 'LongTitle'.repeat(12)
const nextAction={responsibleRole:'ADMIN',instruction:'A moderator will review this report.',deadline:null}
const report={id:'citizen-layout-report',title,description:'Residents request inspection of their water supply.',district:'Gumla',category:'WATER_SANITATION',status:'VALIDATED',affectedPeople:12,hasAudio:false,hasPhoto:false,aiStatus:'MANUAL_REVIEW',createdAt:'2026-12-10T00:00:00Z',allowedTransitions:[],timeline:[{fromState:null,toState:'SUBMITTED',createdAt:'2026-12-10T00:00:00Z'}],nextAction}
const own={...report,clarificationPending:true,followUpPending:false,rejectionReason:null,nextAction:{responsibleRole:'CITIZEN',instruction:'Reply to the private clarification request.',deadline:null}}
const pageOf=(content:unknown[])=>({content,number:0,size:20,totalElements:content.length,totalPages:1,last:true})

for(const width of [1280,320]) test(`citizen correction, consent and private reply at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900})
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_success:unknown,failure:(error:{message:string})=>void)=>failure({message:'Permission denied'})}}))
  await page.route('**/tile.openstreetmap.org/**',route=>route.abort())
  let owner=true, answered=false
  let submitted:Record<string,unknown> | undefined
  let privateReads=0
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname
    const method=route.request().method()
    const send=(json:unknown)=>route.fulfill({json})
    if(path==='/api/auth/email/login')return send({challengeId:'layout-code',expiresAt:new Date(Date.now()+300000).toISOString(),resendAfter:new Date().toISOString()})
    if(path==='/api/auth/otp/request')return send({expiresAt:new Date(Date.now()+300000).toISOString()})
    if(path.endsWith('/verify'))return send({accessToken:'synthetic-citizen-layout',tokenType:'Bearer',expiresAt:new Date(Date.now()+3600000).toISOString()})
    if(path==='/api/users/me')return send({id:owner?'synthetic-owner':'synthetic-foreign',name:'Synthetic citizen',role:'CITIZEN'})
    if(path==='/api/notifications')return send(pageOf([]))
    if(path==='/api/users/me/challenges')return send(pageOf(owner?[{...own,clarificationPending:!answered,nextAction:answered?nextAction:own.nextAction}]:[]))
    if(path==='/api/challenges' && method==='POST') {
      const part=route.request().postData() || ''
      submitted={privateAudio:part.includes('"publishAudio":false'),title:part.includes(title)}
      return send({...report,aiStatus:'MANUAL_REVIEW'})
    }
    if(path===`/api/challenges/${report.id}`)return send(report)
    if(path.endsWith('/clarifications/q1/reply')){answered=true;return send({})}
    if(path.endsWith('/clarifications')){
      privateReads++
      return send({canRequest:false,history:pageOf([{id:'q1',question:'Which tap is affected?',askedAt:report.createdAt,reply:answered?'The school tap.':null,repliedAt:answered?report.createdAt:null,canReply:!answered}])})
    }
    return route.fulfill({status:404,json:{message:'No synthetic response for this request.'}})
  })
  await page.goto('/submit')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText(/You will return to the report form/)).toBeVisible()
  if(await page.getByLabel('Email',{exact:true}).count()) {
    await page.getByLabel('Email',{exact:true}).fill('citizen@example.invalid')
    await page.getByLabel('Password',{exact:true}).fill('Synthetic browser passphrase')
    await page.getByRole('button',{name:'Send sign-in code'}).click()
    await page.getByLabel('Email code',{exact:true}).fill('123456')
    await page.getByRole('button',{name:'Verify and sign in'}).click()
  } else {
    await page.getByLabel('Phone',{exact:true}).fill('9000000000')
    await page.getByRole('button',{name:'Request OTP',exact:true}).click()
    await page.getByLabel('OTP',{exact:true}).fill('123456')
    await page.getByRole('button',{name:'Verify and log in'}).click()
  }
  await expect(page).toHaveURL(/\/submit$/)
  await page.getByLabel('Title',{exact:true}).fill(title)
  await page.getByRole('button',{name:'Submit challenge',exact:true}).click()
  await expect(page.locator('.submission-feedback')).toBeFocused()
  await expect(page.getByLabel('Title',{exact:true})).toHaveValue(title)
  await page.getByRole('link',{name:'description is required.'}).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Description',{exact:true})).toBeFocused()
  await page.getByLabel('Description',{exact:true}).fill(report.description)
  await page.getByLabel('District',{exact:true}).fill('Gumla')
  await page.getByRole('button',{name:'Use my location'}).click()
  await expect(page.getByRole('alert').filter({hasText:'Permission denied'})).toBeVisible()
  await page.getByLabel('Latitude',{exact:true}).fill('23.044')
  await page.getByLabel('Longitude',{exact:true}).fill('84.542')
  const wav=Buffer.alloc(8044,128)
  wav.write('RIFF');wav.writeUInt32LE(8036,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32)
  wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(8000,40)
  await page.getByLabel('Upload audio').setInputFiles({name:'note.wav',mimeType:'audio/wav',buffer:wav})
  await expect(page.getByLabel('Allow visitors to play this recording after validation')).not.toBeChecked()
  await expect(page.getByRole('region',{name:'Public preview'})).toContainText('Private to you and moderators')
  await expect(page.getByRole('region',{name:'Public preview'})).not.toContainText('23.044')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await page.getByRole('button',{name:'Submit challenge',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Your report was submitted.'})).toBeFocused()
  await expect(page.getByRole('main').getByRole('status')).toContainText('saved and awaiting manual review')
  expect(submitted).toEqual({privateAudio:true,title:true})
  await page.getByRole('link',{name:'Follow progress in My challenges'}).click()
  await expect(page.getByRole('link',{name:title})).toBeVisible()
  await page.getByRole('link',{name:title}).click()
  await expect(page.getByText('Reply needed: private clarification.')).toBeVisible()
  await page.getByRole('button',{name:'Open private clarification'}).click()
  await expect(page.getByLabel('Clarification reply')).toBeFocused()
  await page.getByLabel('Clarification reply').fill('The school tap.')
  await page.getByRole('button',{name:'Send clarification reply'}).click()
  await expect(page.getByText('Reply: The school tap.')).toBeVisible()
  await expect(page.getByRole('region',{name:'Next action'})).toContainText(nextAction.instruction)
  await expect(page.getByText('Reply needed: private clarification.')).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
  await mkdir('/tmp/sih-m46-evidence',{recursive:true})
  await page.screenshot({path:`/tmp/sih-m46-evidence/reply-${width}.png`,fullPage:true})
  owner=false
  const before=privateReads
  await page.reload()
  await expect(page.getByRole('heading',{name:title})).toBeVisible()
  await expect(page.getByRole('button',{name:'Open private clarification'})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Request a correction or withdrawal'})).toHaveCount(0)
  expect(privateReads).toBe(before)
  await page.getByRole('button',{name:'Log out',exact:true}).click()
  await page.goto(`/challenges/${report.id}`)
  await expect(page.getByRole('heading',{name:title})).toBeVisible()
  await expect(page.getByRole('button',{name:'Open private clarification'})).toHaveCount(0)
  expect(privateReads).toBe(before)
})
