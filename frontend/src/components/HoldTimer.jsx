import React from 'react'

export function HoldTimer({ seconds }) {
  const format = (value) => String(value).padStart(2, '0')
  return (
    <div className={'clock' + (seconds <= 60 ? ' urgent' : '')}>
      <article>
        <span>{seconds ? 'Time left to pay' : 'Checking expiry…'}</span>
        <strong role="timer">
          {format(Math.floor(seconds / 60))}:{format(seconds % 60)}
        </strong>
      </article>
      <progress value={seconds} max="300" aria-label="Hold time remaining" />
      {seconds > 0 && seconds <= 60 && (
        <div role="status">Less than a minute left</div>
      )}
    </div>
  )
}
