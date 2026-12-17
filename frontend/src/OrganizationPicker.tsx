import {useEffect,useState} from 'react'
import {api} from './api'
import {ErrorDisplay,Loading} from './components'
import type {Page} from './types'
export function OrganizationPicker({type, name="organizationId", label="Organization"}: {type: string; name?:string; label?:string}) {
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Page<{id:string;name:string}> | null>(null)
  const [error,setError]=useState<unknown>(null)
  const [retry,setRetry]=useState(0)
  useEffect(() => {
    let active=true
    api.organizations(type,page).then(r => {if(active)setResult(r)}).catch(e => {if(active)setError(e)})
    return () => {active=false}
  },[type,page,retry])
  function load(next: number) {setResult(null);setError(null);setPage(next);setRetry(r=>r+1)}
  return <><label>{label} <select key={page} name={name} required defaultValue=""><option value="">Choose an organization</option>{result?.content.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
    <ErrorDisplay error={error}/>{error ? <button type="button" onClick={()=>load(page)}>Retry organizations</button> : !result && <Loading/>}
    {result && <>{!result.content.length && <p>No matching organizations.</p>}{(page > 0 || !result.last) && <><button type="button" disabled={!page} onClick={()=>load(page-1)}>Previous organizations</button><button type="button" disabled={result.last} onClick={()=>load(page+1)}>Next organizations</button></>}</>}</>
}
