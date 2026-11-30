// Broker data is refreshed automatically only while the market is relevant: 09:00 to 16:00 India time.
const REFRESH_START_MINUTE = 9 * 60
const REFRESH_END_MINUTE = 16 * 60

const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
})

export const isAutoRefreshWindow = (now: number = Date.now()) => {
  const parts = indiaClock.formatToParts(now)
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value)
  const minuteOfDay = part('hour') * 60 + part('minute')
  return minuteOfDay >= REFRESH_START_MINUTE && minuteOfDay < REFRESH_END_MINUTE
}
