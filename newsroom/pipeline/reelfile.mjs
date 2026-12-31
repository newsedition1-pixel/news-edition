/**
 * Where a Reel's MP4 is fetched from (reel-post.mjs, REEL_FILE): a Google Drive file id, or "package:<name>.mp4", a finished news
 * package the owner approved (Haryana packages, 31 Dec 2026), on the branch package-files of this repository. Nothing else.
 */
export function fileUrl(file, repo = process.env.GITHUB_REPOSITORY || 'newsedition1-pixel/news-edition') {
  const f = String(file ?? '').trim()
  const m = f.match(/^package:([a-z0-9]+(?:-[a-z0-9]+)*\.mp4)$/)
  if (m && m[1].length <= 100) return `https://raw.githubusercontent.com/${repo}/package-files/${m[1]}`
  if (/^[A-Za-z0-9_-]{20,100}$/.test(f)) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(f)}&export=download&confirm=t`
  return null
}
