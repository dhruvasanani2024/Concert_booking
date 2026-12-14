export function requireThat(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

export function seatConflict(conflicts) {
  return Object.assign(new Error('Selected seats are unavailable.'), {
    status: 409,
    conflicts,
  })
}
