import { useCallback, useState } from 'react'

/** Players this user starred. Private: kept in this browser only, never sent to the server. */
export function useWatchlist(auctionId: string, userId: string | undefined) {
  const key = `sx_watch_${auctionId}_${userId ?? ''}`
  const [ids, setIds] = useState<string[]>(() => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const toggle = useCallback(
    (id: string) =>
      setIds((old) => {
        const next = old.includes(id) ? old.filter((x) => x !== id) : [...old, id]
        try {
          localStorage.setItem(key, JSON.stringify(next))
        } catch {
          /* storage blocked: the star still works until the page closes */
        }
        return next
      }),
    [key],
  )
  return { ids, toggle }
}
