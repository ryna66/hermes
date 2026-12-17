import { listOrder } from './list-order'
import { categories, publicStatuses } from './challenge-options'

export function explorerFilters(params: URLSearchParams) {
  const page = Number(params.get('page') ?? 0)
  const size = 20
  const sort = listOrder(params.get('sort'))
  return {district: params.get('district')?.trim() || undefined, uncategorized: params.get('category') === 'UNCATEGORIZED' || undefined, category: categories.find(c => c === params.get('category')), status: publicStatuses.find(s => s === params.get('status')), page: Number.isInteger(page) && page >= 0 && page * size <= 2147483647 ? page : 0, size, ...(sort && {sort})}
}
