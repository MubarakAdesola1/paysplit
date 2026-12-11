const lagosCalendar = new Intl.DateTimeFormat('en-NG', {
  timeZone: 'Africa/Lagos', year: 'numeric', month: 'numeric', day: 'numeric'
})

export function nextExpectedPayday(payday, now = new Date()) {
  if (!Number.isInteger(payday) || payday < 1 || payday > 31) return null
  const parts = Object.fromEntries(lagosCalendar.formatToParts(now).map(({ type, value }) => [type, value]))
  const year = Number(parts.year)
  const month = Number(parts.month) - 1
  const inMonth = index => {
    const lastDay = new Date(Date.UTC(year, index + 1, 0)).getUTCDate()
    return new Date(Date.UTC(year, index, Math.min(payday, lastDay)))
  }
  const current = inMonth(month)
  const next = current.getUTCDate() >= Number(parts.day) ? current : inMonth(month + 1)
  return next.toISOString().slice(0, 10)
}
