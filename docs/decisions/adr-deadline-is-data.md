# ADR-0003: The expiry deadline is data, checked against an injected clock

## Decision

Every order carries `expires_at` (created + 10 minutes) written at checkout from the injected `Clock`. All expiry decisions — the worker's guarded transition, the payment deadline check — compare stored `expires_at` against the injected clock, never `Date.now()` at a call site. HTTP-level integration tests simulate the deadline by mutating `expires_at` as data (backdating it behind the clock); `ManualClock` drives the worker-level tests directly.

## Context

AD-2 (the epic's architecture decision) mandates the injected `Clock` so no test waits real minutes. Two complementary test techniques emerged across S2/S3: worker specs advance a `ManualClock` and tick the service directly; API specs backdate the stored deadline and call the HTTP surface, which exercises the app's real `systemClock` reading.

## Why

Deadline-as-data keeps expiry browser-independent (INV-2) and restart-safe: a queued payment check after a crash still reads the same stored deadline. The two test techniques each cover one layer — data mutation proves the HTTP path rejects on stored state, the manual clock proves the worker loop consumes the clock. The retro (aggregate finding 12) reviewed the split and accepted it as a convention rather than forcing every HTTP test through `ManualClock`. One caveat recorded: timestamps written by the admin transition history row used SQL `now()` before the S3 cleanup review; remaining raw-clock reads (admin session TTL) are infrastructure, not domain decisions.

Governs: INV-2, INV-3, REQ-25, REQ-29.
