import React from 'react'

export function Details({
  details,
  setDetails,
  onSubmit,
  onBack,
  busy,
  retry,
}) {
  const field = (name) => ({
    value: details[name],
    onChange: (event) => setDetails({ ...details, [name]: event.target.value }),
    disabled: busy || retry,
    required: true,
  })
  return (
    <form
      id="details"
      className="details"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) onSubmit()
      }}
    >
      <small>02 / 03 · REVIEW</small>
      <h2>Check your details</h2>
      <p>
        Seats are still open to other buyers. We’ll check availability when you
        proceed to payment.
      </p>
      <label>
        Ticket holder
        <input
          {...field('name')}
          autoComplete="name"
          maxLength={80}
          pattern=".*\S.*"
          placeholder="Full name"
        />
      </label>
      <label>
        Email address
        <input
          {...field('email')}
          autoComplete="email"
          type="email"
          maxLength={254}
          placeholder="you@example.com"
        />
      </label>
      <p>Demo only. Your details stay in this tab. No email will be sent.</p>
      {!retry && (
        <button type="button" disabled={busy} onClick={onBack}>
          ← Change seats
        </button>
      )}
    </form>
  )
}
