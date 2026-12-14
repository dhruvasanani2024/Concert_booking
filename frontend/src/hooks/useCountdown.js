import { useEffect, useState } from 'react'

// Recompute from the deadline on every tick. Background tabs can skip ticks.
export function useCountdown(booking) {
  const [, tick] = useState(0)
  const active = booking?.status === 'HELD'
  useEffect(() => {
    if (!active) return
    const update = () => tick((value) => value + 1)
    const timer = setInterval(update, 250)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [active])
  if (!active) return 0
  return Math.max(0, Math.ceil((booking.deadline - performance.now()) / 1000))
}
