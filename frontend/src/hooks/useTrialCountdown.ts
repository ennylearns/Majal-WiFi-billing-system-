import { useState, useEffect, useRef } from 'react'

export interface CountdownState {
  display: string
  remainingSeconds: number
  isExpired: boolean
  isWarning: boolean
}

const WARNING_THRESHOLD_SECONDS = 120

export function useTrialCountdown(
  endTime: string | undefined | null,
  onExpire?: () => void
): CountdownState {
  const computeRemaining = (): number => {
    if (!endTime) return 0
    return Math.max(0, Math.floor((new Date(endTime).getTime() - Date.now()) / 1000))
  }

  const [remainingSeconds, setRemainingSeconds] = useState<number>(computeRemaining)
  const onExpireRef = useRef(onExpire)
  const expiredFiredRef = useRef(false)

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    expiredFiredRef.current = false
    setRemainingSeconds(computeRemaining())

    if (!endTime) return

    const id = setInterval(() => {
      setRemainingSeconds((prev) => {
        const next = Math.max(0, prev - 1)
        if (next === 0 && !expiredFiredRef.current) {
          expiredFiredRef.current = true
          setTimeout(() => onExpireRef.current?.(), 0)
        }
        return next
      })
    }, 1000)

    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endTime])

  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = remainingSeconds % 60
  const display = endTime
    ? `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : ''

  return {
    display,
    remainingSeconds,
    isExpired: !!endTime && remainingSeconds === 0,
    isWarning: remainingSeconds > 0 && remainingSeconds <= WARNING_THRESHOLD_SECONDS,
  }
}
