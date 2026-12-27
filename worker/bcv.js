const BCV_PROVIDERS = [
  {
    url: 'https://ve.dolarapi.com/v1/dolares/oficial',
    name: 'DolarAPI',
    read(data) {
      if (data.moneda !== 'USD' || data.fuente !== 'oficial') return {}
      return { rate: data.promedio, date: data.fechaActualizacion?.slice(0, 10) }
    },
  },
  {
    url: 'https://bcv.today/api/v1/rate.json',
    name: 'BCV Today',
    read(data) {
      return { rate: data.USD, date: data.effective_date }
    },
  },
]
const bcvDay = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10)
let bcvCache
let bcvPending

async function fetchBcvQuote() {
  const today = bcvDay()
  for (const provider of BCV_PROVIDERS) {
    try {
      const response = await fetch(provider.url, { signal: AbortSignal.timeout(4000) })
      if (!response.ok) continue
      const { rate, date } = provider.read(await response.json())
      if (!Number.isFinite(rate) || rate <= 0 || rate > 1e9 || !validDay(date) || date > today) continue
      const daysOld = (Date.parse(today) - Date.parse(date)) / 86400000
      if (daysOld > 7) continue
      const quote = { rate, date, source: provider.name }
      bcvCache = { quote, day: today, expires: Date.now() + 15 * 60000 }
      return quote
    } catch {
      // Try the secondary provider when the primary rate cannot be verified.
    }
  }
  return null
}

async function bcvQuote() {
  if (bcvCache?.day === bcvDay() && bcvCache.expires > Date.now()) return bcvCache.quote
  bcvPending ??= fetchBcvQuote().finally(() => { bcvPending = undefined })
  return bcvPending
}
