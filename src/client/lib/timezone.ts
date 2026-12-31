/** Keeps the account's timezone in step with the device: the server needs it to know when the user's day ends. */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { onReviewsSent } from './outbox'
import { keys, useMe, useUpdateMe } from './queries'

export function useTimezoneSync(): void {
  const me = useMe()
  const { mutate } = useUpdateMe()
  const saved = me.data?.user.timezone
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone
  useEffect(() => {
    // `dataUpdatedAt`: a failed save is tried again the next time /me loads.
    if (saved !== undefined && device && saved !== device) mutate({ timezone: device })
  }, [saved, device, me.dataUpdatedAt, mutate])
}

/** Refetches the daily goal and the leaderboard whenever saved-up reviews reach the server, also long after they were made. */
export function useProgressRefresh(): void {
  const qc = useQueryClient()
  useEffect(
    () =>
      onReviewsSent(() => {
        void qc.invalidateQueries({ queryKey: keys.progress })
        void qc.invalidateQueries({ queryKey: keys.leaderboard })
      }),
    [qc],
  )
}
