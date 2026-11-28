# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Unique `@username` Ownership & Anti-Overwrite:** A document at `/usernames/{username}` can only be created if it does not already exist, if `{username}` matches `^[a-z0-9_]{3,20}$`, if `incoming().username == username`, if `incoming().uid == request.auth.uid`, and if the user is verified (`request.auth.token.email_verified == true`). Furthermore, claiming a username requires atomically writing `/users/$(request.auth.uid)` with `getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.username == username`.
2. **PII Isolation:** Neither `/usernames/{username}` nor `/users/{userId}` stores email addresses, phone numbers, or physical addresses.
3. **Contact Subcollection Master Gate:** A contact at `/users/{userId}/contacts/{contactId}` can only be read, created, or deleted by its verified owner (`request.auth.uid == userId`) when the parent `/users/{userId}` document exists.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write to `/usernames/sameer`:** `auth = null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write to `/usernames/sameer`:** `auth.token.email_verified = false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on `/usernames/sameer`:** `uid: "victim_uid"` while `auth.uid == "attacker_uid"` -> `PERMISSION_DENIED`.
4. **Path/Field Mismatch on `/usernames/sameer`:** Document ID is `sameer` but payload has `username: "other_user"` -> `PERMISSION_DENIED`.
5. **Regex Poisoning on `/usernames/INVALID!@#`:** Uppercase or special characters in `{username}` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on `/usernames/sameer`:** Extra field `isAdmin: true` included -> `PERMISSION_DENIED`.
7. **Timestamp Forgery on `/usernames/sameer`:** `createdAt` set to past/future timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Orphaned Username Claim (Atomicity Violation):** Writing `/usernames/sameer` without updating `/users/{uid}` in the same atomic batch/transaction -> `PERMISSION_DENIED`.
9. **Unauthorized Username Deletion:** User A tries to delete User B's `/usernames/rahul` -> `PERMISSION_DENIED`.
10. **Cross-User Profile Hijack:** User A tries to update `/users/userB` -> `PERMISSION_DENIED`.
11. **Immutable `createdAt` Tampering on `/users/{userId}` Update:** Modifying `createdAt` during profile username change -> `PERMISSION_DENIED`.
12. **Cross-User Contact Scraping:** User A tries to read or list `/users/userB/contacts` -> `PERMISSION_DENIED`.
