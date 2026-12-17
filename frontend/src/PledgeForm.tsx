import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from './api'
import { ErrorDisplay } from './components'
import type { Support } from './types'

type PledgeType = 'FUNDING' | 'IN_KIND' | 'MENTORSHIP'
export default function PledgeForm({projectId, saved}: {projectId: string; saved: () => Promise<void>}) {
  const [type,setType]=useState<PledgeType>('FUNDING')
  const [amount,setAmount]=useState(''); const [currency,setCurrency]=useState(''); const [description,setDescription]=useState('')
  const [quantity,setQuantity]=useState('');const [unit,setUnit]=useState('')
  const [busy,setBusy]=useState(false); const [error,setError]=useState<unknown>(null); const [message,setMessage]=useState('')
  const submissionKey=useRef(crypto.randomUUID())
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(error || message)feedback.current?.focus()},[error,message])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();if(busy)return; setError(null); setMessage('')
    if (!description.trim()) {setError(new Error('A support description is required.'));return}
    if (type==='FUNDING' && (!/^\d{1,17}(\.\d{1,2})?$/.test(amount) || !Number.isFinite(Number(amount)) || Number(amount)<0.01 || !/^[A-Z]{3}$/.test(currency.trim()))) {
      setError(new Error('Funding requires a positive amount with at most two decimal places and a three-letter uppercase currency.'));return
    }
    const input: Support={supportType:type,description:description.trim(),submissionKey:submissionKey.current}
    if(type!=='FUNDING' && (quantity || unit.trim())) {
      if(!/^\d{1,17}(\.\d{1,2})?$/.test(quantity) || Number(quantity)<=0 || !unit.trim()){setError(new Error('Enter a positive promised quantity with at most two decimal places and its unit, or leave both blank.'));return}
      input.quantity=quantity;input.unit=unit.trim()
    }
    if (type==='FUNDING') {input.amount=amount;input.currency=currency.trim()}
    setBusy(true)
    try {await api.pledge(projectId,input)} catch(e) {setError(e);setBusy(false);return}
    submissionKey.current=crypto.randomUUID()
    setMessage('Your pledge was recorded.');setAmount('');setCurrency('');setDescription('');setQuantity('');setUnit('')
    window.dispatchEvent(new Event('notifications-changed'))
    try {await saved()} catch(e) {setError(e);setMessage('Pledge recorded, but the project could not be refreshed. Reload the page to see its latest status.')}
    setBusy(false)
  }
  return <section><h2>Pledge support</h2><p>Record a commitment here. Report each delivery from your organization's pledges after it happens.</p><div ref={feedback} tabIndex={-1}><ErrorDisplay error={error}/>{message && <p role="status">{message} <Link to="/industry">View your pledges</Link></p>}</div><form onSubmit={submit}><fieldset disabled={busy}><legend>Support details</legend>
    <label>Support type <select value={type} onChange={e => setType(e.target.value as PledgeType)}>{[['FUNDING','Funding'],['IN_KIND','In-kind support'],['MENTORSHIP','Mentorship']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    {type==='FUNDING' && <><label>Amount <input type="number" required min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)}/></label><label>Currency <input required pattern="[A-Z]{3}" placeholder="INR" title="Enter three uppercase letters, such as INR" maxLength={3} value={currency} onChange={e => setCurrency(e.target.value)}/></label></>}
    {type!=='FUNDING' && <><p>Optionally set a promised quantity and unit, such as hours or equipment items. The measure can be set once after saving if it is not known yet.</p><label>Promised quantity <input name="quantity" type="number" min="0.01" step="0.01" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label><label>Unit <input name="unit" maxLength={80} value={unit} onChange={e=>setUnit(e.target.value)}/></label></>}
    <label>Support description <textarea required value={description} onChange={e => setDescription(e.target.value)}/></label><button className="primary-action" type="submit">Submit pledge</button>
  </fieldset></form></section>
}
