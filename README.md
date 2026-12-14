# Concert Seat Booking

## Design note

- **Wait until checkout to hold seats.** Say 100,000 people select the same seat, 10,000 review their details and 100 click **Proceed to payment**. Only those last 100 send a hold request. The other steps happen in the browser. People can take their time filling in details without blocking the seat.
- **Use a separate queue for each section.** Each queue handles requests in the order they reach that server. This is first in, first out (FIFO). Once a hold succeeds, the queue can reject other buyers already waiting for the same seat without asking the database again. Other sections can keep moving.
- **Give the buyer five minutes to pay.** If a hold starts at 12:00, the customer has until 12:05 to start payment. The queue moves on as soon as it finishes the hold request. It never waits five minutes for the buyer. Refreshing the page does not restart the timer.
- **Keep groups together.** PostgreSQL locks the section while checking and saving a booking. If one buyer gets seats 11 and 12, a request for 12 and 13 fails as a group. Seat 13 stays free. This check also works when requests come from different servers.
- **Protect seats while payment is pending.** If the buyer starts payment at 12:04:59 and it finishes at 12:05:03, the seats still belong to that buyer. If the reply gets lost, the app checks the booking again before allowing another payment attempt.
- **Plan for the opening rush.** For a 50,000-seat show, 500,000 arrivals in ten minutes means about 833 people per second on average. The app shares seat map reads and saves each result for one second. For a live sale at that size, I would add a waiting room, limit active holds per account and store queued requests so they survive a server restart.

### How much time can the queue save?

Assume one database check takes 50 milliseconds. If all 100 buyers reach the same queue together and the first hold succeeds, the server can use that result for the other 99 buyers.

| Work for the same seat | Database checks | Time spent waiting for the database |
| --- | ---: | ---: |
| Check all 100 requests one at a time | 100 | 100 × 50 ms = 5 seconds |
| Check once and reject the 99 waiting requests | 1 | 50 ms |

The 50 ms is an assumption for the calculation. It excludes network time between the browser and server and time spent running the queue. Later arrivals may need another database check.

In a test with **100 requests for one seat**, one buyer got the hold and 99 received a conflict. That run made one database call to reserve the seat. The 100,000-person flow above is a way to explain the design. The app has not been tested with that many people.

## Run the project

The app uses React, Vite, Node.js, Express and PostgreSQL. Payment is simulated. No money is charged.

1. Install Node.js 24 and use a PostgreSQL database that allows you to create schemas and functions. The project uses a secure connection to Neon.
2. Create a file named `.env` in the project root. Set `DATABASE_URL` to your PostgreSQL connection string and `JWT_SECRET` to a random value of at least 32 characters. Keep this file private.
3. Run these commands from the project root. Copy the first command's output into `JWT_SECRET`.

```sh
node -p "require('node:crypto').randomBytes(48).toString('hex')"
npm ci
```

Open two terminals in the project root.

**Terminal 1 — backend**

```sh
cd backend
npm run dev
```

**Terminal 2 — frontend**

```sh
cd frontend
npm run dev
```

Open [the booking page](http://127.0.0.1:5173). Vite sends API requests to [Express](http://127.0.0.1:3000). The backend sets up the database on startup. Nodemon restarts it when the code changes.

To serve the built frontend and API together, stop the development backend and run `npm start` from the root. Open http://127.0.0.1:3000.

## Book a ticket

1. Choose a block on the stadium map or use the buttons below it. The inner ring is lower seating and the outer ring is upper seating. Block Z is behind the stage and is closed.
2. Choose a section and select up to six seats. Each section has 100 seats. Blocks A through Y have 20 sections each, giving 50,000 seats in total.
3. Select **Review details**, enter your name and email, then select **Proceed to payment**. Sign in or create an account if asked.
4. Once the hold starts, select **Pay now** before the timer ends. The app shows a receipt when payment is confirmed.
5. Open **My tickets** to see your bookings. An expired hold shows as **Payment not completed**. A rejected seat request never creates a booking.

## Ticket prices

Prices are in rupees. The first and last seats in each row cost ₹200 less than the other seats. The server calculates the final price using the [same pricing rules](shared/venue.mjs) as the seat picker.

| Blocks | View | Lower | Upper |
| --- | --- | ---: | ---: |
| A–E, U–Y | Side | ₹2,000–₹2,200 | ₹700–₹900 |
| F–I, Q–T | Angled | ₹3,000–₹3,200 | ₹1,200–₹1,400 |
| J–P | Front | ₹4,300–₹4,500 | ₹1,700–₹1,900 |

In M2-01, seat 1 costs ₹1,700 and seat 2 costs ₹1,900. The total is ₹3,600.

## API

Anyone can view seats. Sign up or sign in with an email and password to get a JWT valid for two hours. Send it as `Authorization: Bearer <token>` for holds, payments and booking history. The server checks that the booking belongs to the signed-in account.

| Method | Route | What it does |
| --- | --- | --- |
| GET | `/api/seats?section=251` | Show seats and prices for M2-01 |
| POST | `/api/auth/register` | Create an account |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/holds` | Hold a group of seats for five minutes |
| GET | `/api/bookings` | Show the latest 50 bookings for the account |
| GET | `/api/bookings/:id` | Check the booking status and deadline |
| POST | `/api/bookings/:id/pay` | Start payment |

For a hold, send `{"section":251,"seats":[1,2]}` with a unique `Idempotency-Key` header. If the reply gets lost, send the same selection and key again. The server returns the existing booking with its original deadline. A seat conflict returns HTTP 409 and lists the seats that are unavailable.

## Tests

Run `npm test` from the root. The tests use temporary schemas in the configured PostgreSQL database. They cover competing buyers, expired holds, payment retries, account access, seat prices and the full checkout flow.

To try it yourself, sign in with different accounts in two browser windows. Choose the same seat and review the details in both. Proceed to payment in the first window, then the second. Only the first buyer should get a timer. Leave that hold unpaid for five minutes and the seat will become available again.
