# Continue with this file (result chaining) — report (Dec 6, 2026)

Request from Adedotun: after an initial action (his example: compressing),
let the user perform more actions on the result — without downloading it
and uploading it again.

## What shipped

Every single-file result in the shared workspace now ends with a
**Continue with this file** row:

- It lists every tool whose accepted formats match the result (a PDF
  result offers the other PDF tools; an image result offers the image
  tools; a `.docx` result offers the Word tools), excluding the tool that
  produced it.
- The follow-ups people reach for most (merge, split, compress,
  password-protect, sign, PDF to images, rotate, edit metadata, ZIP) sort
  first; eight show as chips and the rest sit behind a "Show all N tools"
  toggle.
- One tap carries the file into the chosen tool as its Step 1 input,
  under the same name it would have downloaded with (renames included).
  The receiving tool confirms with a note ("merged.pdf was brought in
  from Merge PDF") and validates the file exactly as if it had been
  added by hand.
- The handoff lives **only in memory, in the tab** — nothing about the
  file, not even its name, is written to storage, keeping the app's rule
  that file contents and names are never persisted. A refresh drops it.
- Two tools are never offered as targets — View Word and Word to PDF —
  because their pages are custom and do not run the shared workspace that
  picks the file up; sending a user there would land them on an empty
  tool.

Scope: single-output results (compress, merge, protect, sign, most
conversions — the headline flows). Multi-output lists and batch rows do
not offer chaining yet.

## Deploy note (same evening)

The Compress target-size push (8e57d12) passed CI (run 47744411349:
build + e2e success) but its Deploy run failed at GitHub's own
deploy-pages step with "Deployment failed, try again later" — after the
build, artifact upload, and deployment creation had all succeeded. A
re-run of the failed job then failed differently: the re-run uploaded a
second "github-pages" artifact into the same run and deploy-pages
refused the ambiguity. Re-running a Pages deploy is therefore a trap;
the recovery is a fresh workflow run, which this chaining push provides
— the new head contains both changes, and its push-triggered Deploy run
is the one to verify.

## Verification

- Unit: 388/388 (67 files) — new tests cover the format matcher, the
  compatible-tool list (including the cannot-receive exclusions and the
  preferred-first ordering), and the one-shot, slug-addressed handoff
  store.
- Lint: 0/0 on 249 files. Build + prerender pass.
- E2E: 22/22 — the new continue spec merges two files, follows the
  Compress PDF chip, and finds merged.pdf already in Step 1 with its
  5 pages counted.
