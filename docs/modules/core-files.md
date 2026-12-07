# Module: `core.files` — Files

- **Status:** Stable core (locked) · **Phase:** 1 · **Version:** 0.1.0
- **Used by:** `students` (photos, documents); later library, homework, receipts

## 1. Purpose

Stores uploads and serves them safely. Owning modules decide _who_ may see a file; `core.files` only stores bytes and hands out short-lived signed links.

## 2. How it works

- **Storage driver** (`StorageDriver`: `put / get / remove`). Now: `LocalStorage` under `FILES_DIR` (Docker volume `files` at `/data/files` in production). Later: an S3-compatible driver (MinIO / R2 / S3) behind the same interface (ARCHITECTURE §stack).
- **Upload checks:** type sniffed from the first bytes (JPEG, PNG, WebP, PDF) — never trusted from the name or browser; size caps (image 2 MB, document 5 MB); random 128-bit storage key; SHA-256 recorded; virus-scan hook (`Scanner`, no-op until ClamAV or a cloud scanner is plugged in). Writes are atomic (temp file + rename).
- **Downloads:** `GET /api/v1/files/:id?exp&sig[&dl=1]` — no bearer token; the HMAC signature (key derived from `JWT_SECRET`, separate from JWT signing) _is_ the permission, valid **5 minutes** (SECURITY.md). Headers: `nosniff`, `Content-Security-Policy: … sandbox`, `inline` or `attachment` disposition, `private` cache. Altered/expired links and deleted files → 404.
- **Delete** is soft (`deleted_at`): links stop working at once; bytes remain for audit/recovery until a cleanup job purges them (later).
- **Platform API:** `ctx.files.store(tx, {data, fileName, kind, ownerType, ownerId, actorId, maxBytes?})` — `maxBytes` raises or lowers the cap for one use, never above 20 MB (homework hand-ins use 10 MB, library files 20 MB), `ctx.files.link(id, download?)`, `ctx.files.remove(tx, id)`.

## 3. Data

`files` — `key` (unique), `original_name`, `mime` (sniffed), `size`, `sha256`, `owner_type` + `owner_id`, `created_by`, `created_at`, `deleted_at`.

## 4. Operations

- Back up the `files` volume together with the database (DEVOPS.md §backups). The pre-deploy backup in `deploy.sh` covers the database only.
- Rotating `JWT_SECRET` invalidates outstanding file links (they expire in 5 minutes anyway).

## 14. Changelog

- 0.1.0 — local storage, sniffing, size caps, signed links, soft delete.
