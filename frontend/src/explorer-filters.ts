import { listOrder } from './list-order'
import { categories, statuses } from './challenge-options'

export function explorerFilters(params: URLSearchParams) {
  const page = Number(params.get('page') ?? 0)
  const sort = listOrder(params.get('sort'))
  return {district: params.get('district')?.trim() || undefined, uncategorized: params.get('category') === 'UNCATEGORIZED' || undefined, category: categories.find(c => c === params.get('category')), status: statuses.find(s => s === params.get('status')), page: Number.isSafeInteger(page) && page >= 0 ? page : 0, size: 20, ...(sort && {sort})}
}
