# 3D news package

Each newsroom slot makes a Hindi news package: a vertical Short under a minute and a 16:9 video (owner 25 Dec 2026).

- `run.mjs` – one slot: asks the site for the package script (`/api/newsroom/package`), finds reuse-allowed photos
  (Wikidata/Commons, `../pipeline/quotephoto.mjs`), voices each scene (ElevenLabs), renders, uploads.
- `spec.mjs` – package script + voice timings → renderer spec.
- `pkg_render.py`, `render4.py`, `yatra3d.py` – the renderer (Pillow + numpy, frames piped to ffmpeg); `pkg_mix.py` –
  music made in code, whooshes, voice; `pkg_run.sh` – both formats.
- `tall.py` – the scenes of the vertical Short (1 Jan 2027): a real photo or clip moving behind each scene, thick 3D cards, people
  large; nothing empty and no scene like the one before. The 16:9 video keeps the scenes of `pkg_render.py`.
- `backgrounds.mjs` – what moves behind: Commons photos of the buildings the story names (`findPlace`, labelled "फ़ाइल फ़ोटो") and a
  few Pixabay clips somebody has looked at (labelled "प्रतीकात्मक दृश्य"). To add a clip: watch it, then add its number to `CLIPS` and
  its word to `PACKAGE_CLIPS` in `src/lib/newsroom/package.ts`.
- `cover.py` – the covers (26 Dec 2026): a 9:16 Instagram Reel cover / Facebook thumbnail (headline inside the profile grid's
  3:4) and a 16:9 YouTube thumbnail for the evening video, in the package look; `--frame` mode draws a daily Reel's cover over a
  frame of the Reel itself (reel-post.mjs).
- `fonts/` – Mukta, Noto Sans Devanagari, Inter, Oswald (SIL Open Font License). `geo/` – Natural Earth state outlines
  and city points (public domain); Jammu and Kashmir and Ladakh are never drawn.

Local run of the renderer: `bash pkg_run.sh spec.json vo_dir out_dir` (voice files `s0.mp3`, `s1.mp3`, … per scene).
