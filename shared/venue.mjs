// 25 bookable wedges × 20 sections × 100 seats. Z is the closed stage end.
export const blocks = [...'ABCDEFGHIJKLMNOPQRSTUVWXY']
export const views = [
  { name: 'Side', lower: 2200, upper: 900, color: '#55d8d1' },
  { name: 'Angled', lower: 3200, upper: 1400, color: '#ae96ff' },
  { name: 'Front', lower: 4500, upper: 1900, color: '#ffc17e' },
]
export function sectionInfo(section) {
  if (!Number.isInteger(section) || section < 1 || section > 500) return null
  const index = Math.floor((section - 1) / 20)
  const number = ((section - 1) % 20) + 1
  const offset = Math.abs(index - 12)
  const view = views[offset >= 8 ? 0 : offset >= 4 ? 1 : 2]
  const lower = number <= 10
  const zone = blocks[index] + (lower ? '1' : '2')
  return {
    zone,
    section,
    block: blocks[index],
    number,
    label: zone + '-' + String((number-1)%10+1).padStart(2, '0'),
    tier: lower ? 'Lower' : 'Upper',
    view: view.name,
    color: view.color,
    price: lower ? view.lower : view.upper,
  }
}
export const edgePrice = (base) => base - 200
export function seatPrice(section, seat) {
  const base = sectionInfo(section).price
  return seat % 10 === 1 || seat % 10 === 0 ? edgePrice(base) : base
}
export function totalFor(section, seats) {
  return seats.reduce((sum, n) => sum + seatPrice(section, n), 0)
}
