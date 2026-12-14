import React, { useState, useEffect, useRef } from 'react'
import { api } from '../api.js'
import { sectionInfo } from '../../../shared/venue.mjs'

const labels = {
  SOLD: 'Confirmed',
  HELD: 'On hold',
  PAYMENT_PENDING: 'Payment pending',
  DECLINED: 'Payment not completed',
  EXPIRED: 'Payment not completed',
}
export function Account({ mode, close, onLogin, onOpen, onLogout }) {
  const ref = useRef(null)
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tickets, setTickets] = useState(null)
  useEffect(() => {
    ref.current.showModal()
    if (mode === 'history')
      api('bookings')
        .then(setTickets)
        .catch((e) => setError(e.message))
  }, [mode])
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api(
        'auth/' + (register ? 'register' : 'login'),
        Object.fromEntries(new FormData(e.currentTarget)),
      )
      sessionStorage.token = result.token
      sessionStorage.email = result.email
      onLogin(result.email)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      aria-label="Account"
    >
      <article>
        <small>AFTERGLOW LIVE</small>
        <button aria-label="Close" disabled={busy} onClick={close}>
          ×
        </button>
      </article>
      {mode === 'history' ? (
        <>
          <h2>My tickets</h2>
          <p>{sessionStorage.email}</p>
          {!tickets && !error && <p>Loading tickets…</p>}
          {tickets?.length === 0 && <p>No bookings yet.</p>}
          {tickets?.map((b) => (
            <button
              className="bookingRow"
              key={b.id}
              onClick={() => onOpen(b.id)}
            >
              <strong>
                {sectionInfo(b.section).label} · Seats {b.seats.join(', ')}
              </strong>
              <span>
                {labels[b.status]} · ₹{b.total.toLocaleString('en-IN')} →
              </span>
            </button>
          ))}
          <button onClick={onLogout}>Sign out</button>
        </>
      ) : (
        <form className="details" onSubmit={submit}>
          <h2>{register ? 'Create account' : 'Sign in'}</h2>
          {mode === 'checkout' && (
            <p>
              Sign in to request these seats. They’re still available to others.
            </p>
          )}
          <label>
            Email
            <input
              type="email"
              name="email"
              autoComplete="email"
              defaultValue={sessionStorage.email || ''}
              required
              maxLength={254}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              placeholder="At least 8 characters"
              autoComplete={register ? 'new-password' : 'current-password'}
              required
              minLength={8}
              maxLength={128}
            />
          </label>
          <button className="submit" disabled={busy}>
            {busy ? 'Checking…' : register ? 'Create account' : 'Sign in'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRegister(!register)
              setError('')
            }}
          >
            {register
              ? 'Already registered? Sign in'
              : 'New here? Create account'}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="conflict">
          {error}
        </p>
      )}
    </dialog>
  )
}
