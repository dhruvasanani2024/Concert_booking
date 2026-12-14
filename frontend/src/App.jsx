import { Stadium } from './components/Stadium.jsx'
import { Account } from './components/Account.jsx'
import { sectionInfo, totalFor } from '../../shared/venue.mjs'
import { Details } from './components/Details.jsx'
import React, { useState, useEffect } from 'react'
import { api } from './api.js'
import { useInventory } from './hooks/useInventory.js'
import { useCountdown } from './hooks/useCountdown.js'
import { HoldTimer } from './components/HoldTimer.jsx'
import { SeatMap } from './components/SeatMap.jsx'

function conflictMessage(error) {
  const reasons = {
    HELD: 'temporarily held',
    PAYMENT_PENDING: 'unavailable while payment is being confirmed',
    SOLD: 'already booked',
  }
  const explanation =
    error.conflicts
      ?.map(
        ({ seat, status }) =>
          'Seat ' + seat + ' is ' + (reasons[status] || 'unavailable') + '.',
      )
      .join(' ') || error.message
  return (
    explanation +
    ' No seats were reserved for you. You haven’t been charged. Please choose again.'
  )
}

const titles = {
  PAYMENT_PENDING: 'Confirming payment',
  HELD: 'Seats reserved',
  SOLD: 'Booking confirmed',
  DECLINED: 'Payment not completed',
  RELEASED: 'Seats released',
  EXPIRED: 'Hold expired',
}

export default function App() {
  const [section, setSection] = useState(() => sectionInfo(Number(sessionStorage.area))?.section ?? 1)
  const [modal, setModal] = useState(null)
  const [signedIn, setSignedIn] = useState(!!sessionStorage.token)
  const [ready, setReady] = useState(false)
  const info = sectionInfo(section)
  const [selected, select] = useState(
    () => JSON.parse(sessionStorage.pending || '{}').seats || [],
  )
  const [review, setReview] = useState(!!sessionStorage.pending)
  const [details, setDetails] = useState(() =>
    JSON.parse(sessionStorage.details || '{"name":"","email":""}'),
  )
  const [quote, setQuote] = useState(Number(sessionStorage.quote || 0))
  const [booking, setBooking] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [recovering, setRecovering] = useState(false)
  const left = useCountdown(booking)
  const pendingPayment = booking?.status === 'PAYMENT_PENDING'
  const held = booking?.status === 'HELD'
  const seats = booking?.seats || selected
  const { map, offline } = useInventory(
    section,
    !review && !booking && !sessionStorage.booking,
  )
  useEffect(() => {
    if (!map || review || booking || busy || sessionStorage.pending) return
    const lost = selected.filter(n => map.states[n-1] !== 'AVAILABLE')
    if (!lost.length) return
    select(selected.filter(n => !lost.includes(n)))
    setError('No longer available: ' + lost.join(', ') + '. Please check your selection.')
  }, [map, selected, review, booking, busy])

  function logout() {
    for (const key of [
      'email',
      'token',
      'details',
      'booking',
      'pending',
      'quote',
    ])
      sessionStorage.removeItem(key)
    window.location.replace('/')
  }
  function login(email) {
    setSignedIn(true)
    setModal(null)
    setError('')
    if (email !== sessionStorage.checkoutOwner && sessionStorage.checkoutOwner) {
      run('reset')
      setDetails({name:'',email})
      return
    }
    if (modal === 'checkout') run('hold')
    else if (modal === 'tickets-login') setModal('history')
    else if (sessionStorage.booking || sessionStorage.pending)
      run(sessionStorage.pending ? 'hold' : undefined)
    else setDetails((prev) => ({ ...prev, email: prev.email || email }))
  }
  useEffect(() => {
    const expired = () => {
      setSignedIn(false)
      setBooking(null)
      setModal('login')
    }
    window.addEventListener('session-ended', expired)
    return () => window.removeEventListener('session-ended', expired)
  }, [])
  async function run(action) {
    setBusy(true)
    setError('')
    try {
      let result
      if (action === 'hold') {
        sessionStorage.checkoutOwner = sessionStorage.email
        sessionStorage.details = JSON.stringify(details)
        const pending = JSON.parse(
          (sessionStorage.pending ||= JSON.stringify({
            section,
            seats: selected,
            key: crypto.randomUUID(),
          })),
        )
        result = await api('holds', pending, pending.key)
        sessionStorage.removeItem('pending')
      } else if (action === 'reset') {
        sessionStorage.removeItem('checkoutOwner')
        sessionStorage.removeItem('booking')
        sessionStorage.removeItem('details')
        sessionStorage.removeItem('quote')
        setDetails({ name: '', email: '' })
        setQuote(0)
        sessionStorage.removeItem('pending')
      } else if (sessionStorage.booking) {
        result = await api(
          'bookings/' + sessionStorage.booking + (action ? '/' + action : ''),
          action ? {} : undefined,
        )
      }
      if (result) {
        sessionStorage.checkoutOwner = sessionStorage.email
        sessionStorage.booking = result.id
        sessionStorage.area = result.section
        setSection(result.section)
      }
      setReview(false)
      setBooking(result || null)
      setRecovering(false)
      select([])
    } catch (e) {
      setError(e.message)
      if (sessionStorage.booking && sessionStorage.token) {
        if ([400,404].includes(e.status)) {
          sessionStorage.removeItem('booking')
          sessionStorage.removeItem('details')
          setBooking(null)
          setRecovering(false)
        } else {
          // A response can be lost after a committed payment. Read its status
          // before allowing another action, even if the first read also fails.
          setRecovering(true)
          setError('Checking your booking. Please wait before trying again.')
        }
      }
      if (action === 'hold' && !sessionStorage.pending) {
        select([])
        setReview(false)
        setError(conflictMessage(e))
      }
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    const path = window.location.pathname
    const routeId = /^\/(?:payment|booking)\/([0-9a-f-]{36})$/.exec(path)?.[1]
    if (!sessionStorage.token) {
      for (const key of ['booking', 'pending', 'details', 'quote'])
        sessionStorage.removeItem(key)
      setReview(false)
      select([])
    }
    if (routeId && !sessionStorage.pending) {
      if (sessionStorage.booking !== routeId)
        setDetails({ name: '', email: '' })
      sessionStorage.booking = routeId
    }
    if (path === '/tickets')
      setModal(sessionStorage.token ? 'history' : 'tickets-login')
    if (!sessionStorage.token && (routeId || path === '/login'))
      setModal('login')
    if (routeId && !sessionStorage.token) {
      setBusy(false)
      setReady(true)
    } else
      run(sessionStorage.pending ? 'hold' : undefined).finally(() =>
        setReady(true),
      )
  }, [])
  // Derive the route from verified booking state. A URL cannot create a hold.
  useEffect(() => {
    if (!ready) return
    const path = modal
      ? modal === 'history'
        ? '/tickets'
        : '/login'
      : booking
        ? (held || pendingPayment ? '/payment/' : '/booking/') + booking.id
        : review
          ? '/details'
          : '/'
    if (window.location.pathname !== path)
      window.history.replaceState(null, '', path)
  }, [ready, modal, booking, review, held, pendingPayment])
  // Only the backend can declare a hold expired or resolve a payment.
  useEffect(() => {
    if (!signedIn || busy || (!recovering && !pendingPayment && !(held && left === 0))) return
    const check = setTimeout(
      () => run(),
      error ? 4000 : pendingPayment ? 1500 : 200,
    )
    return () => clearTimeout(check)
  }, [held && left === 0, pendingPayment, busy, error, signedIn, recovering])

  function reviewSelection() {
    setError('')
    setQuote(totalFor(section, selected))
    sessionStorage.quote = String(totalFor(section, selected))
    setReview(true)
  }
  function toggle(n) {
    setError('')
    sessionStorage.removeItem('pending')
    select(
      selected.includes(n) ? selected.filter((x) => x !== n) : [...selected, n],
    )
  }
  return (
    <>
      <header>
        <div>
          <small>LIVE / 01 · CONCERT</small>
          <h1>Afterglow Live</h1>
        </div>
        <button
          className="account"
          disabled={busy || recovering}
          onClick={() => setModal(signedIn ? 'history' : 'login')}
        >
          {signedIn ? 'My tickets' : 'Sign in'}
        </button>
      </header>
      {modal && (
        <Account
          key={modal}
          mode={modal}
          close={() => {
            if (!signedIn && !booking) sessionStorage.removeItem('booking')
            setModal(null)
          }}
          onLogin={login}
          onLogout={logout}
          onOpen={(id) => {
            setModal(null)
            sessionStorage.removeItem('pending')
            if (sessionStorage.booking !== id) {
              sessionStorage.removeItem('details')
              setDetails({ name: '', email: '' })
            }
            sessionStorage.booking = id
            run()
          }}
        />
      )}
      {!booking && !review && (
        <Stadium
          section={section}
          busy={busy || recovering}
          onSelect={(id) => {
            if (id === section) return
            sessionStorage.area = String(id)
            setSection(id)
            select([])
            setError('')
          }}
        />
      )}
      {!booking && !review && error && (
        <p className="conflict" role="alert" id="error">
          {error}
        </p>
      )}
      <section>
        {review ? (
          <Details
            details={details}
            setDetails={setDetails}
            busy={busy}
            retry={!!sessionStorage.pending}
            onBack={() => setReview(false)}
            onSubmit={() => (signedIn ? run('hold') : setModal('checkout'))}
          />
        ) : booking ? (
          <div className="details">
            <small>03 / 03 &middot; CHECKOUT</small>
            <h3>
              {booking.status === 'SOLD'
                ? 'Your tickets'
                : held
                  ? 'Complete payment'
                  : 'Booking summary'}
            </h3>
            {details.name && (
              <p>
                {details.name}
                <br />
                {details.email}
              </p>
            )}
            <p>
              Section {info.label} &middot; {info.tier} &middot; {seats.length}{' '}
              ticket
              {seats.length === 1 ? '' : 's'}
            </p>
            <div className="tickets">
              {seats.map((n) => (
                <strong key={n}>Seat {n}</strong>
              ))}
            </div>
            {held && (
              <p>
                We reserved these seats for five minutes. Start payment before
                the countdown ends.
              </p>
            )}
            {['EXPIRED', 'DECLINED'].includes(booking.status) && (
              <p>
                Payment was not completed. These seats were released and no
                ticket was issued.
              </p>
            )}
          </div>
        ) : (
          <SeatMap {...{ map, offline, seats, busy, toggle, info }} />
        )}
        <aside>
          <small>
            {review || booking ? 'YOUR TICKETS' : '01 / 03 / SEATS'}
          </small>
          <h2>
            {titles[booking?.status] ||
              (review ? 'Review your order' : 'Choose up to 6 seats')}
          </h2>
          <p>
            {seats.length
              ? 'Section ' + info.label + ' · Seats ' + seats.join(', ')
              : 'Select seats to review your order.'}
          </p>
          {!booking && seats.length > 0 && (
            <p className="notice">
              Selected only. Seats are reserved only after you proceed
              successfully.
            </p>
          )}
          {booking?.receipt && <p>Receipt {booking.receipt}</p>}
          <article>
            <strong>
              ₹
              {(
                booking?.total ?? (review ? quote : totalFor(section, seats))
              ).toLocaleString('en-IN')}
            </strong>
          </article>
          {held && <HoldTimer seconds={left} />}
          {pendingPayment && (
            <p role="status" className="pending">
              Your seats are protected while payment is being confirmed. You can
              refresh this page.
            </p>
          )}
          {(booking || review) && (
            <p role="alert" id="error">
              {error}
            </p>
          )}
          {!pendingPayment && (
            <button
              id="primary"
              disabled={
                busy || recovering ||
                (held && !left) ||
                (!booking && !seats.length) ||
                (!booking && !review && !map)
              }
              form={review ? 'details' : undefined}
              type={review ? 'submit' : 'button'}
              onClick={
                review
                  ? undefined
                  : booking
                    ? () => run(held ? 'pay' : 'reset')
                    : reviewSelection
              }
            >
              {busy
                ? 'Checking…'
                : held
                  ? 'Pay now · Demo'
                  : booking
                    ? 'Choose more seats'
                    : review
                      ? sessionStorage.pending
                        ? 'Retry reservation'
                        : 'Proceed to payment'
                      : 'Review details'}
            </button>
          )}
          {held && left > 0 && (
            <>
              <button disabled={busy || recovering} onClick={() => run('release')}>
                Release seats
              </button>
              <button disabled={busy || recovering} onClick={() => run('decline')}>
                Simulate decline
              </button>
            </>
          )}
          <p>Demo checkout · No money is charged.</p>
        </aside>
      </section>
    </>
  )
}
