export async function api(path, data, key) {
  const headers = {
    ...(sessionStorage.token && {
      Authorization: 'Bearer ' + sessionStorage.token,
    }),
    'Content-Type': 'application/json',
  }
  if (key) headers['Idempotency-Key'] = key
  const res = await fetch('/api/' + path, {
    headers,
    signal: AbortSignal.timeout(30000),
    method: data ? 'POST' : 'GET',
    body: JSON.stringify(data),
  })
  const result = await res.json().catch(() => {
    throw Error('The booking service is unreachable. Please retry.')
  })
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('auth/')) {
      sessionStorage.removeItem('token')
      window.dispatchEvent(new Event('session-ended'))
    }
    if (path === 'holds' && [400, 409].includes(res.status))
      sessionStorage.removeItem('pending')
    throw Object.assign(Error(result.error), { status: res.status, conflicts: result.conflicts })
  }
  if (result.status === 'HELD')
    result.deadline = performance.now() + result.expiresAt - result.serverTime
  return result
}
