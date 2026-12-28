const BCV_PROVIDERS = [
  {
    url: 'https://ve.dolarapi.com/v1/dolares/oficial',
    name: 'DolarAPI',
    read(data,currency) {
      if (data.moneda !== currency || data.fuente !== 'oficial') return {}
      return { rate: data.promedio, date: data.fechaActualizacion?.slice(0, 10) }
    },
  },
  {
    url: 'https://bcv.today/api/v1/rate.json',
    name: 'BCV Today',
    read(data,currency) {
      return { rate: data[currency], date: data.effective_date }
    },
  },
]
const bcvDay = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10)
const bcvCache={},bcvPending={}

async function fetchBcvQuote(currency) {
  const today = bcvDay()
  for (const provider of BCV_PROVIDERS) {
    try {
      const response = await fetch(currency==="EUR"?provider.url.replace("/dolares/","/euros/"):provider.url, { signal: AbortSignal.timeout(4000) })
      if (!response.ok) continue
      const { rate, date } = provider.read(await response.json(),currency)
      if (!Number.isFinite(rate) || rate <= 0 || rate > 1e9 || !validDay(date) || date > today) continue
      const daysOld = (Date.parse(today) - Date.parse(date)) / 86400000
      if (daysOld > 7) continue
      const quote = { rate, date, source: provider.name }
      bcvCache[currency] = { quote, day: today, expires: Date.now() + 15 * 60000 }
      return quote
    } catch {
      // Try the secondary provider when the primary rate cannot be verified.
    }
  }
  return null
}

async function bcvQuote(currency='USD') {
  const cached=bcvCache[currency]
  if(cached?.day===bcvDay()&&cached.expires>Date.now())return cached.quote
  bcvPending[currency]??=fetchBcvQuote(currency).finally(()=>{delete bcvPending[currency]})
  return bcvPending[currency]
}
