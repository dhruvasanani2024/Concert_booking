// No open transaction during the simulated payment delay. A restart scans
// pending work again. UPDATE ... WHERE status makes concurrent workers safe.
export function startWorkers(store) {
  let stopped = false
  let timer
  async function reconcile() {
    try {
      await store.settle()
    } catch (error) {
      console.error('Payment recovery failed', error.code)
    } finally {
      if (!stopped) timer = setTimeout(reconcile, 2000)
    }
  }
  reconcile()
  const expiry = setInterval(
    () =>
      store
        .sweep()
        .catch((error) => console.error('Expiry cleanup failed', error.code)),
    30000,
  )
  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(expiry)
  }
}
