export const usePressRepeat = () => {
  let timeout: ReturnType<typeof setTimeout> | null = null
  let interval: ReturnType<typeof setInterval> | null = null

  const stop = () => {
    if (timeout) clearTimeout(timeout)
    if (interval) clearInterval(interval)
    timeout = null
    interval = null
  }

  const start = (callback: () => void) => {
    stop()
    timeout = setTimeout(() => {
      callback()
      interval = setInterval(callback, 80)
    }, 350)
  }

  return { start, stop }
}
