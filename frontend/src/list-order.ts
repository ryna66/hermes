const orders = ['NEWEST', 'OLDEST', 'TITLE'] as const
export type ListOrder = typeof orders[number]

export function listOrder(value: string | null) {
  return orders.find(order => order === value)
}
