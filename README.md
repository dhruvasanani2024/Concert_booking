# Concert Booking

React seat picker, Express 5 API, Node.js FIFO worker and PostgreSQL reservations for one performance. Orbit Stadium is a fictional venue. Click the diagram or use the buttons below it. A1 is lower and A2 is upper, each with sections 01-10. Payment is simulated.

## Venue and prices

Blocks A through Y have 20 sections each and 100 seats per section, giving 50,000 seats. Z is the closed backstage area and has no inventory. The first ten sections are lower and the next ten are upper. The two edge seats of every ten-seat row cost INR 200 less. The server calculates the total from [the shared price rules](shared/venue.mjs).

| Blocks | View | Lower (INR) | Upper (INR) |
| --- | --- | ---: | ---: |
| A-E, U-Y | Side | 2,200 | 900 |
| F-I, Q-T | Angled | 3,200 | 1,400 |
| J-P | Front | 4,500 | 1,900 |

Try M2-01 seats 1 and 2. The total is INR 3,600. Review the details, proceed and create an account. A successful hold starts the five-minute timer. Pay with the simulator and open My tickets to recover the receipt.

## Run locally

Use Node 24 and a PostgreSQL database with permission to create schemas and functions. Copy .env.example to .env and set DATABASE_URL to your PostgreSQL URL. The client uses verified TLS for Neon. Keep .env private. Set JWT_SECRET to a persistent random value, at least 32 characters long. You can generate one with `node -p "require('node:crypto').randomBytes(48).toString('hex')"`. Restart Express after changing it.

```sh
npm ci
```

For development, run these commands in separate terminals starting at the repository root.

```sh
cd backend
npm run dev
```

```sh
cd frontend
npm run dev
```

Open http://127.0.0.1:5173 for React with Vite. Requests under /api go to Express on port 3000. The backend entry point is [server.mjs](backend/server.mjs). Nodemon restarts Express on backend and shared source changes. In development port 3000 returns API information at the root. React runs on 5173.

For a single server running the production build, stop the development backend first and run this from the repository root.

```sh
npm start
```

Open http://127.0.0.1:3000. Startup builds the React bundle and initializes concert_demo in PostgreSQL. Restart after editing source. Run npm test to exercise the API and database in temporary concert_test_* schemas. Tests use live database connections and remove their schemas on close.

Sign in with separate accounts in a normal and private window. Try selecting the same seat. Open Review details in both windows and enter demo details. Proceed to payment in one, then try the other. Only one can succeed. Refresh the winning page to recover the countdown. Release, simulate a decline, or pay to see the outcome. Sold inventory persists across restarts.

## Checkout routes

- **/** shows the public seating guide and section picker. **/details** requires a local selection. Reloading without a selection returns to the map.
- **/login** handles registration and sign-in. **/tickets** opens account history after authentication.
- **/payment/:id** requires a server-verified hold or pending payment. **/booking/:id** shows the final result. The server checks ownership and state even for a direct link.
- Expired holds and simulated declines show as payment not completed. Manual releases and rejected attempts are excluded. No ticket is issued for an incomplete payment.

## API

GET /api/seats?section=1 returns the standard price in rupees, block, tier and seat states. Index 0 is seat 1. The section ID is the zero-based letter index times 20 plus the section number. M2-01 is 251.

POST /api/auth/register or /api/auth/login with JSON email and password (8-128 characters). The server uses salted scrypt hashes and rate limits authentication. Send the returned two-hour JWT as an Authorization Bearer token on all routes below. The browser stores it in session storage. Sign-out clears local credentials. No email delivery, password recovery or token revocation service is configured. Old anonymous reservations cannot be associated with new accounts.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | /api/bookings | Latest 50 active holds, pending payments, confirmed tickets and incomplete payments for this account. |
| POST | /api/holds | JSON body `{"section":1,"seats":[4,5]}` and Idempotency-Key header. Choose 1–6 distinct seats. |
| GET | /api/bookings/:id | Read status, total and server time. Timestamps are Unix milliseconds. |
| POST | /api/bookings/:id/pay | Start simulated payment. Poll booking status for the receipt. |
| POST | /api/bookings/:id/decline | Start a simulated decline. Inventory returns on settlement. |
| POST | /api/bookings/:id/release | Give up an unpaid hold. |

Retry a lost hold response with the same token, key and selection. A successful hold keeps its original deadline. Repeating payment returns the same receipt. Conflicts return 409, invalid selections 400, missing credentials 401, unknown or unowned bookings 404 and queue overflow 503.

## Learn the system by tracing one purchase

The repository uses npm workspaces. The root owns the lockfile and starts both parts. Each workspace declares its own dependencies. Run npm run build to bundle React separately. Express serves frontend/dist and the API on one origin.

1. **Selection and state**. Start at [SeatMap](frontend/src/components/SeatMap.jsx). Clicking 11 and 12 changes local selection. A second browser can still choose them. [App](frontend/src/App.jsx) sends one request through [api.js](frontend/src/api.js) only when you press Proceed to payment on the [review screen](frontend/src/components/Details.jsx). The name and email are locally validated for the demo and stay in this tab. The server receives only the section, seats and retry key. Reviewing pauses seat polling. No hold or timer exists until the server confirms availability.
2. **FIFO**. [Express](backend/src/app.mjs) sends that request to its section's [queue](backend/src/services/queue.mjs). A Map preserves insertion order. Each worker awaits one job before taking the next. Different sections can progress concurrently. Up to 1,000 jobs can wait per section. [SectionCheckout](backend/src/services/checkout.mjs) records each request's arrival version. A confirmed hold advances the version for its seats. Already waiting buyers with overlapping selections get HTTP 409 on their turn without another write attempt. A failed group creates no exclusion. Same-owner retries and new arrivals go to PostgreSQL. The shared public map combines simultaneous reads per section and caches them for one second. Holds and checkout actions invalidate that snapshot. The queue never waits five minutes for a customer to pay.
3. **Transactions**. [The database adapter](backend/src/db/store.mjs) validates the selection, calculates the total and calls reserve in [schema.sql](backend/src/db/schema.sql). PostgreSQL advisory locks serialize retries by key and writers by section. Under READ COMMITTED, the overlap check runs after locking. An array containing 12 and 13 conflicts with an active claim on 12, leaving 13 free. All booking writers must use these functions.
4. **Time**. PostgreSQL returns expiresAt and serverTime in milliseconds. [The countdown](frontend/src/hooks/useCountdown.js) uses their difference and a monotonic browser clock. [HoldTimer](frontend/src/components/HoldTimer.jsx) displays the remaining time. Try reloading after 30 seconds. The deadline stays fixed. The display can lag by network transit time. PostgreSQL decides whether checkout started in time, even if the browser clock is wrong or cleanup is late.
5. **Payment**. Checkout bypasses the hold queue and rechecks ownership and expiry under the section lock. A valid request stores PAYMENT_PENDING and a simulated result due three seconds later. [Workers](backend/src/services/workers.mjs) check pending results every two seconds and expired holds every 30 seconds. Pending seats remain protected through a restart. Settlement changes only pending rows, so duplicate workers cannot issue two receipts. There is no external payment processor.
6. **Failure cases**. Read [the tests](backend/test/booking.test.mjs). In the delayed-payment case, a five-second hold becomes pending, its deadline passes and cleanup runs. A second buyer still loses. The original buyer gets one sale when processing resumes. Run just this case from the root with `node --env-file=.env --test --test-name-pattern="pending payment survives" backend/test/booking.test.mjs`.

```mermaid
stateDiagram-v2
    [*] --> SELECTED
    SELECTED --> REVIEW: Local details
    REVIEW --> SELECTED: Conflict or edit
    REVIEW --> HELD: Proceed and acquire all seats
    HELD --> EXPIRED: Deadline reached
    HELD --> RELEASED: Owner cancels
    HELD --> PAYMENT_PENDING: Start checkout before expiry
    PAYMENT_PENDING --> SOLD: Approved
    PAYMENT_PENDING --> DECLINED: Rejected
```

Expired, released and declined bookings remain in history. Their seats can be held again. The local queues lose unprocessed jobs on restart. Retry uncertain requests with the original key. FIFO order applies within one section on one server. PostgreSQL protects cross-server ownership. A hot section still serializes all its hold requests.

## Design note for 500,000 arrivals in ten minutes

- Plan for roughly 833 arrivals per second on average, with higher bursts. Admit users through a waiting room and limit active holds per authenticated account.
- Cache section snapshots and push updates to active viewers. Always recheck ownership in PostgreSQL.
- Replace local FIFOs with durable queues partitioned by show and section. Process unrelated sections concurrently and retry lost jobs with stable keys.
- Retain transactional checks and add a unique claim per show and seat if other services need to write inventory. Monitor lock waits, conflicts and queue age.
- Index deadlines and expire holds in batches. Check the database deadline on each checkout even if workers lag.
- For real payments, retain the pending state, authorize and capture with provider idempotency keys, verify callbacks and reconcile uncertain outcomes before releasing seats.

For example, if 10,000 people select, 1,000 review and 100 proceed, only 100 submit hold requests. These are illustrative conversion counts, not admission limits. One run with 100 distinct buyers racing for the same seat on one server produced one PostgreSQL reservation call, one winner and 99 conflicts. The number of calls depends on arrival timing and server count. Availability reads and worker queries are separate. The full arrival target remains untested.
