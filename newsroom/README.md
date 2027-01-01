# NewsEdition AI newsroom

Three anchored news videos a day from the site's own published stories: 09:00 IST Hindi, 14:00 IST English,
19:30 IST Hindi. Each one is a 16:9 video (2 to 3 minutes, never more than 3) and 2 to 4 vertical Shorts/Reels cut from it
(a hook card, then 1 to 3 segments of the same video, each under a minute).
Script: the site's OpenAI key. Voice: ElevenLabs. AI anchor: HeyGen talking photo (Avatar IV). Graphics and edit: Remotion.

## How a slot runs (`.github/workflows/newsroom.yml` -> `pipeline/daily.mjs`)

1. `GET /api/newsroom/story?lang=hi|en` (GitHub OIDC, no secret): the site picks the best recent story (breaking and
   featured first; no crime, harm, faith or party politics; no story twice in four days), writes the script and checks it
   (length, Devanagari Hindi, figures on screen must be in the story, no source outlet named), and returns it with the
   upload words. Every description and caption says the presenter is AI-generated.
2. `pipeline/produce.mjs`: voice for each segment, anchor clips for the open and the close, render of the video; then
   `renderClip` renders each Short from the same voice and anchor clips (no extra AI anchor cost).
3. Uploads, by the repository variable `NEWSROOM_PUBLISH`:
   - `off` (default): render only. The videos stay as a download on the run page for 7 days.
   - `private`: YouTube private uploads. YouTube gets one upload per story, never the same story twice: the first
     Short by default, or the 16:9 video when the repository variable `NEWSROOM_YT_FORMAT` is `long`.
   - `public`: YouTube public, plus the video on the Facebook Page and every Short as an Instagram Reel through
     `POST /api/newsroom/publish` (one upload per call), which
     uses the Page token the site already has and only posts when the site's social posting is on.
4. The schedule only runs when the repository variable `NEWSROOM_ENABLED` is `true`. A run started by hand with
   "test" ticked renders a video from the next story and posts nothing.

YouTube: the owner connects the channel once at `https://newsedition.in/api/newsroom/youtube` (reuses the site's
Google OAuth client; the token is stored encrypted and the workflow only gets one-hour tokens from
`/api/newsroom/youtube-token`). The YouTube Data API v3 must be turned on in that Google Cloud project.
Until Google audits the project for the YouTube API, YouTube keeps API uploads private.

## Quality check (1 Jan 2027)

Every video is checked by the quality team before it goes out (`pipeline/quality.mjs` -> `/api/video-check`; see "Quality team" in `CLAUDE.md`). A script that ends with exit code 3 made a video that did not pass: nothing was posted.

## Files

- `assets/anchor-hi.jpg`, `assets/anchor-en.jpg`: the AI anchor picture (an original AI image, not a likeness of any real person).
- `specs/`: hand-written test specs. `pipeline/make-test.mjs` renders one (`.github/workflows/newsroom-test.yml`). Posts nothing.

Rules: an "AI" badge is on screen whenever the anchor is shown, YouTube uploads set the synthetic-content flag, and
captions say the presenter is AI-generated. No news-channel footage or other publishers' photos: the visuals are
original graphics. Site legal guards apply to every script.

## Cost (approximate)

HeyGen Avatar IV for the two anchor parts (about 25 s a video, $2.31 a minute): about $1 a video, $90 a month for three a day.
ElevenLabs: about 2,000 characters a video, inside the Creator plan. OpenAI script: a few cents a day. GitHub Actions: free.
