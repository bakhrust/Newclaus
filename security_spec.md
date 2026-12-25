# Security Specification — Global Santa (No-Registration Multiplayer)

## Data Invariants
1. **No PII Stored**: Players enter only a display nickname (1–24 chars) and select a country ISO-2 code. No email, phone, password, or private account data exists anywhere in Firestore.
2. **Strict Schema & Bounds**: Every write to `meta`, `countries`, `players`, and `countryChats/{countryId}/messages` enforces exact allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), strict types, length bounds, and server timestamps (`request.time`).
3. **Rolling 100-Message Chat Cap**: Chat messages are bounded to 240 characters, never updated/tampered with after posting (`allow update: if false`), and oldest messages beyond 100 per country are pruned automatically via `deleteDoc` / `writeBatch`.
4. **Path Integrity**: Country document IDs strictly match `^[A-Z]{2}$` and match `data.countryId`. Player IDs strictly match `^[a-zA-Z0-9_\-]{8,64}$`.

## Dirty Dozen Adversarial Payloads
1. Shadow field `isAdmin: true` added to `/players/{playerId}` -> rejected by `hasOnly`.
2. Oversized nickname (100 chars) -> rejected by `name.size() <= 24`.
3. Empty chat message (`""`) -> rejected by `text.size() >= 1`.
4. Oversized chat message (5000 chars) -> rejected by `text.size() <= 240`.
5. Forged client timestamp (`createdAt: new Date(2099, 0, 1)`) -> rejected by `== request.time`.
6. Mismatched `countryId` in `/countryChats/RU/messages/{id}` (`countryId: "US"`) -> rejected by `data.countryId == countryId`.
7. Editing an existing chat message (`update`) -> rejected by `allow update: if false`.
8. Negative `votes` or `totalTaps` -> rejected by `>= 0` integer bounds.
9. Malformed document ID (`../../etc/passwd` or 300 chars) -> rejected by `isValidId` / `isValidCountryCode`.
10. Changing `playerId` or `createdAt` on player update -> rejected by immutability check.
11. Setting `leaderVotes` to a string -> rejected by `is int`.
12. Deleting a country leaderboard document or player profile -> rejected by `allow delete: if false`.

## Known Trade-off (No-Auth Public Game)
Because the user explicitly requested **no login/registration** (name-only entry) and no server-side Admin SDK exists on Starter Tier, rules cannot bind writes to `request.auth.uid`. Before wide public launch, consider enabling Firebase Anonymous Auth (to bind `playerId` and chat deletions to UIDs) and moving chat pruning and vote validation to Cloud Functions.
