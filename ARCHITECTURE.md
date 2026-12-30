# VeloReels — Architecture, API & Deployment Guide

## Active Runtime Stack
- **Web Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (dark & light themes)
- **Backend Server**: Node.js + Express (`server.ts`) with rate limiting, cryptographic Firebase ID token verification (`firebase-admin` `verifyIdToken`), Multer validated uploads, SHA-256 duplicate prevention, and HTTP Range video streaming (`/api/media/:filename`)
- **Database & Auth**: Firebase Firestore (Enterprise) + Firebase Authentication (Google Sign-In via `signInWithPopup`) protected by zero-trust `firestore.rules`

## Security & Data Model
- **PII Isolation**: Private user emails/statuses live in `/users/{uid}` (owner/admin only). Public non-PII profiles live in `/publicProfiles/{uid}`.
- **Moderation Workflow**: Standard uploads start as `pending`. Public feeds query strictly `moderationStatus == 'approved'`.
- **Append-Only Coin Ledger**: `/coinTransactions/{txId}` disallows updates and deletes; deterministic IDs prevent duplicate welcome, daily login, watch, like, comment, and task claims.
- **Duration Rules**: Reels are strictly validated between **15 and 45 seconds** in both UI, Express API, and `firestore.rules`.

## REST API Endpoints (`server.ts`)
- `GET /api/health` — Service status & upload limits
- `POST /api/videos/upload-url` — Authenticated pre-upload check (MIME, size, duration, duplicate hash)
- `POST /api/media/upload` — Authenticated multipart upload (max 50 MB video / 10 MB image)
- `GET /api/media/:filename` — HTTP Range streaming for video playback
- `GET /api/payout/providers` — Inactive future PKR payout rails metadata (`Easypaisa`, `JazzCash`, `Bank Transfer`)
- `GET /api/docs` — Live JSON endpoint overview

## Optional Extensions & Future Services
1. **Email/Password Auth**: Currently Google Sign-In is configured. Enable Email/Password in Firebase Console → Authentication → Sign-in method to expand sign-in options.
2. **Cloudflare R2 Storage**: Fill `R2_*` variables in `.env` when ready to swap the local media gateway in `server.ts` for R2 S3-compatible signed upload URLs.
3. **Android (React Native / Expo)**: Share `src/types.ts` and API contracts with an Expo app using `expo-camera`, `expo-av`, and NativeWind against the same REST + Firebase project.
4. **Future PKR Withdrawals**: Real-money conversion is intentionally disabled in this release. Wire Easypaisa, JazzCash, and bank payout adapters behind `/api/payout/*` once compliance and verification are complete.
