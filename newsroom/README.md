# NewsEdition newsroom (test stage)

Turns one story spec into a TV-style news video (16:9) and a vertical Short.
Voice: ElevenLabs. AI anchor: HeyGen talking photo (Avatar IV). Graphics and edit: Remotion.

- `specs/` one JSON per story (script, segments, graphics). The daily writer will produce these.
- `assets/anchor-hi.jpg`, `assets/anchor-en.jpg` the two original AI anchor pictures (not a likeness of any real person).
- `pipeline/make-test.mjs` voice -> anchor clips -> render. Posts nothing.
- `.github/workflows/newsroom-test.yml` runs it on GitHub and keeps the videos as a download.

Rules: an "AI" badge is on screen whenever the anchor is shown, and uploads set YouTube's synthetic-content flag.
No news-channel footage or other publishers' photos. Site legal guards apply to every script.
