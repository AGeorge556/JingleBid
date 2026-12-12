# Jingle Bid: Secret Santa + live gift auction (feature list and plan)
Written Dec 12, 2026. Research sources: WishDeck comparison of Secret Santa generators, GiftList "best Secret Santa apps 2026",
Elfster gift-auction guide, whiteelephantrules.com auction rules.

## What existing tools offer (and Jingle Bid includes)
| Feature | Seen in | Jingle Bid |
|---|---|---|
| Name draw, nobody draws themselves | all | yes |
| Exclusions (one-way and two-way), warning when no valid draw exists | Elfster, GiftList, DrawNames | yes, plus forced pairs |
| Budget and currency, exchange date | all | yes |
| Invite by shared link / join code, no account | DrawNames, GiftList generator | yes, join code + QR, name + 4-digit PIN |
| Each person sees only their own match, with a reveal animation | WishDeck (scratch card) | gift-box tap reveal |
| Wishlists with links, prices, notes | all | yes |
| Reserve / "I'm getting this" hidden from the owner | WishDeck, Giftster, DrawNames | yes |
| Gift profile: sizes, colours, likes, dislikes, allergies | GiftList, Giftster | yes |
| Anonymous messages giver <-> recipient ("Santa mail") | Elfster, Sneaky Santa, GiftList | yes, two-way |
| Organizer: redraw, view/hide all matches, swap, see who has looked | Elfster, GiftList, DrawNames | yes |
| Organizer sees who has drawn and who has a wishlist | DrawNames | yes |
| Reveal "who was your Santa" on the day | GiftList | yes, as a TV reveal show |
| Gift auction with play money, gag gifts, grand prize, 2-gift cap | Elfster blog, whiteelephantrules | yes, with tokens |

## What none of them do (the Jingle Bid twists)
1. **Blind category draw**: you draw "a guy" / "a girl" (or any custom group) instead of a person. The app balances it so each group gets exactly one gift per member.
2. **Self-running TV auction**: numbered mystery lots on the TV, bids from phones, automatic "going once, going twice, going three times, SOLD" with voice and sound. Any bid resets the countdown (no sniping). No auctioneer needed.
3. **Everyone goes home with a gift**: one win per person, you can't bid on your own gift, category lock (girls bid on "for a girl" lots), and the app only lets a bid count if the rest of the room can still each get a gift. Lots nobody bids on are handed out by "Santa's choice" at the end.
4. **Tokens you can earn**: fixed starting tokens, earned tokens from party games, or both. Host awards game winners from the phone in two taps; full token history.
5. **Mystery hints**: the bringer writes up to 3 hints; they unlock one by one on the TV while the lot is open.
6. **Reveal moment**: when a lot sells, the TV shows what it is and who brought it.
7. **Leaderboard and intermissions**: token leaderboard on TV; host can pause the auction for a game and resume.
8. Built as multi-event (anyone can create an event with its own code), so it can grow into a SaaS later.

## Stack
Next.js (App Router, TypeScript), Tailwind, Postgres (Supabase or Neon via Vercel) with a local JSON-file fallback for running on a laptop.
Live updates by fast polling with server-time sync; all auction timing is decided on the server, so every screen agrees.
