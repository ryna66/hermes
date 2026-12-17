import {useEffect,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {api} from './api'
import {ErrorDisplay,Loading} from './components'
import type {Fulfillment,Page,PledgeEntry,Role} from './types'

// The API accepts 17 integer digits and two decimal places, beyond Number's exact range.
function hundredths(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole + fraction.padEnd(2, '0'))
}

function EntryForm({pledge,delivery,unit,remaining,changed}:{pledge:string;delivery?:string;unit:string|null;remaining?:string|null;changed:()=>Promise<void>}) {
  const [key,setKey]=useState(()=>crypto.randomUUID())
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState<unknown>(null)
  const [review,setReview]=useState(false)
  const feedback=useRef<HTMLDivElement>(null)
  const valid = /^\d{1,17}(\.\d{1,2})?$/.test(value) && hundredths(value) > 0n
  const exceedsBalance = valid && remaining != null && hundredths(value) > hundredths(remaining)
  useEffect(()=>{if(error)feedback.current?.focus()},[error])
  async function save(e:FormEvent) {
    e.preventDefault();if(busy || !review || !valid || exceedsBalance)return;setBusy(true);setError(null)
    try {await api.pledgeDelivery(pledge,key,value,delivery)}
    catch(e){setError(e);setBusy(false);return}
    setValue('');setReview(false);setKey(crypto.randomUUID());await changed();setBusy(false)
  }
  if (remaining != null && hundredths(remaining) === 0n) return null
  return <form onSubmit={save}><div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/></div><fieldset disabled={busy}>
    <legend>{delivery?'Acknowledge receipt':'Record delivery'}</legend>
    <label>{delivery?'Received increment':'Delivered increment'} <input required type="number" min="0.01" step="0.01" value={value} readOnly={review} onChange={e=>setValue(e.target.value)}/></label>
    <p>Unit: {unit}. Enter only this installment.</p>
    {value && !valid && <p role="alert">Enter a positive number with up to 17 digits before the decimal point and at most two decimal places.</p>}
    {exceedsBalance && <p role="alert">Enter at most {remaining} {unit} for this installment.</p>}
    {review?<><p>Confirm {delivery?'receipt':'delivery'} of {value} {unit} for this installment.</p><button className="primary-action" disabled={exceedsBalance}>Confirm entry</button><button type="button" onClick={()=>setReview(false)}>Edit increment</button></>:
      <button type="button" disabled={!valid || exceedsBalance} onClick={()=>setReview(true)}>Review entry</button>}
    </fieldset></form>
}
export function PledgeFulfillment({summary,role,changed}:{summary:Fulfillment;role:Role;changed:()=>void|Promise<void>}) {
  const [history,setHistory]=useState<Page<PledgeEntry>|null>(null)
  const [page,setPage]=useState(0)
  const [error,setError]=useState<unknown>(null)
  const [open,setOpen]=useState(false)
  const [refresh,setRefresh]=useState(0)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [needsRefresh,setNeedsRefresh]=useState(false)
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(message || error)feedback.current?.focus()},[message,error])
  useEffect(()=>{
    if(!open)return
    let active=true
    api.pledgeEntries(summary.id,page).then(r=>{if(active)setHistory(r)}).catch(e=>{if(active)setError(e)})
    return ()=>{active=false}
  },[open,summary.id,page,refresh])
  async function reloadSaved() {
    setBusy(true);setError(null)
    try {await changed();if(open)setHistory(await api.pledgeEntries(summary.id,page));setNeedsRefresh(false);setMessage('Your entry was saved. Recorded totals are up to date.')}
    catch(e){setError(e);setMessage('Your entry was saved. Refresh failed; reload recorded totals before making another entry.')}
    finally{setBusy(false)}
  }
  async function saved() {setNeedsRefresh(true);setMessage('Your entry was saved. Refreshing recorded totals.');setHistory(null);await reloadSaved()}
  async function measure(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(busy)return;setBusy(true);setError(null)
    const fields=new FormData(e.currentTarget)
    try {await api.pledgeMeasure(summary.id,String(fields.get('quantity')),String(fields.get('unit')));await saved()}
    catch(e){setError(e)}finally{setBusy(false)}
  }
  return <section aria-label="Delivery and receipt"><p>{summary.description}</p>
    <table className="support-totals"><caption>Promised, delivered and received support</caption><thead><tr><th scope="col">Measure</th><th scope="col">Amount or quantity</th></tr></thead><tbody>
      <tr><th scope="row">Promised</th><td>{summary.promised===null?'Quantity unspecified':`${summary.promised} ${summary.unit ?? ''}`}</td></tr>
      <tr><th scope="row">Reported delivered</th><td>{summary.delivered} {summary.unit}</td></tr><tr><th scope="row">Acknowledged received</th><td>{summary.received} {summary.unit}</td></tr>
      {summary.remaining!=null && <tr><th scope="row">Still to deliver</th><td>{summary.remaining} {summary.unit}</td></tr>}{summary.awaitingReceipt!=null && <tr><th scope="row">Awaiting receipt acknowledgment</th><td>{summary.awaitingReceipt} {summary.unit}</td></tr>}
    </tbody></table>{needsRefresh && <p>These totals need refreshing after your saved entry.</p>}
    <div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message}</p>}</div>
    {needsRefresh ? <button disabled={busy} onClick={()=>void reloadSaved()}>Reload recorded totals</button> : role==='INDUSTRY' && (summary.promised===null?<form onSubmit={measure}><fieldset disabled={busy}><legend>Set promised measure once</legend><p>Choose a quantity and unit before recording deliveries. This measure cannot be changed after saving.</p><label>Promised quantity <input name="quantity" required type="number" min="0.01" step="0.01"/></label><label>Unit <input name="unit" required maxLength={80}/></label><button>Save measure</button></fieldset></form>:
      <EntryForm pledge={summary.id} unit={summary.unit} remaining={summary.remaining} changed={saved}/>)}
    <button disabled={busy || needsRefresh} onClick={()=>{setOpen(true);setHistory(null);setError(null);setRefresh(n=>n+1)}}>View installment history</button>
    {open && !history && !error && <Loading/>}
    {open && history && !history.totalElements && <p role="status">No installments recorded yet.</p>}
    {open && history && history.totalElements > 0 && <><ol>{history.content.map(entry=><li key={entry.id}>{entry.deliveryId?'Receipt':'Delivery'} {entry.value} {summary.unit} on <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
      {entry.deliveryId && <span> against delivery {entry.deliveryId}</span>}
      {!entry.deliveryId && <p>Acknowledged on this delivery: {entry.received} {summary.unit}. Available to acknowledge: {entry.remaining} {summary.unit}</p>}
      {!entry.deliveryId && role==='UNIVERSITY' && !needsRefresh && <EntryForm pledge={summary.id} delivery={entry.id} unit={summary.unit} remaining={entry.remaining} changed={saved}/>}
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
  async function refreshTotals() {setResult(await api.projectPledges(projectId,page))}
  return <section><h2>{role==='UNIVERSITY' ? 'Deliveries and receipts' : 'Pledge fulfillment'}</h2>{role==='UNIVERSITY' && <p>Open installment history to acknowledge an eligible delivery after checking what the university received.</p>}<button onClick={()=>{setOpen(true);setError(null);setRefresh(n=>n+1)}}>Refresh pledge fulfillment</button><ErrorDisplay error={error}/>
    {result && <>{!result.content.length && <p>No pledges have been recorded.</p>}<div className="pledge-list">{result.content.map(p=><PledgeFulfillment key={p.id} summary={p} role={role} changed={refreshTotals}/>)}</div>
    <button disabled={!page} onClick={()=>setPage(n=>n-1)}>Previous pledges</button><button disabled={result.last} onClick={()=>setPage(n=>n+1)}>Next pledges</button></>}
  </section>
}
