import { useEffect, useState } from 'react'
import { loadData } from '@/viz/data.js'

// The All-routes data (about 9 MB) is loaded once per visit and shared by every view.
let promise: Promise<any> | null = null

export function useCubeStore() {
  const [store, setStore] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    promise ??= loadData('./data/')
    promise.then(setStore).catch((e: Error) => {
      promise = null
      setError(e.message)
    })
  }, [])
  return { store, error }
}
