import type { NextAction as Guidance } from './types'

export default function NextAction({action}: {action: Guidance}) {
  return <section className="next-action" aria-label="Next action"><h3>Next action</h3><p>{action.instruction}</p><p>Responsible role: {action.responsibleRole ?? 'None'}</p>{action.deadline && <p>Action deadline: <time dateTime={action.deadline}>{new Date(action.deadline).toLocaleString()}</time></p>}</section>
}
