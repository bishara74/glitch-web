# Run the spikes

A spike is a small script that asks the trial ggLeap account one question. There are eleven, S1 to S11. Each one shows what it will change, waits for you to type `yes`, saves the answers, and deletes what it made. Only you run them.

## Before you start (once)

1. Pick a time when nobody uses the trial PCs.
2. In the ggLeap admin, make a customer with the username `glitch_test`. Put it in a **free** user group, and have a second free group with a discount on offers (for S7).
3. Turn on one test PC and have the test console in the admin.
4. In the project folder, open `.env.local` and check that these two lines are there. The second one needs the Public API token after the `=`. Never send the token to anyone, and never paste it in a chat.

   ```
   GGLEAP_BASE_URL=https://api.ggleap.com/production
   GGLEAP_AUTH_TOKEN=
   ```

5. Open a terminal in the project folder and run `pnpm install`, then `pnpm spike list`.

## Try it without risk (optional)

This talks to the pretend ggLeap on your computer. Run `pnpm fake:ggleap` in one terminal. In a second one (PowerShell):

```powershell
$env:GGLEAP_BASE_URL="http://localhost:4010"; $env:GGLEAP_AUTH_TOKEN="dummy"
pnpm spike S1
```

The line that starts with `Target:` must say **FAKE**. The rehearsal never asks for a `yes`, because nothing real can change, and its PCs are called `PC 01`, `PC 02` and so on. Close that terminal afterwards, or your next runs go to the fake too.

## The order

For the real runs, the line that starts with `Target:` must say **the REAL ggLeap**.

| Run                | Time   | What you do                                                                                       |
| ------------------ | ------ | ------------------------------------------------------------------------------------------------- |
| `pnpm gg:contract` | 2 min  | Nothing. It only reads. Lines with DIFF are useful, not bad                                       |
| `pnpm spike S5`    | 5 min  | Compare a price with the admin, and look for a price per controller                               |
| `pnpm spike S2`    | 5 min  | Read the limits in Settings > API > API rate limits                                               |
| `pnpm spike S1`    | 4 min  | Type `yes`                                                                                        |
| `pnpm spike S8`    | 6 min  | Make a booking called STAFF TEST in the admin when asked, and delete it when asked                |
| `pnpm spike S4`    | 5 min  | Type `yes`                                                                                        |
| `pnpm spike S3`    | 14 min | Type `yes`, then wait                                                                             |
| `pnpm spike S7`    | 5 min  | Log `glitch_test` in on the test PC and look at the price                                         |
| `pnpm spike S9`    | 6 min  | Give **your own** email and phone if you want to see the messages. ggLeap may send you a real one |
| `pnpm spike S10`   | 4 min  | Adds **1 ILS** to `glitch_test` and refunds it. A second `yes` may add 1 ILS more, also refunded  |
| `pnpm spike S11`   | 45 min | Stand at the test PC and say what it shows. The PC may lock                                       |
| `pnpm spike S6`    | 60 min | Nothing. Keep the computer awake                                                                  |

If a script asks which PC or console, type its number. You can also name it: `pnpm spike S1 --pc="PC 1"` or `pnpm spike S4 --console="PS5 1"`.

**S10 and money:** nobody may add money to `glitch_test` while S10 runs or before its clean-up is finished. The script could then refund the wrong 1 ILS.

`(waiting 62 s: at most 20 calls a minute)` is normal.

Most questions want a number from a list. What you write in your own words stays in the private folder `fixtures/ggleap/raw-private` on your computer, in `notes.json`. Never type the token.

## If something goes wrong

- **To stop a script,** press Ctrl+C **once** and wait until you see a line that starts with `Saved in`, even if the prompt is already back. It cleans up first.
- **The window closed, the computer stopped, or it says NOT CLEANED UP:** run `pnpm spike cleanup`. It shows what is left and asks before it deletes. It only touches what the scripts made.
- **It says to run the clean-up in 10 minutes:** ggLeap did not answer, so a change can still arrive late. Wait, then run `pnpm spike cleanup`.
- **The clean-up shows you steps to do by hand:** do them in the ggLeap admin, come back and type `done` (not `yes`). It checks at ggLeap and asks again if something is still there. Staff may have made a top-up at the same time: refund only ours. Press Enter to keep it on the list. Bookings of ours are called `glitch-spike-...` and customers `glitch_spike_...`.
- **S8 stopped halfway:** delete the booking STAFF TEST by hand in the ggLeap admin. The scripts never delete it, because you made it.
- **"Another spike is running" but none is,** after a crash: delete the file that the message names (`running`, in `fixtures/ggleap/raw-private/state`), and only that file. Then run `pnpm spike cleanup`.
- **ggLeap refused the token:** check the token in `.env.local`.
- **STOPPED with another message:** the message says what to do. You can run the same spike again.

After S10, look once at the balance of `glitch_test` in the admin. It must be what it was before.

## When you are done

Tell the orchestrator which spikes ran. The results are in `fixtures/ggleap/S1`, `S2` and so on, one `result.json` in each. Names, phones, emails and ids are replaced there, and "see your private notes" stands where you wrote something. Tell the orchestrator what those notes say, without names. The folder `fixtures/ggleap/raw-private` holds the real answers. Git ignores it: never share it.
