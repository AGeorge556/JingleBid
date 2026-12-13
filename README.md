# Jingle Bid 🎁🔨

A private Secret Santa web app with a twist: a blind draw ("you're buying for a guy / a girl"),
one shared budget, and a live gift auction on the TV where everyone bids from their phone with
coins they earned in party games. It runs itself, so nobody has to be the auctioneer.

## Screens

| Screen | Address | Who uses it |
| --- | --- | --- |
| Home | `/` | Create an event or join one with a code |
| Player | `/e/CODE` | Everyone, on their phone |
| TV | `/e/CODE/tv` | The TV browser (or a laptop cast to the TV) |
| Host panel | `/e/CODE/admin` | The host (opened through the private host link) |

## How to run the night

**Weeks before**
1. Open the site, tap **Host a gathering**, give it a name and your name. You land in the host panel.
   Save your host link somewhere private (Start tab, "Copy host link").
2. **People**: paste the guest list (one name per line) and put each person in a group
   (Guys / Girls by default; rename or add groups any time).
3. **Settings**: set the party date, gift budget and currency.
4. **Draw**: type how many people you expect in each group (count yourself) and press **Open the draw**.
   Each guest then draws as soon as they join: "You're buying for a girl". If the list changes, correct
   the numbers there; the same tab shows whether the gifts still match the guests.
   Or wait until everyone joined and press **Draw now** to draw for all at once. Classic mode (a named
   person, with rules about who can't draw whom) and no-draw mode are also there.
5. **Start**: copy the invite message and send it to the group chat. Each person opens it, types or taps
   their name and picks a PIN, which they need to open the app again on another phone or browser.
   Five wrong PINs lock a name for 10 minutes; a personal link from **People** still works.
6. People look at the **Ideas** tab (shops in Egypt, a fixed list in `src/lib/ideas.ts`), fill their
   wishlist and register their gift in **My gift**: a secret title, up to 3 hints that unlock one by one
   on the TV, and what the wrapping looks like. The app never shows the title to anyone else, even after
   the sale: the winner finds out by unwrapping it.

**On the night**
1. Put the gifts on a table and write the lot number from the **Gifts** tab on each one.
2. Open `/e/CODE/tv` on the TV and press **Start TV mode** (turns on sound and full screen).
   The lobby shows a QR code so latecomers can join.
3. Play games. In **Coins & games** tap the winners in order and press **Award**; coins appear on
   everyone's phone instantly. Use "Give or take coins" for bonuses.
4. In **Auction** press **Start auction**. Each lot opens for 20 seconds, then the TV counts
   "going once… twice… three times… SOLD!" every 4 seconds. Any bid restarts the count.
   Each lot also has a time limit, so the whole auction takes about 45 minutes at most.
   After a sale there are 30 seconds to trade: a winner who doesn't want their gift taps **Trade it**, and
   someone without one can take it for the same coins. The winner gets the coins back and bids again.
5. The app keeps it fair by itself: one gift per person, nobody wins their own gift, only the
   matching group bids on each lot, and it blocks any bid that would leave someone without a gift.
   Lots nobody bids on are handed out at the end ("Santa's choice").
6. **Pause** any time for another game (the TV shows the leaderboard), then **Resume**.
   If something goes wrong: Undo last bid, Sell now, Skip lot, Skip trade window, or Reset auction.

Tip: do a rehearsal first. On a fresh event, the Start tab has **Add sample guests**, which adds
8 people with gifts so you can try the draw and the auction.

## Running it

```bash
npm install
npm run dev        # http://localhost:3000
```

Locally (and on a laptop at home on the same Wi-Fi) data is kept in `.data/`.
In the cloud (Vercel) it needs a Postgres database: set `DATABASE_URL` (or connect a Postgres store,
which sets `POSTGRES_URL`). The app creates its tables by itself.

Accounts (`/account`, email and password sign-up) use Neon Auth and are optional: the game itself
never asks for one. They need `NEON_AUTH_BASE_URL` (written to `.env.local` by `neon deploy`) and
`NEON_AUTH_COOKIE_SECRET` (make your own: `openssl rand -base64 32`). When hosting, set both there
too and allow the site's address with `neon neon-auth domain add https://your-site`.

```bash
npm test           # engine checks: draws, rules, 200 simulated auctions
npm run e2e -- http://localhost:3000   # full party over HTTP with 8 concurrent bidders
node --import tsx scripts/load.ts http://localhost:3000   # 35 phones and a TV; options are in the file
```

## How it works

- Next.js (App Router) with one JSON document per event, updated inside a database transaction.
- Phones and the TV poll about every second during the auction, and get the event only when it changed.
  All timing is computed on the server, so the auction moves on without a moderator, and the TV and
  phones stay in sync.
- Keys: each player has a private key (kept on their phone, or sent as a personal link by the host).
  The host has a separate host key. Gift contents, other people's draws and keys never leave the server.

See `FEATURES.md` for the feature research.
