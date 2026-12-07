# Compress target-size mode — report (Dec 6, 2026)

Question from Adedotun: can the compression tool keep quality top-notch and
still compress to a given size — e.g. a 50 MB file to at most 4 MB?

## The honest answer (also stated in the tool's UI)

It depends on what makes the file big:

- **Often yes, with no visible change.** Most oversized PDFs are scans or
  photo-heavy files whose images are stored far larger than the size they
  are shown at, or stored losslessly. There is real slack to remove.
- **Not always.** A file that is already tightly compressed cannot lose
  92% of its size for free — the bytes are the detail. No tool can beat
  that; the honest behaviour is to get as close as possible at a quality
  floor and say so, which is what the tool now does.

## What shipped — Target size mode in Compress PDF

Compress PDF now offers two modes: the existing preset levels, and a new
**Target size** mode (amount + MB/KB):

1. **Lossless first.** A structure-preserving re-save (pdf-lib, object
   streams) is tried before any rendering. If it fits the target, the job
   is done with zero quality loss — text stays selectable — and the
   summary says exactly that.
2. **Adaptive quality ladder.** Otherwise pages are rendered at ladder
   settings from 300 dpi / JPEG 0.92 down to a floor of 100 dpi. The
   search measures each render and predicts the next setting (bytes scale
   with dpi² and roughly linearly with JPEG quality), jumping to the
   highest quality predicted to fit. At most 4 renders per file.
3. **A floor it will not cross.** Below 100 dpi ordinary documents stop
   being comfortably readable, so the search never goes there. If the
   target is unreachable at the floor, the user gets the smallest result
   at the floor and the summary says the target could not be reached and
   why — the size is never forced by wrecking quality.
4. The existing guarantee still holds: a result is never larger than the
   original; if nothing helps, the original comes back with an
   explanation. If the file is already within the target, the summary
   says so.

Summaries name the outcome precisely: size before/after, the target, the
dpi used, whether the win was lossless, and the standing disclosure that
rendered pages are images (text not selectable).

## Verification

- Unit: 378/378 (66 files) — new tests cover the ladder search (first
  attempt, stop-on-fit, predicted jump, step-down, ladder exhaustion) and
  the orchestrator with a model renderer (target met, target unreachable
  returns smallest, already-within-target renders nothing).
- Lint: 0/0 on 244 files. Build + prerender pass.
- E2E: 21/21 — new compress spec: preset Email shrinks the scan fixture
  (29.8 KB → 10.6 KB observed); target mode at 20 KB lands at 19.8 KB /
  150 dpi and the downloaded file measures 20,321 bytes ≤ 20,480.
- Panel screenshot checked: mode radios, amount + unit, explainer, and
  current-size line all render on-design.
