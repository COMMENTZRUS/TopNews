# Hacker News parity — all 24 TopNews instances

**Goal:** Every category instance behaves like its own HN site: same **features** and **information architecture** as classic Hacker News, with **one intentional difference** — **shared Privy login** (and the existing `localStorage` username handoff) instead of per-site HN cookies.

**Canonical list:** `src/lib/categoryInstances.ts` → `CATEGORY_INSTANCES` (8 legacy path prefixes + 16 hub prefixes).  
**Shared shell:** `src/pages/CategoryInstancePage.tsx` (`SUBNAV`: main + `new` | `comments` | `ask` | `show` | `jobs` | `submit`).

---

## 0. Intentional product difference (not a bug)

- [ ] **Auth:** Privy “Connect” / login; username stored for API calls (e.g. `localStorage`). Same identity across all 24 instances (shared account), unlike 24 separate HN accounts.
- [ ] **Session:** No per-instance HN cookie; verify logout/login still works from header on multiple instances.

---

## 1. Instance roster — smoke once per row

For **each** row, open `{pathPrefix}` and confirm the bar title matches `title` and links use `{pathPrefix}/…` (no cross-instance bleed).

| pathPrefix | categoryKey (API) | title (nav) | OK |
|------------|---------------------|-------------|---|
| `/crypto` | Crypto | Crypto | [ ] |
| `/ai` | AI | AI | [ ] |
| `/memecoins` | Memecoins | Memecoins | [ ] |
| `/depin` | DePIN | DePIN | [ ] |
| `/nft` | NFT | NFT | [ ] |
| `/desci` | DeSci | DeSci | [ ] |
| `/film` | Film | Film | [ ] |
| `/gaming` | Gaming | Gaming | [ ] |
| `/denizen/good-books` | good-books | Books | [ ] |
| `/denizen/open-source-ai` | open-source-ai | OSS AI | [ ] |
| `/denizen/cool-hardware` | cool-hardware | Cool Hardware | [ ] |
| `/denizen/nature` | nature | Nature | [ ] |
| `/denizen/lo-fi-music` | lo-fi-music | Lo-Fi Music | [ ] |
| `/denizen/ai-agriculture` | ai-agriculture | AI Agriculture | [ ] |
| `/denizen/online-courses` | online-courses | Online Courses | [ ] |
| `/denizen/travel-destinations` | travel-destinations | Destinations | [ ] |
| `/degen/dark-ai` | dark-ai | Dark AI | [ ] |
| `/degen/robotics` | robotics | Robotics | [ ] |
| `/degen/cyberhacks` | cyberhacks | CyberHacks | [ ] |
| `/degen/psychedelics` | psychedelics | Psychedelics | [ ] |
| `/degen/gangsta-rap` | gangsta-rap | Gangsta Rap | [ ] |
| `/degen/politics` | politics | Politics | [ ] |
| `/degen/sportsbetting` | sportsbetting | Sportsbetting | [ ] |
| `/degen/degen` | degen | DEGEN | [ ] |

---

## 2. Navigation (HN “top row”)

For **each** instance, every subnav link resolves under the same `pathPrefix`:

- [ ] **Main** — `{pathPrefix}` (or `{pathPrefix}/` only) shows ranked list (HN “home”).
- [ ] **new** — `{pathPrefix}/new` — newest submissions for this instance only.
- [ ] **comments** — `{pathPrefix}/comments` — newest comments for this instance’s `categoryKey`.
- [ ] **ask** — `{pathPrefix}/ask` — Ask-style posts (`AskCN:` / `AskAIN:` title filter) scoped by `categoryKey`.
- [ ] **show** — `{pathPrefix}/show` — Show-style posts (`ShowCN:` / `ShowAIN:`) scoped by `categoryKey`.
- [ ] **jobs** — `{pathPrefix}/jobs` — job list scoped by `categoryKey` (API + DB must support `category` on jobs).
- [ ] **submit** — `{pathPrefix}/submit` — story form; creates item with `category: categoryKey`.

---

## 3. Main feed (ranked “front page”)

Repeat for **3 legacy + 3 hub** instances minimum (or all 24 before release):

- [ ] Stories load with rank order (HN-style score decay, not raw chronological).
- [ ] Each row: rank, upvote, title link, domain in parentheses, points, author, age, comment count.
- [ ] **Upvote / unvote** (logged in): persists after refresh; unvote visible when applicable.
- [ ] **Delete / flag** affordance for owner (or flag for others) matches current product behavior.
- [ ] **Comment count** opens item thread (see §6).
- [ ] **Ads / film reel** (if enabled) do not break layout vs HN density.

---

## 4. “New” list

- [ ] Pagination: **Back** / **Next** when page full (30).
- [ ] Data is **only** items in this instance’s `categoryKey` (no other instance’s stories).
- [ ] Same row actions as main where applicable (vote, delete, open thread).

---

## 5. “Comments” list

- [ ] Lists recent **top-level** comments for this `categoryKey` (not another category).
- [ ] Pagination works.
- [ ] “Context” / thread entry goes to the **correct** item page with correct category for new replies (see §6).

---

## 6. Item (story) page + thread

HN core: single story, text/url, score, author, time, full comment tree, reply, vote on comments.

- [ ] From **each** instance’s list, opening a story preserves **`tnCommentCategory`** (or equivalent) so **new comments** use the right `categoryKey`.
- [ ] Item page shows title, URL, text, points, author, comments.
- [ ] **Post top-level comment** uses correct `categoryKey` and `item` id.
- [ ] **Reply** to comment works (nested thread), votes on comments/replies work if product supports them.
- [ ] **Gap check:** today many flows still use **`/crypto/item/:id`** as the shared item route — confirm that is acceptable for all 24 or add `{pathPrefix}/item/:id` for perfect HN-style URLs.

---

## 7. Ask & Show

- [ ] **Ask** only lists items whose titles match the Ask regex **and** `categoryKey`.
- [ ] **Show** only lists Show regex **and** `categoryKey`.
- [ ] Pagination matches “New” behavior.

---

## 8. Jobs

- [ ] List is filtered by this instance’s `categoryKey` (jobs created without `category` should **not** appear on hub-only instances).
- [ ] Pagination.
- [ ] **Submit job** (if HN parity includes job submit from jobs page): creates job with `categoryKey` — verify UI exists or document as follow-up.

---

## 9. Submit (Show HN “submit” form)

- [ ] Logged-out user gets Privy login when submitting.
- [ ] Title required; URL optional with text (HN-style link or Ask-style text-only if product allows).
- [ ] POST body includes **`category: categoryKey`**.
- [ ] After success, redirect stays in instance (`pathPrefix`).

---

## 10. User profile & cross-links (HN “user” pages)

HN has `/user?id=` … TopNews uses global routes in places.

- [ ] From a story, **author** link goes to profile and shows **submissions / comments / votes** consistent with that user.
- [ ] Profile **submissions** filter or label makes sense when opened from a given instance (optional polish).
- [ ] **Gap check:** profile nav may still reference legacy paths (e.g. `/crypto-new`); redirects or unified links should be verified after URL unification.

---

## 11. API contract (must hold for all 24 `categoryKey` values)

Spot-check with DevTools **Network** on one legacy + one hub instance:

- [ ] `PUT .../items/main/pages/cat` body `{ cat: "<categoryKey>" }`.
- [ ] `PUT .../items/newest/pages/cat` same `cat`.
- [ ] `PUT .../items/ask/pages/cat` / `show/pages/cat` same `cat`.
- [ ] `PUT .../comments/comments/newest/pages/cat` same `cat` on comments view.
- [ ] `PUT .../jobs/jobs/newest/pages/cat` same `cat` on jobs view.
- [ ] `POST .../items` create includes `category: "<categoryKey>"`.

Reject unknown `cat` with **400** (server) — no silent fallback to another feed.

---

## 12. Classic HN extras (optional / backlog)

Mark **N/A** unless product promises parity:

- [ ] Guidelines / FAQ / Security / Lists footer links (HN footer).
- [ ] **Hide** story, **favorite** user, **dead** styling, **green** OP name.
- [ ] **Formatting** help (`formatdoc`) on comment textarea.
- [ ] **Invited** / rate limits per instance.

---

## 13. Release sign-off

- [ ] All **24** rows in §1 checked.
- [ ] §2–§5 and §7–§9 verified on **≥6** instances (mix legacy + denizen + degen).
- [ ] §6 and §10 **gaps** explicitly accepted or ticketed.
- [ ] §11 verified on staging API + production `VITE_API_BASE_URL`.

---

## Reference (code)

| Area | File |
|------|------|
| 24 definitions | `src/lib/categoryInstances.ts` |
| Shell + views | `src/pages/CategoryInstancePage.tsx` |
| Main / new / ask / show lists | `src/components/category/CategoryItemsFeed.tsx` |
| Jobs list | `src/components/category/CategoryJobsFeed.tsx` |
| Comments list | `src/components/hub/HubCategoryCommentItems.tsx` → `components/crypto/cryptoCommentItems2.tsx` |
| API category allowlist | `TopNews-API/src/items/category-keys.ts` |
