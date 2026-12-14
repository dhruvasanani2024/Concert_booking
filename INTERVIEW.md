# Concert booking interview guide

## A 45-second opening

“I built a concert booking service for a single performance with 50,000 seats. The interesting problem was what happens when many people see the same green seat. Selecting a seat and reviewing details are local to React. At checkout, Express checks identity and puts a hold request in a FIFO queue for that section. PostgreSQL checks the entire group in one transaction. A successful hold lasts five minutes. Starting a simulated payment in time protects the seats until its outcome is known. I tested the system with competing requests, duplicate submissions, expiry, and a dropped payment response. The current version is a working single-show prototype. I designed a separate scaling plan for the opening rush.”

## A three-minute demo

1. Open the Vite app in a normal and a private window. Use different accounts. In the stadium select M2, then section 01. M2 is the upper tier facing the stage. Z is behind the stage and disabled.
2. In both windows select the same free pair and open Review details. For seats 1 and 2 in M2-01 the expected amount is ₹1,700 + ₹1,900 = ₹3,600. Choose another available pair if already sold. Neither browser has exclusive rights yet.
3. Proceed in the first window. Show the five-minute timer and reload. The remaining time should decrease. Proceed in the second window. Point out the seat-specific message, the absence of a partial hold and the absence of any payment attempt.
4. For an optional expiry demo, leave a hold unpaid for five minutes. The seats return to the map and My tickets shows Payment not completed. A rejected attempt to obtain a hold creates no booking.
5. For the success path, reserve available seats and use Pay now. Show the pending state, the receipt, and My tickets. The simulator never moves real money. A confirmed sale persists, so do not expect to reuse that pair for the next demo.

## Trace a request through the code

| Layer | Open this file | What to explain |
| --- | --- | --- |
| Venue | [Shared rules](shared/venue.mjs) | React and Node use the same section mapping and price rules. Express recalculates totals. |
| UI | [App](frontend/src/App.jsx), [stadium](frontend/src/components/Stadium.jsx) | Selection, review, session restoration, payment and navigation. |
| Time and availability | [Countdown](frontend/src/hooks/useCountdown.js), [inventory](frontend/src/hooks/useInventory.js) | Absolute deadline, background tabs, polling and stale selections. |
| HTTP | [API client](frontend/src/api.js), [Express routes](backend/src/app.mjs) | Bearer token, request key, errors and validation. |
| Authentication | [Auth service](backend/src/services/auth.mjs) | Password hashing, token verification and authenticated account identity. |
| Contention | [Queue](backend/src/services/queue.mjs), [checkout](backend/src/services/checkout.mjs) | Per-section ordering, overlap checks and shared reads. |
| Persistence | [Store](backend/src/db/store.mjs), [SQL](backend/src/db/schema.sql) | Parameterized queries, transaction locks, active bookings and ownership. |
| Recovery | [Workers](backend/src/services/workers.mjs) | Expiry cleanup and delayed simulated payment settlement. |

### 1. How can the app represent 50,000 seats?

There are 25 bookable letters, two tiers per letter, ten sections per tier, and 100 seats per section. That gives 500 sections. The backend number is one-based. For M2-01, M has zero-based index 12, upper tier adds 10 and the first section adds 1. So 12 × 20 + 10 + 1 = 251. A seat is identified by section and seat number within this performance.

The app generates the layout. PostgreSQL stores booking records, not 50,000 rows of empty inventory. To read a section, start with 100 available seats and overlay active bookings. The UI displays a lower and upper price range per view. Columns 1 and 10 of each row receive a ₹200 reduction. The client sends seat numbers. A fabricated client total cannot change what the server stores.

### 2. When does a seat become unavailable?

The map polls while browsing. Review pauses that polling and creates no reservation. Proceed to payment requests a hold after authentication. The database commit establishes ownership. Only then is there a countdown. Pay now is a separate action that starts simulated payment.

| Event | Booking state | Can someone else claim the same seat? |
| --- | --- | --- |
| Select or review | No database row | Yes |
| Successful reservation | HELD | No, until the deadline |
| Deadline reached without checkout | Effectively EXPIRED | Yes, even before cleanup |
| Internal release test only | RELEASED | Yes |
| Checkout accepted in time | PAYMENT_PENDING | No, even beyond the original deadline |
| Successful settlement | SOLD | No |
| Internal decline test only | DECLINED | Yes |

For A requesting 11 and 12, B requesting 12 and 13, and C requesting 14 and 15, assume A wins. B conflicts on 12. Seat 13 stays free because B requested one group. C can succeed independently. Nobody is silently charged for a smaller order.

### 3. What does the FIFO actually solve?

Each section has a queue. Express authenticates and validates a request, then enqueues a function. A JavaScript Map preserves insertion order. The worker awaits one job and continues after rejection. The next turn starts as soon as the database operation finishes. The five-minute customer wait holds no database lock and occupies no queue worker.

The checkout service remembers a version number when a request arrives. When an earlier job successfully holds seats, their entries get a newer version. If those seats overlap another waiting buyer's request, the worker can return 409 without another reservation query. This shortcut only rejects. It never grants a seat. A failed first group creates no claim. Same-owner retries go to PostgreSQL so the database can replay the correct booking.

FIFO order is local to a section and a server process. Browser click time, network arrival and queue insertion can differ. Two servers can each have a first request. PostgreSQL resolves that case. A process crash loses waiting jobs, while committed bookings remain in the database.

### 4. Why does PostgreSQL prevent double booking?

Two ordinary reads can both see a free seat. A transaction alone at READ COMMITTED does not fix that race. The reserve function acquires transaction-scoped advisory locks in a fixed order.

1. Lock the account and idempotency-key combination to serialize retries.
2. Lock the section using a separate lock namespace. A section exists conceptually even if it has no booking rows to lock.
3. Read the database clock after acquiring the lock. If this key succeeded earlier, compare the section and sorted seat list. Return the original record or reject a mismatched key.
4. Check PostgreSQL array overlap against sold, pending and unexpired held bookings. Identify the conflicting seat numbers. On conflict, raise an error before inserting anything.
5. Insert one row for the group. The transaction ends and releases the locks.

This relies on all reservation writers following the locking protocol. The unique account/key constraint protects retries. It does not by itself prevent overlapping seat arrays. A future design could maintain a separate active inventory table with a unique key on performance, section and seat, plus a booking-items table for history. That would provide an additional database constraint and support finer-grained locks.

### 5. How does the timer stay correct?

PostgreSQL returns serverTime and expiresAt. React adds their difference to performance.now() to create a local deadline. Every tick recomputes the remaining seconds. Returning from a background tab cannot reset the hold. A reload reads the existing booking. Network transit can make the display slightly optimistic, so checkout checks the database clock under lock. At equality the hold has expired.

Cleanup runs every 30 seconds. The inventory and reservation queries already ignore an expired hold. Cleanup changes old booking rows conditionally, so it cannot free the next buyer's booking. Status reads check ownership and return a snapshot without taking the section write lock.

### 6. What if payment finishes late?

Suppose a hold expires at 12:05:00. At 12:04:59 the server verifies ownership and switches to PAYMENT_PENDING. At 12:05:01 another buyer asks for the seat. That request fails because pending inventory remains protected. A result arriving at 12:05:03 can safely complete the original sale.

The demo persists a simulated outcome and a due time three seconds ahead. A worker checks roughly every two seconds. A conditional update changes only pending rows. Success writes the receipt in the same update. A second worker or duplicate request cannot create a second sale. After restart the worker can find unresolved rows again.

A lost response does not prove failure. The UI checks booking status before allowing another payment action. To integrate a real provider, use a durable payment attempt and provider idempotency key, validate signed callbacks and amounts, reconcile unknown results, and release inventory only after definitive failure or void. A local SQL transaction cannot atomically commit an external bank charge. The demo does not prove real-world charge guarantees.

### 7. What does JWT protect?

Registration normalizes the email, creates a random salt and derives a password digest with scrypt. Login derives it again and compares the bytes with a timing-safe comparison. Authentication endpoints are limited to 20 requests per minute per IP per app instance.

The server signs a two-hour HS256 access token. It verifies the signature, expiration, issuer and audience before using the subject as the account ID. The browser keeps this bearer token in session storage. A signed token is readable, so it contains no password or payment data. Ownership in PostgreSQL uses a SHA-256 hash of the stable account ID. Signing in again with a new token still retrieves the same tickets.

Authentication identifies the account. Authorization checks whether this booking belongs to it. A missing or invalid token gives 401. Someone else's booking gives 404. A seat conflict gives 409. React's URL changes are for navigation. Calling the API directly still requires ownership. Logout clears the browser copy. A previously copied token could remain valid until expiry. Production hardening would include a revocation strategy, secure session handling and controls against script injection.

### 8. What happens on refresh, retries and outages?

- A hold request gets an idempotency key stored with the selection in the tab. Retry the same key and canonical seat list after an uncertain response. Reusing a successful key with different seats is rejected. A new deliberate selection receives a new key.
- The idempotency key belongs to one account. Two different buyers can use the same key without sharing a booking.
- The payment endpoint uses the booking and its state to handle repeats. It cannot restart a completed payment. A pending receipt is not proof of a sale. Show confirmation only for SOLD.
- If the payment response is lost, the UI disables competing actions and reads status. Consecutive failed reads increase the wait up to eight seconds. The next successful read restores the actual state. The simulated provider outcome remains in the database.
- If a selected seat changes during browsing, the next inventory refresh removes it from the selection. During review a stale selection is possible. The final reservation check returns the affected seat numbers.

## What the tests demonstrate

Run npm test at the root after setting the environment variables in the README. Tests use a temporary PostgreSQL schema and the configured live database. The React integration test uses JSDOM, a local HTTP server and a real database. It does not verify browser rendering, email delivery, or a real payment provider.

| Evidence | What to say in an interview |
| --- | --- |
| [100 requests for one seat](backend/test/booking.test.mjs) | One succeeded and 99 conflicted. One measured run made one reservation call. That count depends on arrival timing. |
| [Queue and cache](backend/test/checkout.test.mjs) | A failed group does not exclude the next buyer. A test with 1,000 simultaneous map readers shared one mocked read. |
| [Account and payment](backend/test/auth.test.mjs) | The API rejected invalid tokens, protected ownership, rejected backstage inventory and ignored an incorrect client price. |
| [React integration](frontend/test/stadium.integration.mjs) | The test selects M2-01, signs up, submits payment, discards the response and fails the next read. It checks that one payment request leads to a receipt and ticket history. |
| [Countdown](frontend/test/countdown.test.mjs) and [selection](frontend/test/review.test.mjs) | A restored timer survives skipped ticks. A refreshed map removes unavailable seats. A conflict lets the buyer select again. |

## Questions to rehearse

**Why PostgreSQL instead of relying entirely on the queue?** A queue is useful for controlling demand, but a second process has its own memory. Shared transactions coordinate both. PostgreSQL also preserves sales and pending outcomes across restarts.

**How expensive is the algorithm?** Let k be the requested seat count, at most six. Validation and in-memory claim checks take roughly O(k) expected work, plus O(k log k) to sort the seats. The map has 100 output entries per section. Database work depends on the matching booking rows, indexes and time waiting for locks. Avoid calling the whole booking operation O(1).

**Why use a section lock?** Groups are restricted to one section, so a single lock is simple and avoids acquiring multiple seat locks in inconsistent orders. Two independent groups in that section can still block one another briefly. If a hot section dominates, pre-create inventory rows and lock just the requested seats in sorted order, then measure contention.

**Could someone reserve everything?** The six-seat limit is per request. The current demo has no strict per-account hold quota. A production admission policy would cap active holds, enforce limits transactionally and rate-limit checkout alongside authentication.

**How would you handle 500,000 arrivals in ten minutes?** That is about 833 arrivals per second on average, before repeated reads and bursts. If all 500,000 watched the map every five seconds, the clients alone would generate about 100,000 map requests per second. Use a waiting room, cached section snapshots, incremental updates and controlled database concurrency. Partition durable work by show and section if demand justifies it. Keep ownership checks in the database. Load-test hot sections separately from uniformly distributed demand. Track p95 and p99 latency, queue depth, database lock waits, conflict rates, expiry lag and the oldest pending payment. This workload has not been demonstrated here.

**How would you support more concerts?** Add performance IDs to booking ownership, section locks, inventory, queue and cache keys. A physical seat can be sold for each separate performance. Store the price agreed at reservation and retain payment attempts separately.

**What would you change first with more time?** Start from the biggest measured risk. For a high-demand launch, test a hot section and introduce bounded admission. For real money, prioritize provider reconciliation and recovery tests. For more booking writers, add a database-enforced unique seat claim. Explain which risk each change addresses.

## Claims to avoid

- Do not claim that every client sees availability instantly. The map is a snapshot with a one-second server cache and roughly five-second client polling.
- Do not claim global first-click fairness or guaranteed exactly-once network delivery. The system orders local work and makes successful operations retryable.
- Do not say a real card was charged, an email was sent, or a full stadium launch was load-tested. The demo checks the booking logic and simulated payment state.
