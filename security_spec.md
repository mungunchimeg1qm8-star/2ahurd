# Classroom Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Safety Net:** Every unmatched Firestore path denies read and write (`allow read, write: if false;`).
2. **PII & Secret Isolation:** Plaintext `studentCode`, `parentCode`, `studentLogin`, and `parentLogin` exist strictly in `/students_private/{studentId}`, readable and writable ONLY by verified teachers/admins (`mungunchimeg1qm8@moes.edu.mn` with `email_verified == true` or a UID present in `/admins/{uid}`).
3. **Non-Enumerable Code Lookup:** `/student_code_index/{codeHash}` and `/parent_code_index/{codeHash}` forbid `list` entirely (`allow list: if false;`) and require 64-char lowercase SHA-256 hex document IDs for point `get`.
4. **Monotonic Student Progress Integrity:** Non-admin updates to `/students_public/{studentId}` cannot decrement `earnedStars`, `totalCorrectAnswers`, `gamesPlayed`, `quizHighScore`, `quizBestStreak`, or `quizBestStars`; cannot jump `earnedStars` by more than `+100` or `totalCorrectAnswers` by more than `+500` in one write; and cannot modify immutable identity/teacher fields (`id`, `name`, `teacherStars`, `parentStars`, `starGifts`, `createdAt`, `publicRead`).
5. **Star Sum Consistency:** `totalStarsEarned` MUST equal `earnedStars + teacherStars + parentStars` on every write.
6. **Parent Gift Bounds:** Non-admin parent gift updates may ONLY touch `['parentStars', 'totalStarsEarned', 'starGifts', 'updatedAt']` and increase `parentStars` by `1..5`.
7. **Orphan Prevention on Lesson Ratings:** Creating `/lesson_ratings/{ratingId}` requires `exists(/databases/$(database)/documents/students_public/$(incoming().studentId))`, integer `stars` in `1..5`, and `updatedAt == request.time`.
8. **Temporal Integrity:** `updatedAt` must equal `request.time` on every write; `createdAt` must equal `request.time` on create and remain immutable on update.
9. **Path ID & Payload Bounds:** All single-doc path variables validate `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), SHA-256 index IDs validate `^[a-f0-9]{64}$`, and every string/list/map field enforces a strict maximum size.

## 2. "Dirty Dozen" Rejected Payloads
1. Unauthenticated `get` on `/students_private/{studentId}` -> `PERMISSION_DENIED`.
2. Unauthenticated `list` on `/student_code_index` -> `PERMISSION_DENIED`.
3. Unauthenticated `list` on `/parent_code_index` -> `PERMISSION_DENIED`.
4. Unverified admin email spoof (`email == 'mungunchimeg1qm8@moes.edu.mn'`, `email_verified == false`) writing `/classroom_config/main` -> `PERMISSION_DENIED`.
5. Non-admin `create` or `delete` on `/students_public/{studentId}` -> `PERMISSION_DENIED`.
6. Non-admin shadow field injection (`isVerified: true`) on `/students_public/{studentId}` -> `PERMISSION_DENIED`.
7. Non-admin decrementing `earnedStars` (`10 -> 0`) on `/students_public/{studentId}` -> `PERMISSION_DENIED`.
8. Non-admin inflating `earnedStars` beyond per-update cap (`10 -> 5000`) -> `PERMISSION_DENIED`.
9. Non-admin modifying `teacherStars` or `name` on `/students_public/{studentId}` -> `PERMISSION_DENIED`.
10. Non-admin parent gift exceeding `+5` stars (`parentStars: existing + 20`) -> `PERMISSION_DENIED`.
11. Creating `/lesson_ratings/{ratingId}` referencing a non-existent `studentId` or `stars: 6` -> `PERMISSION_DENIED`.
12. Forged client `updatedAt` timestamp (`updatedAt != request.time`) or oversized string (`wishNote.size() > 80`) -> `PERMISSION_DENIED`.
