import {afterEach,it,expect,vi} from 'vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {PledgeFulfillment} from './PledgeFulfillment'
import {api} from './api'
const summary={id:'p',projectId:'project',supportType:'FUNDING',description:'Synthetic funds',unit:'INR',promised:'40000',delivered:'15000',received:'12000'}
afterEach(()=>{cleanup();vi.restoreAllMocks()})
it('retains the submission key and amount after an ambiguous failure',async()=>{
  const save=vi.spyOn(api,'pledgeDelivery').mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue({id:'e',deliveryId:null,actorId:'a',createdAt:'2026-11-24',value:'15000',received:'0'})
  const changed=vi.fn()
  render(<PledgeFulfillment summary={summary} role="INDUSTRY" changed={changed}/>)
  fireEvent.change(screen.getByLabelText('Delivered increment'),{target:{value:'15000'}})
  fireEvent.click(screen.getByText('Review entry'))
  fireEvent.click(screen.getByText('Confirm entry'))
  await screen.findByText('Connection lost')
  fireEvent.click(screen.getByText('Confirm entry'))
  await screen.findByText('Entry saved. Refreshing recorded totals.')
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);expect(changed).toHaveBeenCalledTimes(1)
})
it('lets government read the three figures without delivery or receipt controls',()=>{
  render(<PledgeFulfillment summary={summary} role="GOVERNMENT" changed={()=>{}}/>)
  expect(screen.getByText('Promised: 40000 INR')).toBeTruthy()
  expect(screen.getByText('Reported delivered: 15000 INR')).toBeTruthy()
  expect(screen.getByText('Acknowledged received: 12000 INR')).toBeTruthy()
  expect(screen.queryByLabelText('Delivered increment')).toBeNull()
})
it('acknowledges the selected installment and shows its available balance',async()=>{
  vi.spyOn(api,'pledgeEntries').mockResolvedValue({content:[{id:'d1',deliveryId:null,actorId:'sponsor',createdAt:'2026-11-24T12:00:00Z',value:'15000.00',received:'12000.00',remaining:'3000.00'}],number:0,size:20,totalPages:1,totalElements:1,last:true})
  const save=vi.spyOn(api,'pledgeDelivery').mockResolvedValue({id:'r1',deliveryId:'d1',actorId:'university',createdAt:'2026-11-24T12:01:00Z',value:'3000.00',received:'0'})
  render(<PledgeFulfillment summary={summary} role="UNIVERSITY" changed={()=>{}}/>)
  fireEvent.click(screen.getByText('View installment history'))
  const field=await screen.findByLabelText('Received increment')
  expect(screen.getByText(/Available to acknowledge: 3000.00 INR/)).toBeTruthy()
  fireEvent.change(field,{target:{value:'3000'}})
  fireEvent.click(screen.getByText('Review entry'));fireEvent.click(screen.getByText('Confirm entry'))
  await screen.findByText('Entry saved. Refreshing recorded totals.')
  expect(save).toHaveBeenCalledWith('p',expect.any(String),'3000','d1')
})
