import { seatPrice } from '../../../shared/venue.mjs'
import React from 'react'

export function SeatMap({ map, offline, seats, info, busy, toggle }) {
  return (
    <div className="seatPanel">
      <small>
        {info.tier} / {info.view} view
      </small>
      <h2>Section {info.label}</h2>
      <article>
        <span>
          {map
            ? '₹' + info.price.toLocaleString('en-IN') + ' standard / ₹' + seatPrice(info.section, 1).toLocaleString('en-IN') + ' edge'
            : 'Loading…'}
        </span>
        <span>
          {map &&
            map.states.filter((s) => s === 'AVAILABLE').length + ' available'}
        </span>
      </article>
      {offline && <p role="alert">Seat map offline. Reconnecting...</p>}
      <div className="stage">TOWARD STAGE</div>
      <div id="grid">
        {map?.states.map((state, i) => {
          const n = i + 1,
            chosen = seats.includes(n)
          const edge = i % 10 === 0 || i % 10 === 9
          return (
            <button
              key={n}
              title={
                'Seat ' +
                n +
                ' · ' +
                state +
                ' / INR ' +
                seatPrice(info.section, n)
              }
              aria-pressed={chosen}
              className={
                chosen
                  ? 'chosen'
                  : edge && state === 'AVAILABLE'
                    ? 'edge'
                    : state
              }
              onClick={() => toggle(n)}
              disabled={
                busy ||
                (!chosen && (state !== 'AVAILABLE' || seats.length >= 6))
              }
            >
              {n}
            </button>
          )
        })}
      </div>
      <p>
        Outlined edge seats cost less. Grey · Free &nbsp; Lime · Selected &nbsp;
        Brown · Held &nbsp; <s>Sold</s>
      </p>
    </div>
  )
}
