import { useMemo, useSyncExternalStore } from 'react'

const getServerSnapshot = () => false

export function useMediaQuery(query: string): boolean {
  const store = useMemo(() => {
    const media = typeof window === 'undefined' ? null : window.matchMedia(query)
    return {
      getSnapshot: () => media?.matches ?? false,
      subscribe: (onChange: () => void) => {
        media?.addEventListener('change', onChange)
        return () => media?.removeEventListener('change', onChange)
      },
    }
  }, [query])

  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot)
}
