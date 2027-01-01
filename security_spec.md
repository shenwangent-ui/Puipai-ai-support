# Security Spec — น้องปุยฝ้าย (PuiFai-Cheer)

## Data Invariants
1. Every `/users/{userId}` document contains private PII (`email`) and may only be read or written by the verified owner (`request.auth.uid == userId`) or verified admin (`warakon8991@gmail.com`).
2. Every `/users/{userId}/messages/{messageId}` document requires parent user ownership, `ownerId == request.auth.uid`, valid `role` (`user | assistant`), bounded content (`<= 20000` chars), and server `createdAt == request.time`.
3. Every `/users/{userId}/apiKeys/{keyId}` document stores ONLY the SHA-256 hex digest (`keyHash`, 64 chars) and safe prefix (`pf_live_...`), never the plaintext API key. Once `status == 'revoked'`, non-admins cannot reactivate it.
4. Every `/trainingSamples/{sampleId}` document requires `ownerId == request.auth.uid` on create and may only be listed/read by the owning user or verified admin.
5. `/admins/{uid}` is strictly read-only for the matching user and never writable by clients.

## Dirty Dozen Adversarial Payloads (all MUST return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice`.
2. User Bob reading `/users/alice` (PII leak).
3. User creating `/users/alice` with `uid: "bob"` (identity spoofing).
4. User creating `/users/alice` with shadow field `isAdmin: true` (privilege escalation).
5. User updating `/users/alice` with forged `createdAt` not matching `request.time`.
6. User Bob creating `/users/alice/messages/m1` with `ownerId: "bob"`.
7. User creating `/users/alice/messages/m1` with `content` length > 20,000 chars.
8. User listing `/trainingSamples` without scoping to own `ownerId` (non-admin scraping).
9. User creating `/users/alice/apiKeys/k1` with plaintext key instead of 64-char hex `keyHash`.
10. User reactivating a revoked API key (`status: 'revoked'` -> `'active'`).
11. Unverified email matching `warakon8991@gmail.com` (`email_verified: false`) reading `/trainingSamples`.
12. Client creating or modifying `/admins/bob` (`{ role: 'admin' }`).
