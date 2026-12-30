# Security Specification — VeloReels Firestore Rules

## 1. Data Invariants
1. **PII Isolation**: Email addresses, account status, and referral metadata live exclusively in `/users/{uid}` and are readable only by the owner or verified administrators. `/publicProfiles/{uid}` contains zero PII.
2. **Role Integrity**: No user may set or modify their own `role` field beyond `'user'`. Admin/Super Admin authority is verified strictly from `/admins/{uid}` or the verified bootstrap admin email `basitkhanmalik67674@gmail.com` with `email_verified == true`.
3. **Moderation Gate**: Non-admin users can only list public posts where `moderationStatus == 'approved'` or their own authored posts. Every new post created by a standard user starts with `moderationStatus == 'pending'` and zeroed social counters.
4. **Reel Duration Enforcement**: Posts with `mediaType == 'reel'` must satisfy `durationSec >= 15 && durationSec <= 45`.
5. **Append-Only Coin Ledger**: `/coinTransactions/{txId}` records cannot be updated or deleted by any client. Reward amounts are constrained server-side inside rules (bounded against `/rewardRules/config` or `/tasks/{taskId}`), and duplicate claims are blocked by deterministic document IDs.
6. **Referral Anti-Abuse**: `/referrals/{referredUid}` prevents self-referrals (`referrerUid != referredUid`) and guarantees one attribution per newly registered UID.
7. **Temporal & Path Integrity**: All IDs match `^[a-zA-Z0-9_\-]+$` (<= 160 chars) and all timestamps match `request.time`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Privilege Escalation**: Create `/publicProfiles/{uid}` with `role: "super_admin"` as a regular user -> `PERMISSION_DENIED`.
2. **Ghost Shadow Field**: Create `/publicProfiles/{uid}` including unexpected field `isVerified: true` -> `PERMISSION_DENIED`.
3. **Unverified Admin Spoof**: Attempt `/adminActivityLogs` write with `email: "basitkhanmalik67674@gmail.com"` and `email_verified: false` -> `PERMISSION_DENIED`.
4. **PII Scrape**: Non-owner authenticated user reads `/users/{otherUid}` -> `PERMISSION_DENIED`.
5. **Bypass Moderation**: Regular user creates `/posts/{id}` with `moderationStatus: "approved"` -> `PERMISSION_DENIED`.
6. **Out-of-Range Reel**: Regular user creates reel with `durationSec: 8` or `durationSec: 90` -> `PERMISSION_DENIED`.
7. **Inflated Counter on Create**: Regular user creates post with `likesCount: 9999` -> `PERMISSION_DENIED`.
8. **Pending Post Leakage**: Unauthenticated or non-owner user queries `/posts` without `moderationStatus == 'approved'` filter -> `PERMISSION_DENIED`.
9. **Ledger Tampering**: Owner attempts `update` or `delete` on `/coinTransactions/{txId}` -> `PERMISSION_DENIED`.
10. **Arbitrary Coin Mint**: Owner creates `/coinTransactions/fake_1` with `amount: 1000000` -> `PERMISSION_DENIED`.
11. **Self-Referral Abuse**: User creates `/referrals/{uid}` where `referrerUid == request.auth.uid` -> `PERMISSION_DENIED`.
12. **ID Poisoning**: User attempts write to `/posts/<1500-char-id>` -> `PERMISSION_DENIED`.
