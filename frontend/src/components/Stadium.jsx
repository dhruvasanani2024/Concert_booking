import React from 'react'
import { blocks, views, sectionInfo, edgePrice } from '../../../shared/venue.mjs'

function priceRange(base) {
  return [edgePrice(base), base].map(price => '₹' + price.toLocaleString('en-IN')).join('–')
}

const point = (angle, r) => {
  const a = (angle * Math.PI) / 180
  return [380 + 350 * r * Math.sin(a), 249 - 220 * r * Math.cos(a)]
}

function wedge(start, end, inner, outer) {
  return (
    'M' +
    point(start, outer) +
    ' A' +
    350 * outer +
    ' ' +
    220 * outer +
    ' 0 0 1 ' +
    point(end, outer) +
    ' L' +
    point(end, inner) +
    ' A' +
    350 * inner +
    ' ' +
    220 * inner +
    ' 0 0 0 ' +
    point(start, inner) +
    ' Z'
  )
}

function Bowl({ info, choose, busy }) {
  return (
    <svg
      className="bowl"
      viewBox="0 0 760 500"
      role="group"
      aria-label={
        'Choose a seating tier. Stage at top, Z closed. Selected block ' +
        info.block +
        ', ' +
        info.tier +
        ' tier.'
      }
    >
      <defs>
        <pattern
          id="hatch"
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <rect width="3" height="9" fill="#484951" />
        </pattern>
        <radialGradient id="field">
          <stop stopColor="#343442" />
          <stop offset="1" stopColor="#191920" />
        </radialGradient>
        <linearGradient id="beam" x2="0" y2="1">
          <stop stopColor="#dfefb1" stopOpacity=".24" />
          <stop offset="1" stopColor="#dfefb1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse
        cx="380"
        cy="254"
        rx="360"
        ry="230"
        fill="#08080d"
        stroke="#484852"
        strokeWidth="3"
      />
      <ellipse cx="380" cy="249" rx="350" ry="220" fill="url(#field)" />
      <path d={wedge(-42, 42, 0.545, 1)} fill="url(#hatch)" stroke="#464652" />
      <rect x="283" y="58" width="194" height="32" rx="16" fill="#1f1f26" />
      <text x="380" y="80" fill="#cccbd6" fontSize="17">
        Z · BACKSTAGE
      </text>
      {blocks.map((letter, i) => {
        const start = 43 + i * 10.96,
          end = start + 10.96
        const color = sectionInfo(i * 20 + 1).color
        const chosen = letter === info.block

        return (
          <g key={letter}>
            {[
              [0.54, 0.744, 'Lower'],
              [0.763, 1, 'Upper'],
            ].map(([inner, outer, tier]) => {
              const active = chosen && tier === info.tier
              const lower = tier === 'Lower'
              const code = letter + (lower ? '1' : '2')
              const [x,y] = point((start+end)/2,(inner+outer)/2)
              const open = ()=>choose(active ? info.section : i*20+(lower?1:11))
              return (
                <g key={tier} className="zone" role="button" tabIndex={busy?-1:0}
                  aria-pressed={active} aria-label={code+' '+tier}
                  onClick={open} onKeyDown={e=>{
                    if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}
                  }}>
                  <path
                    d={wedge(start + 0.32, end - 0.32, inner, outer)}
                    fill={active ? '#d4fb78' : color}
                    fillOpacity={active ? 1 : tier === 'Lower' ? 0.92 : 0.64}
                    stroke={active ? 'white' : '#121219'}
                    strokeWidth={active ? 2.5 : 1}
                  />
                  {[1, 2, 3, 4].map((n) => {
                    const r = inner + ((outer - inner) * n) / 5
                    return (
                      <path
                        key={n}
                        d={wedge(start + 0.45, end - 0.45, r, r + 0.005)}
                        fill="#18181b"
                        opacity=".28"
                      />
                    )
                  })}
                  <rect x={x-17} y={y-11} width="34" height="22" rx="7" fill={active?'#d4fb78':'#14141e'}/>
                  <text x={x} y={y+5.5} fontSize="16" fill={active?'#111':'white'}>{code}</text>
                </g>
              )
            })}
          </g>
        )
      })}
      <path d="M285 164 L475 164 L553 300 L207 300Z" fill="url(#beam)" />
      <path
        d="M266 111 H494 V166 H394 V210 H366 V166 H266Z"
        fill="#15151c"
        stroke="#e8e8f5"
        strokeWidth="2"
      />
      <text x="380" y="147" fill="white" letterSpacing="7" fontSize="22">
        STAGE
      </text>
      <text x="380" y="260" fill="#d4fb78" fontSize="34">
        Block {info.zone}
      </text>
      <text x="380" y="290" fill="#e5e5eb" fontSize="19">
        {info.tier} · {info.view} view
      </text>
      <text x="380" y="330" fill="#aaaab8" fontSize="15" letterSpacing="3">
        ARENA FLOOR
      </text>
    </svg>
  )
}

export function Stadium({ section, onSelect, busy }) {
  const info = sectionInfo(section)
  const base = section - info.number
  function choose(id){
    if(busy)return
    onSelect(id)
    document.querySelector('.sections')?.scrollIntoView?.({behavior:'smooth',block:'start'})
  }
  return (
    <div className="venue">
      <div className="overview">
        <Bowl info={info} choose={choose} busy={busy} />
        <div className="guide">
          <small>VENUE GUIDE</small>
          <h2>Orbit Stadium</h2>
          <p>
            Select a block on the map or below. The inner ring (1) is lower seating. The outer ring (2) is upper seating.
          </p>
          <table>
            <thead>
              <tr>
                <th>View</th>
                <th>Lower</th>
                <th>Upper</th>
              </tr>
            </thead>
            <tbody>
              {views.map((v) => (
                <tr key={v.name}>
                  <td>
                    <i style={{ background: v.color }} />
                    {v.name}
                  </td>
                  <td>{priceRange(v.lower)}</td>
                  <td>{priceRange(v.upper)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Prices run from edge to standard seats. Block Z is closed behind the stage.</p>
        </div>
      </div>
      <fieldset disabled={busy}>
        <legend>Choose your block</legend>
        <div className="blocks">
          {blocks.map((letter, i) => (
            <button
              key={letter}
              aria-pressed={letter === info.block}
              style={{ '--view': sectionInfo(i * 20 + 1).color }}
              onClick={() => onSelect(i * 20 + info.number)}
            >
              {letter}
            </button>
          ))}
          <button disabled title="Backstage · Closed">
            Z
          </button>
        </div>
      </fieldset>
      <fieldset className="sections" disabled={busy}>
        <legend>Choose a section in block {info.block}</legend>
        {['Lower', 'Upper'].map((tier, j) => (
          <div className="tier" key={tier}>
            <strong>{info.block}{j+1}<br/>{tier}</strong>
            <div>
              {Array.from({ length: 10 }, (_, i) => {
                const id = base + j * 10 + i + 1
                return (
                  <button
                    key={id}
                    aria-pressed={section === id}
                    onClick={() => onSelect(id)}
                  >
                    {sectionInfo(id).label.split('-')[1]}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </fieldset>
    </div>
  )
}
