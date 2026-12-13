# Jingle Bid: product spec

Version 0.2, 2026-12-12, with Andrew's first answers. Product owner: Claude. Final say: Andrew.

**Source status.** Andrew's original prompt was not available when this was written. This draft is
rebuilt from the code, `README.md` and `FEATURES.md`. Once the prompt is found it wins over this file
wherever they differ, and every difference gets a line in the decision log (section 14).

How to read it:
- **Live** = in the code today. **Fix** = exists but wrong. **New** = proposed, not built.
- **Q16** = open question 16 in section 13. Each has a default: my call until Andrew rules.

**The target:** Andrew's party on **18 December 2026**, 21 to 35 guests, all with phones, TV fed by a
laptop over HDMI, in English. Changes freeze on 16 December.

---

## 1. What it is

A Secret Santa for a group in one room, with two twists:
1. **Blind draw.** You draw "a guy" or "a girl" (any group the host defines), not a name.
2. **A live auction on the TV.** Every gift is a numbered mystery lot. Guests bid from their phones with
   coins they won in party games. The app is the auctioneer.

**Promise to the host:** you press Start and enjoy your own party.
**Promise to the guest:** you always go home with a gift, and never with the one you brought.

### What "amazing" means
Proposed pass marks, to be confirmed in Q3:

| # | Measure | Target |
|---|---|---|
| M1 | A guest goes from scanning the QR to being in the event | under 30 s, no help |
| M2 | Host taps needed during the auction, after Start | 0 |
| M3 | Guests who leave with a gift, when gifts >= guests | 100% |
| M4 | A bid shows on the TV after the tap | under 1 s at p95 |
| M5 | Auctions that freeze, lose a bid or need a reset | 0 |
| M6 | Guests who place at least one bid | 90% or more |

## 2. Who uses it

| Role | Device | Needs | Gets in with |
|---|---|---|---|
| Host | phone, sometimes a laptop | set up in minutes, rescue anything, also play | private host link |
| Guest | own phone, mixed ages and skill | join fast, know what to do now, never feel lost | event code + name + PIN, or a personal link |
| TV | TV browser or a cast laptop | readable across the room, runs alone | event code |

## 3. Principles

When two ideas conflict, the higher one wins.
1. **The night must not break.** Reliability beats features.
2. **Secrets stay secret.** Draws, gift titles and reservations never reach a screen that shouldn't show them.
3. **The room is the product.** Phones are remote controls. Eyes belong on the TV and on each other.
4. **Nobody goes home empty-handed.**
5. **No accounts for guests.** A name and a PIN is the most we ask.
6. **One obvious next action** on every screen.

## 4. The journey

| Stage | Host | Guest | TV |
|---|---|---|---|
| Weeks before | creates the event, adds people, groups, date, budget; shares the invite | joins, picks a PIN, fills a wishlist | - |
| Draw | adds rules, draws | unwraps the draw | - |
| Before the night | chases missing gifts | buys, then registers the gift with hints and wrapping | - |
| Arrival | numbers the gifts, opens the TV | latecomers scan the QR | lobby with QR |
| Games | awards coins | watches the balance grow | leaderboard |
| Auction | presses Start; may pause | bids | runs every lot |
| Finale | - | sees what they won and from whom | Santa's choice, wrap-up |
| After | - | - | - |

## 5. Functional requirements

### 5.1 Event
| ID | Requirement | Status |
|---|---|---|
| E1 | Create an event with a host name and an event name, no account | Live |
| E2 | 6-character join code without look-alike characters (0/O, 1/I) | Live |
| E3 | Separate secret keys for the host and for each guest | Live |
| E4 | Set budget, currency and party date | Live (until 2026-12-13 a new event ignored the date) |
| E5 | The host can recover a lost host link | New (Q16) |
| E6 | Delete an event and everything in it | New (Q18) |
| E7 | Rehearsal with sample guests and gifts | Live |
| E8 | Remove the rehearsal data in one tap | New |

### 5.2 People and groups
| ID | Requirement | Status |
|---|---|---|
| P1 | Join with code, name and a 4 to 8 digit PIN | Live |
| P2 | Host adds names in bulk; the first person to open a name claims it | Live |
| P3 | Two groups by default (Guys, Girls); the host can rename, add and remove | Live |
| P4 | Limit PIN guesses: five misses lock a name for 10 minutes | Live |
| P5 | Someone who joins after a group draw draws their own label | Live |
| P6 | Host resets a PIN and sends a personal link | Live |

### 5.3 Draw
| ID | Requirement | Status |
|---|---|---|
| R1 | Group draw: each group receives exactly as many gifts as it has members | Live |
| R2 | Person draw: classic, nobody draws themselves | Live |
| R3 | No-draw mode | Live |
| R4 | Rules: exclusions (one-way, two-way) and forced pairs, checked before drawing | Live |
| R5 | Host can clear, redraw and swap before the auction starts | Live |
| R6 | Draws are hidden from the host by default | Live (limit: D6) |
| R8 | Self-draw: the host opens the draw with the expected numbers, and each guest draws on joining | Live |
| R7 | TV reveal show for person draws: who was whose Santa | Live |

**The label rule (Andrew, 2026-12-12).** Before the party everyone is given a label: buy a gift for a boy,
or for a girl. The labels match the guest list exactly. With 15 girls and 14 boys, the 29 people share
15 "for a girl" and 14 "for a boy" labels. This is the group draw, and R1 already does it.

**Changes after the draw.** Nobody's label is redrawn. A late joiner gets the label that
keeps the counts closest. When someone cancels, the host sees which side is now short.

In a group draw a guest may draw their own group, except when they are its only member.
Exclusions affect person draws only.

### 5.4 Wishlists and Santa mail
| ID | Requirement | Status |
|---|---|---|
| W1 | Wishes with title, link, price and note, up to 30 | Live |
| W2 | Likes, dislikes, sizes, colours, allergies | Live |
| W3 | Reserve a wish without its owner knowing | Live |
| W5 | Gift ideas for a guy or a girl, with links to shops in Egypt | Live |
| W4 | Anonymous two-way messages, person draw only | Live |

### 5.5 Gifts
| ID | Requirement | Status |
|---|---|---|
| G1 | Register a secret title, description, wrapping, up to 3 hints, gag flag | Live |
| G2 | One gift per guest, so gifts match labels. The host can add a spare one for someone | Live |
| G3 | Stable lot numbers to write on the real gifts | Live |
| G4 | Host registers a gift for someone else | Live |
| G5 | Warn before Start, with names, when someone would go home without a gift | Live |

### 5.6 Coins and games
| ID | Requirement | Status |
|---|---|---|
| C1 | Starting coins, earned coins, or both | Live |
| C2 | Award game places with preset prizes | Live |
| C3 | Give or take coins by hand, with a reason | Live |
| C4 | Full history per guest | Live |
| C5 | Undo a wrong award in one tap | New |

### 5.7 Auction
| ID | Requirement | Status |
|---|---|---|
| A1 | Lots open by themselves in the host's order, or random | Live |
| A2 | "Going once, twice, three times, sold" with voice and sound | Live |
| A3 | Any bid restarts the count | Live |
| A4 | One win per person; no bidding on your own gift; group lock | Live |
| A5 | A bid that would leave someone giftless is refused | Live |
| A6 | Unsold lots are handed out fairly at the end | Live |
| A7 | Host can pause, resume, undo a bid, sell now, skip, reset | Live |
| A8 | Hints unlock over time; the bringer appears when sold. What the gift is stays secret until it is unwrapped | Live |
| A9 | Bids are timed in the order they are accepted | Live |
| A10 | The whole auction fits in about 45 minutes, through a time limit per lot | Live |
| A11 | Trade window: after a sale, a winner can give up their gift to someone who has none | Live |

**Exact rules**

Defaults: 100 starting coins, opening window 20 s, step 4 s, first bid 5, raise at least 5,
sold screen 10 s, a new hint every 8 s.
- With no bid, a lot closes `opening + 3 steps` after it opens (32 s).
- After a bid, it closes 4 steps later (16 s) unless someone bids again.
- The highest bidder can't outbid themselves.
- Coins are charged only when the lot is won.
- At the end, leftover gifts are matched so the most people possible get one, at price 0.
- The server owns the clock. Screens only draw it.
- Limit per lot = 45 minutes / number of lots, minus the sold screen and the trade window. With 17 gifts that
  is about 119 s, with 29 about 53 s, with 35 about 37 s. The TV and phones show the last 30 s (the last third, when
  lots are short), and the top bid wins when it runs out. Pauses don't count. A limit is never shorter than a lot without bids, so more than 37 lots
  take longer than 45 minutes.

**Trading (Andrew, 2026-12-13).** Gifts are bought blind, so a winner who doesn't like theirs can trade it:
- After the sold screen, a 30 s window opens. Any gift won so far can be offered, not only the last one.
- The offer shows on the TV and the phones. The first person to tap "Take it" gets it.
- The taker must have no gift yet, be in the gift's group, not have brought it, and have the coins.
- The taker pays what the owner paid. The owner gets those coins back and bids again in later lots.
- A trade is refused when the owner could no longer win another gift, or someone else would lose their chance of
  one. When no trade is possible at the sale, no window opens.
- The host can skip the window, pause and resume. A pause freezes the window.
- Trading needs "one gift per person". The app still never says what a gift is.

### 5.8 TV
| ID | Requirement | Status |
|---|---|---|
| T1 | Scenes: lobby, auction, leaderboard, reveal, wishes | Live |
| T2 | One tap turns on sound and full screen | Live |
| T3 | Readable from 4 m on a 720p TV browser | To test |
| T4 | Recovers by itself after a Wi-Fi drop, with a visible notice | To test |
| T5 | The screen stays awake | To test |

### 5.9 Accounts
Email sign-up exists at `/account`. It is linked to nothing: no events, no keys, no sign-in or
sign-out. It gets no work before the party. Q16 decides its future.

## 6. Who may see what

| Data | Guest | Owner of the data | Host | TV / anyone with the code |
|---|---|---|---|---|
| A guest's draw | no | yes | only if the host turns it on | no, until the reveal show |
| What a gift is (title, description), even after the sale | no | yes | no by default | no |
| A gift's hints, on the open lot | unlocked ones | yes | unlocked ones | unlocked ones |
| Who brought a gift, before sale | no | yes | no by default | no |
| Wishlist | if public | yes | if public | if public |
| "This wish is reserved" | yes, not by whom | **never** | yes, except on their own wishes | no |
| Coin balance | yes | yes | yes | yes |
| Host key | no | - | yes | no |
| Guest keys | no | own | yes, to send personal links | no |

## 7. Quality bar

- **Load:** 35 phones, 1 TV and 1 host for 4 hours.
- **Speed:** M4. Keep the app servers and database in the same part of the world.
- **Cost:** a full party must fit the hosting plan with room to spare (D7).
- **Accessibility:** WCAG AA contrast, visible focus, touch targets 44 px, reduced motion respected
  (nothing handles reduced motion today).
- **Phones:** 360 px wide and up, current iOS Safari and Android Chrome.
- **Language:** English only today. Andrew's ruling: English only.
- **Privacy:** no tracking, pages not indexed, data kept only as long as needed (Q18).

## 8. Known problems

D1 to D5 were reproduced against the engine on 2026-12-12, fixed on 2026-12-13, and have checks in `scripts/sim.ts`.

D7 was fixed on 2026-12-13. Measured with `scripts/load.ts`: 35 phones, the host and a TV, a 90 KB event, local Postgres.

| | Before, 1 server | After, 1 server | After, 3 servers |
|---|---|---|---|
| Database sends, before the auction | 3,741 MB/h | 4 MB/h | 7 MB/h |
| Database sends, during the auction | 13,640 MB/h | 48 MB/h | 411 MB/h |
| App sends to screens, during the auction, uncompressed | 6,205 MB/h | not measured | 2,966 MB/h |

The old code would have used the whole 5 GB month in about 22 minutes of auction. The new code needs about
0.35 GB for a night with a 45-minute auction, on 3 servers. Every extra server adds one read per change.

Speed on real Vercel servers, 13 December, from a PC in Egypt: 35 phones, the host and a TV for 5 minutes of auction, 148 bids.
Nothing failed. From the moment the server accepted a bid, it showed on the TV in 0.77 s at p95. Before the bid check was
shared between screens and the TV polled twice as often, it took 1.73 s (on a busier PC). M4 counts from the tap, which
adds the trip to the server: a bid was answered in 0.43 s at p95. So M4 is close to its 1 s target, not proven.
Three such runs together, with their setup, made the development database send 77 MB.

A full auction, 13 December, on 3 local servers: 35 phones, 35 lots and 869 bids took 39.6 minutes. Everyone got a gift,
nothing failed, and the database sent 239 MB. That was before trading. The same test with trading took 43.9 minutes:
563 bids, 184 trades, everyone got one gift, nothing failed, and the database sent 291 MB.

| ID | Problem | Effect | Priority | Planned fix |
|---|---|---|---|---|
| D6 | The host can open any guest's personal link, so "hidden from host" rests on trust | Weakens the secret | P2 | Say so in the app |
| D9 | Tests don't run automatically on a pull request | A break can reach production | P1 | Run build, lint and engine tests on every PR |

D10, the TV's final list showing only 12 gifts, was fixed on 2026-12-13. Up to 35 fit in full screen, checked at 720p, 768p and 1080p. In a browser window that is not full screen, the last row can be cut off.

## 9. How it is built

- Next.js on Vercel. One JSON document per event in Postgres, changed inside a locked transaction.
- Pure rules in `src/lib/game.ts`; writes in `actions.ts`; what each role sees in `view.ts`.
- During the auction the TV polls every 0.4 s and phones every 0.8 s. Otherwise it's 0.8 s and 4 s.
- Each server keeps the last version of an event. The database sends the event only when it changed, and a
  screen that is up to date gets a short "unchanged" answer.
- Who is online lives in its own table (`jb_seen`), so an open screen doesn't count as a change to the event.
- A JSON-file store runs the same app from a laptop with no database.
- Live data is in Neon project `neon-green-garden`; local development uses a separate one.

**Kept on purpose:** one document per event. It makes every bid atomic and is plenty for one room.
**Not planned:** WebSockets, until polling by version is measured and found too slow.

## 10. Testing

| Level | What | Today |
|---|---|---|
| Engine | draws, rules, 200 simulated auctions | `npm test` |
| Party | 8 bidders over HTTP, start to finish | `npm run e2e` |
| Secrets | one check per "no" in section 6 | `npm test` |
| Load | 35 phones for a full auction, with transfer measured | `scripts/load.ts` |
| Screens | host, guest and TV in a real browser | missing |
| Dress rehearsal | the real TV, the real Wi-Fi, 3 or more phones | before the party |

## 11. Roadmap

| Release | Goal | Contents |
|---|---|---|
| **R1 Safe night, by 16 December** | Nothing goes wrong on the 18th | D4, D5, D7, D8, A10, one gift per guest, secrets and load tests, rehearsal |
| **R2 For everyone, after the party** | Any host can use it | D9, accounts (Q16), delete and retention (Q18), what the party taught us |

| Day | Work |
|---|---|
| 13 Dec | Self-draw, gift ideas, D1 reservations, D2 PIN limit, D3 late joiners |
| 14 Dec | D7 data use, D5 bid timing, D4 gift-count warning |
| 15 Dec | A10 time limit, secrets test, load test with 35 phones; decide Neon or Supabase |
| 16 Dec | Freeze, then a rehearsal on the real laptop and TV |
| 17 Dec | Fixes for rehearsal failures only; prepare the laptop-only backup |
| 18 Dec | Party |

## 12. Out of scope, unless Andrew says otherwise

Real money or betting of any kind, shipping gifts, remote parties over video, native app-store apps,
public event listings, and bidding for guests without a phone.
Andrew also turned down, for now: gift photos, a bigger sold moment, end awards, a recap page, trivia inside
the app, and Arabic.

## 13. Open questions

None of these blocks R1. The default is what I build if there is no answer.

- **Q28.** The original prompt: can you paste it? *Default: this spec stands.*
- **Q1.** What time does the party start, and is there an event with real guests on the live site already? *Default: evening; I treat every live event as real and don't touch it.*
- **Q3.** What would make you call the night a success? *Default: the targets in section 1.*
- **Q24.** Is the venue Wi-Fi good enough for 35 phones, or will people use mobile data? *Default: assume a mix.*
- **Q9.** One gift each? *Default: yes, because the labels are one per person.*
- **Q20.** Do people bid only on gifts for their own side (girls on "for a girl")? *Default: yes, as today.*
- **Q23.** Are gag gifts welcome, and is the winner warned? *Default: yes. The app doesn't warn anyone: the winner finds out by unwrapping it.*
- **Q6.** Keep the dark green, gold and red look? *Default: keep.*
- **Q16.** What are accounts for? *Default: hosts only, to find and recover their events. Guests never need one.*
- **Q17.** A custom domain, or stay on `jingle-bid.vercel.app`? *Default: stay.*
- **Q18.** How long is data kept? *Default: deleted 90 days after the party.*
- **Q26.** Should the code stay public on GitHub? *Default: yes.*

## 14. Decision log

| Date | Decision | By |
|---|---|---|
| 2026-12-12 | Claude owns the product and the code | Andrew |
| 2026-12-12 | Vercel keeps its own Neon project; local development stays separate | Claude's recommendation; Andrew approved trusting the live address there |
| 2026-12-12 | Party on 18 December, 21 to 35 guests, everyone has a phone | Andrew |
| 2026-12-12 | Andrew's party first, then open to others | Andrew |
| 2026-12-12 | English only | Andrew |
| 2026-12-12 | Boy/girl labels, with counts equal to the guest list | Andrew |
| 2026-12-12 | Late changes are fixed without a redraw | Andrew |
| 2026-12-12 | The auction lasts about 45 minutes | Andrew |
| 2026-12-12 | TV shown from a laptop by HDMI | Andrew |
| 2026-12-12 | Try the free plan first; if it isn't enough, Andrew opens a Supabase account | Andrew |
| 2026-12-12 | 100 coins each plus game winnings; games are played in person | Andrew |
| 2026-12-12 | Tone: warm game-show host | Andrew |
| 2026-12-12 | Andrew hosts and plays, so titles and labels stay hidden from the host in the app | Andrew |
| 2026-12-12 | None of the offered extras | Andrew |
| 2026-12-12 | Asked how much Claude may do alone: "Every single thing". Read as: build, merge and deploy work in this spec. Spending and deleting real data still get asked | Andrew's words, Claude's reading |
| 2026-12-13 | Guests add themselves and draw their own label, so they can start shopping at once | Andrew |
| 2026-12-13 | Budget 500 EGP; 7 boys and 10 girls so far, and more can join | Andrew |
| 2026-12-13 | New guests must pick a PIN | Claude |
| 2026-12-13 | Stay on Neon. The night needs under 1 GB of its 5 GB a month, and Supabase's free plan also stops at 5 GB | Claude |
| 2026-12-13 | After the bidding, don't say what the gift is | Andrew |
| 2026-12-13 | Add a trade window after each sale, inside the 45 minutes | Andrew |
| 2026-12-13 | Read as: no screen shows it, including the winner's phone, the final list and the host page. Who brought it still appears | Claude |
