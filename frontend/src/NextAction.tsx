import type { NextAction as Guidance } from './types'

export default function NextAction({action}: {action: Guidance}) {
  return <section aria-label="Next action"><h3>Next action</h3><p>Responsible role: {action.responsibleRole ?? 'None'}</p><p>{action.instruction}</p>{action.deadline && <p>Action deadline: <time dateTime={action.deadline}>{new Date(action.deadline).toLocaleString()}</time></p>}</section>
}
