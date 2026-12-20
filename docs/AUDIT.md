# Merge audit · 20 December 2026

Inputs:
- Ragavan+Mood+Aware+Character (7).tar.gz — 8 entries; prototype App.tsx ~225 KB, CSS, 4 images and MP4, generated workspace manifest. No package manifest or server. Larger/closer character reference, eleven moods, eight accessory options, environment-based mood heuristics, browser-side Sarvam-key storage and simulated device behavior.
- ragavan-fullstack-source.zip — 28 entries; ~66 KB unpacked source. React/Vite, Express, JSON DB, parser, SSE scheduler, Home Assistant and Sarvam adapters. No lockfile, CI, or tests.

## Material findings and remediation

| Priority | Original finding | v2 remediation |
|---|---|---|
| Critical | Anonymous CRUD, transcript, SSE and device endpoints exposed; unrestricted CORS | Password-authenticated network mode, local-only default, HttpOnly sessions, same-origin checks, security headers, rate limits. |
| High | Prototype stores TTS key client-side | Keys only in server env; no client token controls. |
| High | Home Assistant proxy allowed arbitrary domains/services and silently swallowed failure | Allowlist light/fan/media and explicitly configured entity; bounded provider calls; no success wording upon failure. |
| High | Generic body merge accepts identity overrides and unsafe properties | Validated field whitelist and immutable IDs; organizer-only creation. |
| High | Original client invents local records on failed server saves | Confirmed server mutations only; visible errors; refresh. |
| High | Corrupt database replaced silently by seed | Fail closed; transaction-copy then atomic rename; backup instructions. |
| Medium | Voice cancellation could hang/restart wake after stop; unbounded audio cache | AbortController, bounded Blob cache, revoke URLs, guarded wake restart, explicit mic permission. |
| Medium | Reminder event not persisted in conversation; reports scheduler misses timezone needs | Persist reminder/report before SSE; timezone-aware report boundary; heartbeat/reconnect. |
| Medium | Mood/appearance selection shallow, design prototype lacks server integration | Original detailed SVG artwork and animations; combined environment/mood inputs; deterministic server engine and history. |
| Medium | No real generic conversation model; device simulation could be mistaken for execution | Optional configured chat endpoint only for unmatched text; opt-in; no tools or simulated provider acknowledgement. |
| Medium | No automated checks, lockfile or reproducible hosts | Lockfile, Node 22/24 CI, tests, Docker and deployment docs. |

## Merge choices

Kept React/TypeScript/Vite and Express architecture from full-stack ZIP, retained the original language command and report logic with corrections, extracted the detailed blue blob artwork from the design archive and combined mood-rule ideas. Removed unused kitchen scenery, old browser API-key controls, dead placeholder components, media simulation, and automatic external fonts. Original uploaded photos and video are not embedded or published; originals remain in the user's Library. No third-party branding is added to the character. The design's full 225 KB monolithic prototype is not copied wholesale.

This is a security-improved, tested single-user deployment candidate, not a claim of an audited multi-tenant product. Actual provider credentials/hardware, HTTPS ingress, browser microphone/voice quality and Docker target still need verification.
