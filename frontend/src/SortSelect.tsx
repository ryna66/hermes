import type { ListOrder } from './list-order'

export function SortOptions({titleLabel}: {titleLabel?: string}) {
  return <>
    <option value="NEWEST">Newest first</option>
    <option value="OLDEST">Oldest first</option>
    {titleLabel && <option value="TITLE">{titleLabel}</option>}
  </>
}

type Props = {
  value?: ListOrder
  defaultOrder?: ListOrder
  onChange: (order: ListOrder) => void
  titleLabel?: string
  disabled?: boolean
}

export function SortSelect({value, defaultOrder = 'NEWEST', onChange, titleLabel, disabled}: Props) {
  return <label className="list-sort">Sort by
    <select value={value ?? defaultOrder} disabled={disabled} onChange={event => onChange(event.target.value as ListOrder)}>
      <SortOptions titleLabel={titleLabel}/>
    </select>
  </label>
}
