# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document ID (`userId`, `courseId`, `lessonId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
2. Users can only read and write their own `/users/{userId}` profile and `/users/{userId}/progress/{courseId}` records, and only when `request.auth.token.email_verified == true`.
3. A `/courses/{courseId}` document can only be created, listed, read, updated, or deleted by its verified owner (`ownerId == request.auth.uid`).
4. A `/courses/{courseId}/lessons/{lessonId}` subcollection document can only be created or read if the parent `/courses/{courseId}` exists (or `existsAfter` during atomic batch creation) and belongs to `request.auth.uid`.
5. Timestamps (`createdAt`, `updatedAt`) are strictly enforced against `request.time` and `createdAt` is immutable on update.
6. Courses whose `status` has reached `'ready'` cannot revert back to `'processing'`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write to `/users/uid1`.
2. Unverified email (`email_verified: false`) attempting to create `/courses/c1`.
3. Identity spoofing: User A (`uidA`) creating `/courses/c1` with `ownerId: "uidB"`.
4. Shadow field injection: Creating `/users/uidA` with extra field `isAdmin: true`.
5. Oversized ID poisoning: Creating `/courses/${'a'.repeat(200)}`.
6. Oversized string DoS: Creating `/courses/c1` with `title` length 500 (>200).
7. Unbounded array injection: Creating `/courses/c1` with `chapters` array length 100 (>50).
8. Forged timestamp: Creating `/courses/c1` with `createdAt` in the past instead of `request.time`.
9. Cross-user list scraping: User A listing `/courses` without filtering to `ownerId == uidA`.
10. Orphaned lesson write: Creating `/courses/missingCourse/lessons/l1`.
11. Cross-tenant lesson theft: User B reading `/courses/courseOwnedByA/lessons/l1`.
12. Terminal state tampering: Updating a `'ready'` course's `status` back to `'processing'`.
