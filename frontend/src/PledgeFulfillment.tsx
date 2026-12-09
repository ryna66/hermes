import {useEffect,useState} from 'react'
import type {FormEvent} from 'react'
import {api} from './api'
import {ErrorDisplay} from './components'
import type {Fulfillment,Page,PledgeEntry,Role} from './types'

function EntryForm({pledge,delivery,changed}:{pledge:string;delivery?:string;changed:()=>void}) {
  const [key,setKey]=useState(()=>crypto.randomUUID())
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState<unknown>(null)
  const [review,setReview]=useState(false)
  async function save(e:FormEvent) {
    e.preventDefault();setBusy(true);setError(null)
    try {await api.pledgeDelivery(pledge,key,value,delivery)}
    catch(e){setError(e);setBusy(false);return}
    setValue('');setReview(false);setKey(crypto.randomUUID());setBusy(false);changed()
  }
  return <form onSubmit={save}><ErrorDisplay error={error}/><fieldset disabled={busy}>
    <legend>{delivery?'Acknowledge receipt':'Record delivery'}</legend>
    <label>{delivery?'Received increment':'Delivered increment'} <input required type="number" min="0.01" step="0.01" value={value} readOnly={review} onChange={e=>setValue(e.target.value)}/></label>
    {review?<><p>Confirm an increment of {value} in the pledge unit shown above.</p><button>Confirm entry</button><button type="button" onClick={()=>setReview(false)}>Edit increment</button></>:
      <button type="button" disabled={!/^\d{1,17}(\.\d{1,2})?$/.test(value) || Number(value)<=0} onClick={()=>setReview(true)}>Review entry</button>}
    </fieldset></form>
}
export function PledgeFulfillment({summary,role,changed}:{summary:Fulfillment;role:Role;changed:()=>void}) {
  const [history,setHistory]=useState<Page<PledgeEntry>|null>(null)
  const [page,setPage]=useState(0)
  const [error,setError]=useState<unknown>(null)
  const [open,setOpen]=useState(false)
  const [refresh,setRefresh]=useState(0)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  useEffect(()=>{
    if(!open)return
    let active=true
    api.pledgeEntries(summary.id,page).then(r=>{if(active)setHistory(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[open,summary.id,page,refresh])
  function saved() {setMessage('Entry saved. Refreshing recorded totals.');changed();setHistory(null);setRefresh(n=>n+1)}
  async function measure(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();setBusy(true);setError(null)
    const fields=new FormData(e.currentTarget)
    try {await api.pledgeMeasure(summary.id,String(fields.get('quantity')),String(fields.get('unit')));changed()}
    catch(e){setError(e)}finally{setBusy(false)}
  }
  return <section aria-label="Delivery and receipt"><p>{summary.description}</p>
    <p>Promised: {summary.promised??'Quantity unspecified'} {summary.unit}</p><p>Reported delivered: {summary.delivered} {summary.unit}</p><p>Acknowledged received: {summary.received} {summary.unit}</p>
    {summary.remaining!=null && <p>Still to deliver: {summary.remaining} {summary.unit}</p>}{summary.awaitingReceipt!=null && <p>Reported delivery awaiting acknowledgment: {summary.awaitingReceipt} {summary.unit}</p>}
    <ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}
    {role==='INDUSTRY' && (summary.promised===null?<form onSubmit={measure}><fieldset disabled={busy}><legend>Set promised measure once</legend><label>Promised quantity <input name="quantity" required type="number" min="0.01" step="0.01"/></label><label>Unit <input name="unit" required maxLength={80}/></label><button>Save measure</button></fieldset></form>:<EntryForm pledge={summary.id} changed={saved}/>)}
    <button onClick={()=>{setOpen(true);setError(null);setRefresh(n=>n+1)}}>View installment history</button>
    {open && history && <><ol>{history.content.map(entry=><li key={entry.id}>{entry.deliveryId?'Receipt':'Delivery'} {entry.value} {summary.unit} · {new Date(entry.createdAt).toLocaleString()}
      {entry.deliveryId && <span> against delivery {entry.deliveryId}</span>}
      {!entry.deliveryId && <p>Acknowledged on this delivery: {entry.received} {summary.unit}. Available to acknowledge: {entry.remaining} {summary.unit}</p>}
      {!entry.deliveryId && role==='UNIVERSITY' && Number(entry.remaining??'1')>0 && <EntryForm pledge={summary.id} delivery={entry.id} changed={saved}/>}
    </li>)}</ol><button disabled={!page} onClick={()=>{setHistory(null);setPage(n=>n-1)}}>Previous entries</button><button disabled={history.last} onClick={()=>{setHistory(null);setPage(n=>n+1)}}>Next entries</button></>}
  </section>
}
export function ProjectFulfillment({projectId,role}:{projectId:string;role:Role}) {
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<Fulfillment>|null>(null)
  const [error,setError]=useState<unknown>(null)
  const [refresh,setRefresh]=useState(0)
  useEffect(()=>{
    if(!open)return
    let active=true
    api.projectPledges(projectId,page).then(r=>{if(active)setResult(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[open,projectId,page,refresh])
  return <section><h2>Pledge fulfillment</h2><button onClick={()=>{setOpen(true);setError(null);setRefresh(n=>n+1)}}>Refresh pledge fulfillment</button><ErrorDisplay error={error}/>
    {result && <>{!result.content.length && <p>No pledges.</p>}{result.content.map(p=><PledgeFulfillment key={p.id} summary={p} role={role} changed={()=>setRefresh(n=>n+1)}/>)}
    <button disabled={!page} onClick={()=>setPage(n=>n-1)}>Previous pledges</button><button disabled={result.last} onClick={()=>setPage(n=>n+1)}>Next pledges</button></>}
  </section>
}
