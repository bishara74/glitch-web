# The fake ggLeap

A small server that behaves like the ggLeap public API for the endpoints GLITCH uses. The state lives in memory and holds 34 PCs, 7 PS5s, R1 on a PS4, 5 levels and 6 invented customers, one of them `glitch_test`. Fixed ids are in `seed.ts` (`fakeIds`).

```bash
pnpm fake:ggleap                        # http://localhost:4010
FAKE_GGLEAP_PORT=4020 pnpm fake:ggleap  # another port
```

Set `GGLEAP_BASE_URL=http://localhost:4010` and any text as `GGLEAP_AUTH_TOKEN`. **Never give it the real token.** On a Preview deployment, `FAKE_GGLEAP=1` serves the same fake at `/api/fake-ggleap`. Two things to know there:

- **Each server process has its own memory.** Data can differ from one request to the next, and it starts over when a process restarts.
- **The control routes are open** to anyone who can open the Preview. That is accepted: the fake holds only invented data, and the app refuses to start with `FAKE_GGLEAP=1` in production.

In a test, skip the server:

```ts
const fake = createFakeGgleap({ now: "2026-12-23T10:00:00Z" }); // the clock stands still
const response = await fake.fetch(new Request("http://fake.test/machines/get-all"));
fake.reset();
```

## What it enforces

- `POST /authorization/public-api/auth` returns a JWT that is valid for 10 minutes. Send it as `Authorization: Bearer <jwt>`. Anything else is a 401.
- 20 calls in any 60 seconds and 10,000 a day (UTC), sign-in included, and 5 sign-ins a minute. Over a limit is a 429 with `RateLimitExceeded` or `QuotaExceeded`. Refused calls count too, so a client that keeps trying stays shut out.
- A PC cannot be booked twice for overlapping times (409). Consoles can.
- `/users/create`, `/users/add-balance` and `/transactions/refund` need an `X-Correlation-Id`.
  - **Sign-up:** the same id with the same body gets the first answer and changes nothing. With another body it is a 409. This holds for a refused sign-up too: repeating it gets the same `Errors`, even if the username is free by then. Use a new id for every changed form.
  - **Top-up:** the id is ignored at the start, so a blind retry pays twice and a test can see it. `replay` below turns the sign-up rules on.
- Bookings start between now and a year from now. A sign-up needs a password of 2 characters or more, and a top-up has at most two decimals.
- A `POST` must be `application/json` (415).
- A field that is not in the spec is a 400.
- `user-details` answers 400 for an unknown `Username`, as the real ggLeap does. For an unknown `Uuid` or `Email` it is a 200 without `User`, which is a guess.

Field names come from the ggLeap spec. Error codes, error bodies and other details the spec leaves out are guesses, marked `GUESS (Sx)` in the code and in `src/server/ggleap/schemas.ts` with the spike that settles each one. Endpoints outside section 4.7 of the plan answer 404, except the six that the spikes need: `/bookings/get-booking`, `/users/delete`, `/transactions/search`, `/transactions/refund`, `/activity-logs/search` and `/leaderboards/coins`.

## Control routes

All are `POST` with a JSON body. They need no JWT and are not counted. `count` is 1 when left out. `endpoint` limits a rule to one endpoint, written without the first slash. The examples use this:

```bash
control() { curl -s -X POST "http://localhost:4010/__control/$1" -d "$2"; }
```

| Route            | What it does                                                                                                                                                                                                                                    | Example                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reset`          | Back to the starting state, limits and clock                                                                                                                                                                                                    | `control reset '{}'`                                                                                                                                |
| `clock`          | Sets (`now`) or advances (`advanceSeconds`) the time. `freeze` stops it or lets it run. While it stands still, the minute limit never empties                                                                                                   | `control clock '{"advanceSeconds":600}'`                                                                                                            |
| `latency`        | Delays answers by `ms` (up to 60,000), for the next `count` calls or until `ms` is 0. The write has already landed when the wait starts. With `"lost":true` the call never arrives: after the wait the connection is cut and nothing is changed | `control latency '{"ms":9000,"count":1}'`                                                                                                           |
| `fail`           | The next `count` calls that pass sign-in and the limits fail with `status` (400 to 599) and change nothing. With `"afterWrite":true` the write lands first and the failure comes after it                                                       | `control fail '{"status":503,"count":2}'`                                                                                                           |
| `drop-response`  | The next `count` writes that change something are applied and their answer is lost: the connection is cut. A refused write does not use one up. The mounted route also logs an error. With `endpoint`, reads can be dropped too                 | `control drop-response '{"endpoint":"bookings/create"}'`                                                                                            |
| `machine`        | Sets a PC's state, by `name` or `uuid`. `userUuid` or `hasGuest` puts someone on it; leaving both out takes them off. Customer sessions start and end with it                                                                                   | `control machine '{"name":"PC 07","state":"UserLoggedIn","hasGuest":true}'`                                                                         |
| `console`        | Sets a console's `users`, `guests` or `deleted`. What is left out stays                                                                                                                                                                         | `control console '{"name":"PS5 1","guests":["Guest 1"]}'`                                                                                           |
| `coins`          | Adds coins to a customer, by `username` or `userUuid`. A minus takes coins away                                                                                                                                                                 | `control coins '{"username":"glitch_test","amount":60}'`                                                                                            |
| `booking`        | Makes a booking as staff do in the ggLeap admin. `booking` has the fields of `/bookings/create`. `allowOverlap` books over another booking                                                                                                      | `control booking '{"booking":{"Name":"Walk-in","Start":"2026-12-24T18:00:00Z","Duration":60,"Machines":["00000000-0000-4000-8001-000000000001"]}}'` |
| `change-booking` | Changes a booking as staff do in the ggLeap admin, without any check: `start`, `minutes`, `machines`, `consoles`, `deleted`, `finished`. `dropped` takes it out of every answer                                                                 | `control change-booking '{"uuid":"…","deleted":true}'`                                                                                              |
| `list-bookings`  | Answers with every booking the fake holds, for tests                                                                                                                                                                                            | `control list-bookings '{}'`                                                                                                                        |
| `limits`         | Changes `perMinute`, `perDay` or `authPerMinute`                                                                                                                                                                                                | `control limits '{"perMinute":50,"perDay":30000}'`                                                                                                  |
| `replay`         | Sets whether a repeated `X-Correlation-Id` gets the first answer, for `users/create` and `transactions/refund` (on at the start) or `users/add-balance` (off)                                                                                   | `control replay '{"endpoint":"users/add-balance","on":true}'`                                                                                       |
| `metadata`       | Shows or hides `Metadata` in booking answers. Hidden at the start, because the spec's answer does not have it                                                                                                                                   | `control metadata '{"returned":true}'`                                                                                                              |
