import { useEffect, useState } from 'react'
import { api } from '../api.js'

export function useInventory(section, enabled) {
  const [inventory, setInventory] = useState(null)
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setInventory(null)
      return
    }
    let active = true
    let timer
    async function load() {
      try {
        if (!document.hidden) {
          const result = await api('seats?section=' + section)
          if (active) {
            setInventory(result)
            setOffline(false)
          }
        }
      } catch {
        if (active) setOffline(true)
      } finally {
        if (active) timer = setTimeout(load, 5000)
      }
    }
    load()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [section, enabled])
  return { map: inventory?.section === section ? inventory : null, offline }
}
