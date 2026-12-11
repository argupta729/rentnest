const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })

export function formatRent(rent) {
  return currency.format(Number(rent)).replace(/\.00$/, '')
}
