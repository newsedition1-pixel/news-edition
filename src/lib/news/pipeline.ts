import 'server-only'
import { db } from '@/lib/db'
import { articles, assets } from '@/lib/db/schema'
import { desc, eq } from 'drizzle-orm'
import { uploadToCloudinary } from '@/lib/cloudinary'
import { blobStoreOn, storeImageInBlob } from '@/lib/media/blobStore'
import { deleteMedia } from '@/lib/media'
import { generateCoverImage, rewriteArticle, type RewrittenArticle } from '@/lib/ai/openai'
import { runLlmAudit } from '@/lib/ai/audit'
import { sanitizeFaqs } from '@/lib/utils'
import { fetchText, fetchTrustedArticle, type TrustedArticle } from './feeds'
import { extractArticle } from './articleText'
import { documentCandidates, primaryAnchor, type PrimaryDocument, type PrimaryKind } from './primary'
import { honoursNotInSource, cleanCaption, draftIssues, filterFaqs, publishGate, staleCaptionYear } from './contentFix'
import { isPrimarySourceUrl } from './publishers'
import { unreadableDetail } from './readReasons'
import { assessArticle, htmlToText, outletAttributions, sanitizeArticleHtml, type QualityReport } from './quality'
import { auditArticle, auditHoldReason, betterAudit, chooseSeo, parseAuditMode, retryIssues, summarizeAudit, verifyFindings, type AuditMode, type AuditResult, type AuditSummary, type LlmFindings } from './audit'
import { assembleArticleHtml, primaryDocumentLinks, type ExternalSource } from './links'
import { coverNoteHtml, coverPromptFor, imageKey, isSiteDefaultImage, looksLikeLogoShape, looksLikePlaceholderImage, safeCoverPrompt, searchCommonsImage } from './images'
import { checkImageForBrandLogo } from '@/lib/ai/logoCheck'
import { logoCheckEnabled } from '@/lib/ai/logoPrompt'
import { publisherSiteImage } from './siteImage'
import { coverFrame, ensureWatermark, watermarkTransformation } from './watermark'
import { finalizeSeo, finalizeTags, rankInternalCandidates, type PublishedRow } from './meta'
import { isTrustedUrl } from './publishers'
import { MIN_NEWS_WORD_LENGTH } from '@/lib/settings'
import { clipKind, type ClipStatement } from '@/lib/ians/clipQueue'
import { clipDocumentText, clipRules } from '@/lib/ians/clipPrompt'

/** Why a story was not turned into a draft. Shown to the editor; nothing is saved. */
export class SkipStory extends Error {
  constructor(
    message: string,
    /** `unreadable`: the reports could not be read (cheap, no model call). `rejected`: written but failed the checks. */
    readonly kind: 'unreadable' | 'rejected' = 'rejected'
  ) {
    super(message)
  }
}

/**
 * Which image is tried first. Whatever the mode, the chain never ends empty:
 * first choice, then the other kind of photo, then a labelled AI illustration.
 */
export type ImageMode = 'licensed_first' | 'source_first'

export interface StoryRef {
  title: string
  sources: { name: string; url: string; title: string }[]
  trendTerm?: string | null
}

export interface PipelineOptions {
  categories: { id: number; slug: string; name: string }[]
  wordLength: number
  faqCount: number
  imageMode: ImageMode
  uploadedBy: string
  /** When set, the article goes into this category and the model's own choice is ignored. */
  fixedCategoryId?: number
  /** Extra writing rules for this story (Uttar Pradesh desk, lib/news/upDesk.ts). */
  extraRules?: string[]
}

export interface BuiltArticle {
  title: string
  content: string
  excerpt: string
  tags: string[]
  faqs: { question: string; answer: string }[] | null
  seoTitle: string
  seoDescription: string
  categoryId: number | null
  coverImage: string | null
  coverImageAlt: string | null
  coverImagePublicId: string | null
  sourceUrl: string
  /** What it was written from, for the final desks (finalDesks.ts): never shown or stored with the article. */
  material: { text: string; outlets: string[] }
  stats: {
    wordCount: number
    attempts: number
    internalLinks: number
    externalLinks: number
    imageSource: 'commons' | 'publisher' | 'generated' | 'none'
    focusKeyword: string
    /** Set when the article passed the checks but should be read by an editor before it goes live. */
    holdReason: string | null
    warnings: string[]
    sourcesUsed: string[]
    /** Official documents the article was built on (24 Dec 2026). */
    documentsUsed: string[]
    /** What the article was built on: an official document, or on-record statements in the reports (24 Dec 2026). */
    primaryKind: PrimaryKind
    /** What the last check before publishing found (empty = passed); a finding keeps the article as a draft. */
    gate: string[]
    /** The pre-publication audit (see audit.ts); null when it is switched off. */
    audit: (AuditSummary & { mode: AuditMode }) | null
  }
}

const MIN_REPORT_WORDS = 250
const MIN_TOTAL_WORDS = 350
const MAX_REPORTS = 3

const MIN_COVER_WIDTH = 600
/** Pictures tried per publisher page, and vision checks per story (each is one model call). */
const MAX_PICTURES_PER_REPORT = 3
const MAX_LOGO_CHECKS = 4

/**
 * Uploads a cover image with the NewsEdition logo burned into the corner. Images narrower than
 * `MIN_COVER_WIDTH` are rejected (they are almost always logos or thumbnails). Returns whether the
 * logo made it onto the image so the editor can be told when it did not.
 */
async function storeImage(src: string, uploadedBy: string, opts: { pad?: boolean } = {}) {
  let logoApplied = true
  let result: { secure_url: string; public_id: string; format: string; bytes: number; width: number; height: number }
  if (blobStoreOn()) {
    // Vercel Blob since December 2026: sharp frames the picture and burns in the logo (lib/media/blobStore.ts).
    const stored = await storeImageInBlob(src, { folder: 'newsedition/articles', pad: opts.pad, watermark: true })
    logoApplied = stored.logoApplied
    result = { secure_url: stored.url, public_id: stored.publicId, format: stored.format, bytes: stored.bytes, width: stored.width, height: stored.height }
  } else try {
    await ensureWatermark()
    result = await uploadToCloudinary(src, 'newsedition/articles', { transformation: watermarkTransformation({ pad: opts.pad }) })
  } catch {
    // Logo step failed (Cloudinary rejected the overlay). Keep the picture rather than lose it.
    logoApplied = false
    result = await uploadToCloudinary(src, 'newsedition/articles', { transformation: [coverFrame(!!opts.pad)] })
  }
  if ((result.width ?? 0) < MIN_COVER_WIDTH) {
    await deleteMedia(result.public_id)
    throw new Error('Image too small to be a news photo')
  }
  if (looksLikeLogoShape(result.width, result.height)) {
    await deleteMedia(result.public_id)
    throw new Error(`Image shape ${result.width}x${result.height} looks like a logo or banner, not a news photo`)
  }
  await db.insert(assets).values({
    name: `ai-news-${Date.now()}`,
    url: result.secure_url,
    publicId: result.public_id,
    type: 'image',
    format: result.format,
    size: result.bytes,
    width: result.width,
    height: result.height,
    uploadedBy,
  })
  return { url: result.secure_url, publicId: result.public_id, logoApplied }
}

/** Full text of up to three complete reports from trusted publishers, longest first. */
async function gatherReports(story: StoryRef): Promise<TrustedArticle[]> {
  const sources = story.sources.filter((s) => isTrustedUrl(s.url)).slice(0, 6)
  // Why a page did not load is kept for the skip message (27 Dec 2026): a blocked page (HTTP 403), a timeout, a
  // paywall and a report that is too short were one fixed sentence before, and 8 of 9 sports attempts ended there.
  const whys = sources.map(() => ({}) as { reason?: string })
  const loaded = await Promise.all(sources.map((s, i) => fetchTrustedArticle(s.url, whys[i])))
  const complete = loaded
    .filter((r): r is TrustedArticle => !!r && !r.paywalled && r.wordCount >= MIN_REPORT_WORDS)
    .sort((a, b) => b.wordCount - a.wordCount)
  // One report per publisher.
  const seen = new Set<string>()
  const distinct = complete.filter((r) => (seen.has(r.publisher.key) ? false : (seen.add(r.publisher.key), true)))
  const picked = distinct.slice(0, MAX_REPORTS)
  const total = picked.reduce((n, r) => n + r.wordCount, 0)
  if (picked.length === 0 || total < MIN_TOTAL_WORDS) {
    const detail = unreadableDetail(
      sources.map((s, i) => ({ url: s.url, reason: whys[i].reason, wordCount: loaded[i]?.wordCount, paywalled: loaded[i]?.paywalled })),
      { minWords: MIN_REPORT_WORDS, usableWords: total, minTotal: MIN_TOTAL_WORDS }
    )
    throw new SkipStory(
      `The publishers’ full articles could not be read (paywall, blocked or too short), so the story was skipped instead of guessing.${detail ? ` [${detail}]` : ''}`,
      'unreadable'
    )
  }
  return picked
}

const MIN_DOCUMENT_WORDS = 120

function pageTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return m ? m[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : ''
}
const MAX_DOCUMENT_WORDS = 2500

/**
 * Official documents the reports link to (owner request 24 Dec 2026: articles are built on primary material). Web
 * pages on government, court, regulator and exchange sites are read; PDFs are cited but not read. At most two.
 */
async function gatherDocuments(reports: TrustedArticle[]): Promise<PrimaryDocument[]> {
  const candidates = documentCandidates(reports.flatMap((r) => r.links)).filter((c) => !c.pdf)
  const loaded = await Promise.all(
    candidates.map(async (c): Promise<PrimaryDocument | null> => {
      const page = await fetchText(c.url, 8000)
      // The page must still be an official one after redirects.
      if (!page || !isPrimarySourceUrl(page.finalUrl) || /^\s*%PDF/.test(page.text)) return null
      const doc = extractArticle(page.text, page.finalUrl)
      if (doc.wordCount < MIN_DOCUMENT_WORDS) return null
      const words = doc.text.split(/\s+/)
      return {
        url: page.finalUrl,
        host: new URL(page.finalUrl).hostname.replace(/^www\./, ''),
        title: (pageTitle(page.text) || c.text || '').slice(0, 200),
        text: words.length > MAX_DOCUMENT_WORDS ? `${words.slice(0, MAX_DOCUMENT_WORDS).join(' ')} …` : doc.text,
        wordCount: Math.min(doc.wordCount, MAX_DOCUMENT_WORDS),
      }
    }),
  )
  return loaded.filter((d): d is PrimaryDocument => !!d).slice(0, 2)
}

interface Verified {
  article: RewrittenArticle
  content: string
  faqs: { question: string; answer: string }[]
  report: QualityReport
  attempts: number
  sourceText: string
  /** Pre-publication audit of this draft (null when switched off). */
  audit: AuditResult | null
  /** The model's claim-by-claim findings after verification (null when that pass failed). */
  llm: LlmFindings | null
}

export async function rewriteVerified(
  story: StoryRef,
  reports: TrustedArticle[],
  documents: PrimaryDocument[],
  primaryKind: PrimaryKind,
  opts: PipelineOptions,
  mode: AuditMode,
): Promise<Verified> {
  const dateLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date())
  // The date line is part of what the model may rely on, so day-of-month figures are not flagged as invented.
  const sourceText = [story.title, dateLabel, ...documents.map((d) => `${d.title}\n${d.text}`), ...reports.flatMap((r) => [r.text, r.description ?? ''])].join('\n\n')
  const input = {
    headline: story.title,
    reports: reports.map((r) => ({
      publisherName: r.publisher.name,
      url: r.finalUrl,
      headline: story.sources.find((s) => s.url === r.finalUrl)?.title ?? story.title,
      text: r.text,
    })),
    documents: documents.map((d) => ({ host: d.host, title: d.title, text: d.text })),
    primaryKind,
    categories: opts.categories.map((c) => ({ slug: c.slug, name: c.name })),
    wordLength: opts.wordLength,
    faqCount: opts.faqCount,
    trendTerm: story.trendTerm ?? null,
    dateLabel,
    minWords: MIN_NEWS_WORD_LENGTH,
    ...(opts.extraRules?.length ? { extraRules: opts.extraRules } : {}),
  }

  let retry: { previousRaw: string; issues: string[] } | undefined
  let last: QualityReport | null = null
  let best: Verified | null = null
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { article, raw } = await rewriteArticle(input, retry)
    const content = sanitizeArticleHtml(article.content)
    // Weak FAQs (repeating the body, a figure the body does not give, "the reports do not say") are dropped, not sent back.
    const faqs = filterFaqs(sanitizeFaqs(article.faqs) ?? [], htmlToText(content), opts.faqCount).faqs
    const publisherNames = reports.map((r) => r.publisher.name)
    const report = assessArticle({
      title: article.title,
      contentHtml: content,
      faqs,
      sourceText,
      focusKeyword: article.focusKeyword,
      seoTitle: article.seoTitle,
      seoDescription: article.seoDescription,
      minWords: MIN_NEWS_WORD_LENGTH,
      publisherNames,
    })
    // Talk about "the reports" and a generic "what it means" section send the draft back too (contentFix.ts).
    const extra = draftIssues(content, faqs, [article.title, article.seoTitle ?? '', article.excerpt ?? '', article.seoDescription ?? ''])
    // 30 Dec 2026 watch: "Francis Halzen, a leading neutrino scientist and Nobel laureate", with no such honour in the material.
    const honours = honoursNotInSource(`${article.title}\n${htmlToText(content)}\n${faqs.map((f) => f.answer).join('\n')}`, sourceText)
    if (honours.length > 0) extra.push(`The article gives someone an honour the material never gives (${honours.join(', ')}). Describe people only with the posts and honours the material states.`)
    if (extra.length > 0) {
      report.blocking.push(...extra)
      report.ok = false
    }
    if (!report.ok) {
      last = report
      retry = { previousRaw: raw, issues: report.blocking }
      continue
    }

    // Pre-publication audit: the code checks plus a claim-by-claim pass against the reports.
    let audit: AuditResult | null = null
    let llm: LlmFindings | null = null
    if (mode !== 'off') {
      const bodyText = htmlToText(content)
      const articleText = `${bodyText}\n${faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`
      llm = verifyFindings(
        await runLlmAudit({
          title: article.title,
          articleText: bodyText,
          faqs,
          reports: [...documents.map((d) => ({ publisherName: `Official document (${d.host})`, text: `${d.title}\n${d.text}` })), ...reports.map((r) => ({ publisherName: r.publisher.name, text: r.text }))],
          seoTitle: article.seoTitle,
          seoDescription: article.seoDescription,
          focusKeyword: article.focusKeyword,
        }),
        articleText,
        sourceText,
      )
      audit = auditArticle({
        title: article.title,
        contentHtml: content,
        faqs,
        sourceText,
        publisherNames,
        seoTitle: article.seoTitle,
        seoDescription: article.seoDescription,
        focusKeyword: article.focusKeyword,
        quality: report,
        llm,
      })
    }

    const candidate: Verified = { article, content, faqs, report, attempts: attempt, sourceText, audit, llm }
    // Nothing to fix, or the audit is only being recorded: this draft goes on.
    if (!audit || audit.decision === 'PUBLISH' || mode === 'log') return candidate
    best = !best || !best.audit ? candidate : betterAudit(best.audit, audit) === audit ? candidate : best
    if (attempt < 2) {
      const issues = retryIssues(audit)
      retry = { previousRaw: raw, issues: issues.length ? issues : audit.reasons }
      continue
    }
    return best
  }
  // The second draft failed the quality checks: keep the first one if it passed them (it is held for an editor).
  if (best) return best
  throw new SkipStory(`Rejected by the fact check after a retry: ${last?.blocking.join(' ') ?? 'unknown reason'}`)
}

type Cover = {
  url: string
  publicId: string
  alt: string
  creditHtml: string
  kind: 'commons' | 'publisher' | 'generated'
  logoApplied: boolean
}

/** A short, key-free reason for logs and the admin screen. */
function reasonOf(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/sk-[A-Za-z0-9_-]+/g, '[key]').replace(/\s+/g, ' ').slice(0, 160)
}

/** Why each cover step was skipped or failed, so a story without a cover says why. */
async function pickCover(
  mode: ImageMode,
  article: RewrittenArticle,
  reports: TrustedArticle[],
  uploadedBy: string,
  notes: string[]
): Promise<Cover | null> {
  const licensed = async (): Promise<Cover | null> => {
    const subjects = article.imageSubjects.length ? article.imageSubjects : [article.focusKeyword || article.title]
    const img = await searchCommonsImage(subjects)
    if (!img) {
      notes.push('Wikimedia: no licensed match')
      return null
    }
    const oldYear = staleCaptionYear(cleanCaption(img.title), article.title)
    if (oldYear) {
      notes.push(`Wikimedia: the match is a ${oldYear} photo of another event, not used`)
      return null
    }
    try {
      // A portrait photo of a person is padded to 16:9, not cropped (see PORTRAIT_SHAPE in images.ts).
      const stored = await storeImage(img.url, uploadedBy, { pad: img.portrait })
      return { ...stored, alt: cleanCaption(img.title).slice(0, 190) || article.imageAlt, creditHtml: coverNoteHtml('commons'), kind: 'commons' }
    } catch (e) {
      notes.push(`Wikimedia: ${reasonOf(e)}`)
      return null
    }
  }

  // The news photo: the picture the publisher itself used for the story (credited to the publisher).
  // A logo, a placeholder or the publisher's site-wide share image is never a news photo, and neither is
  // a picture with a media brand's logo, watermark or credit stamp printed on it (a vision check, before
  // the upload). When one candidate fails, the page's other candidates and the other publishers' pictures
  // are tried; if none is clean the chain moves on to Wikimedia and the AI illustration.
  const newsPhoto = async (): Promise<Cover | null> => {
    const checkLogos = logoCheckEnabled(process.env.NEWS_COVER_LOGO_CHECK)
    const seen = new Set<string>()
    let checks = 0
    for (const r of reports) {
      const who = r.publisher.name
      const candidates = r.imageCandidates.slice(0, MAX_PICTURES_PER_REPORT)
      if (candidates.length === 0) {
        notes.push(`${who}: no photo on the page`)
        continue
      }
      const siteImage = await publisherSiteImage(r.publisher)
      for (const url of candidates) {
        const key = imageKey(url)
        if (key) {
          if (seen.has(key)) continue
          seen.add(key)
        }
        if (looksLikePlaceholderImage(url)) {
          notes.push(`${who}: logo or placeholder`)
          continue
        }
        if (isSiteDefaultImage(url, siteImage)) {
          notes.push(`${who}: site-wide share image, not a news photo`)
          continue
        }
        if (checkLogos) {
          if (checks >= MAX_LOGO_CHECKS) {
            notes.push('Publisher photos: logo-check limit reached, no more pictures tried')
            return null
          }
          checks++
          const verdict = await checkImageForBrandLogo(url)
          if ('error' in verdict) {
            notes.push(`${who}: logo check could not run (${verdict.error}), picture not used`)
            continue
          }
          if (verdict.hasLogo) {
            notes.push(`${who}: brand logo on the picture (${verdict.marks.join(', ').slice(0, 80)}), picture not used`)
            continue
          }
        }
        try {
          const stored = await storeImage(url, uploadedBy)
          // No caption on a publisher's photo (26 Dec 2026 night check): the model's imageAlt describes the picture it imagined, not
          // this photo, so a photo of Donald Trump went out captioned "Suburban American homes". The page then uses the title as alt.
          return { ...stored, alt: '', creditHtml: coverNoteHtml('publisher'), kind: 'publisher' }
        } catch (e) {
          notes.push(`${who}: ${reasonOf(e)}`)
        }
      }
    }
    return null
  }

  const steps = mode === 'source_first' ? [newsPhoto, licensed] : [licensed, newsPhoto]
  for (const step of steps) {
    const cover = await step()
    if (cover) return cover
  }

  // Last resort so a story never goes out without a cover: a clearly labelled illustration. If the image
  // model refuses the story's own prompt (violence, real people), try once more with a neutral one.
  for (const prompt of [coverPromptFor(article.imagePrompt, article.title, article.categorySlug), safeCoverPrompt(article.categorySlug)]) {
    try {
      const stored = await storeImage(await generateCoverImage(prompt), uploadedBy)
      return {
        ...stored,
        alt: article.imageAlt,
        creditHtml: coverNoteHtml('generated'),
        kind: 'generated',
      }
    } catch (e) {
      notes.push(`Illustration: ${reasonOf(e)}`)
    }
  }
  return null
}

async function loadPublished(): Promise<PublishedRow[]> {
  const rows = await db
    .select({ title: articles.title, slug: articles.slug, tags: articles.tags, categoryId: articles.categoryId })
    .from(articles)
    .where(eq(articles.status, 'published'))
    .orderBy(desc(articles.publishedAt))
    .limit(300)
  return rows
}

/**
 * An IANS clip the article is built on (owner 31 Dec 2026, lib/ians/clipLane.ts): the on-camera statement in English is the
 * primary material (given to the writer as a document), and a clean frame of the clip is the cover.
 */
export interface ClipInput {
  statement: ClipStatement
  /** The clip's web video in the site's Blob store (never shown in "Further reading"). */
  videoUrl: string
  /** A frame of the clip for the cover, or none. */
  frameUrl?: string
  portrait?: boolean
}

const CLIP_DOC_HOST = 'video statement'

export async function buildArticleFromStory(story: StoryRef, opts: PipelineOptions, clip?: ClipInput): Promise<BuiltArticle> {
  const reports = await gatherReports(story)
  // Primary material first (owner 24 Dec 2026): an official document the reports link to, or on-record statements by
  // named officials, courts, police, regulators or companies. A story with neither is skipped before any model call.
  // An IANS clip is itself an on-record statement on camera: it goes first, before any official document.
  const official = await gatherDocuments(reports)
  const clipDoc: PrimaryDocument | null = clip
    ? { url: clip.videoUrl, host: CLIP_DOC_HOST, title: clip.statement.headline, text: clipDocumentText(clip.statement), wordCount: clipDocumentText(clip.statement).split(/\s+/).length }
    : null
  const documents = clipDoc ? [clipDoc, ...official].slice(0, 2) : official
  // A statement clip is its own primary material; an event clip (a fire, an accident, a match) is not: the article then needs an
  // official document or on-record statements in the reports, as any article does, and the video only shows the event.
  const eventClip = !!clip && clipKind(clip.statement) === 'event'
  const anchor = clipDoc && !eventClip ? { kind: 'statement' as PrimaryKind } : primaryAnchor({ documents: official, reportTexts: reports.map((r) => r.text) })
  if (!anchor) {
    throw new SkipStory('No primary material: no official document, court order or on-record statement behind this story, so it was skipped (articles are built on primary material, not on other outlets\' reporting).', 'unreadable')
  }
  if (clip) opts = { ...opts, extraRules: [...clipRules(clip.statement), ...(opts.extraRules ?? [])] }
  const mode = parseAuditMode(process.env.NEWS_AUDIT_MODE)
  const { article, content, faqs, report, attempts, sourceText, audit: draftAudit, llm } = await rewriteVerified(story, reports, documents, anchor.kind, opts, mode)

  const categoryId = opts.fixedCategoryId ?? (article.categorySlug ? opts.categories.find((c) => c.slug === article.categorySlug)?.id ?? null : null)
  const tags = finalizeTags(article.tags, article.focusKeyword)
  const finalSeo = finalizeSeo({ title: article.title, seoTitle: article.seoTitle, seoDescription: article.seoDescription, excerpt: article.excerpt })
  // The audit's improved title and description replace the writer's only when the writer's fail the SEO rules and the improved pair passes them.
  const chosen = chooseSeo(finalSeo, llm?.seo, article.focusKeyword)
  const seo = chosen.replaced ? { ...finalSeo, seoTitle: chosen.seoTitle, seoDescription: chosen.seoDescription } : finalSeo

  const coverNotes: string[] = []
  // A clip article's cover is a frame of the clip itself (with the NewsEdition logo, no credit line: owner 24 Dec 2026).
  let cover: Cover | null = null
  if (clip?.frameUrl) {
    try {
      const stored = await storeImage(clip.frameUrl, opts.uploadedBy, { pad: clip.portrait })
      cover = { ...stored, alt: clip.statement.headline.slice(0, 190), creditHtml: coverNoteHtml('publisher'), kind: 'publisher' }
    } catch (e) {
      coverNotes.push(`Clip frame: ${reasonOf(e)}`)
    }
  }
  cover ??= await pickCover(opts.imageMode, article, reports, opts.uploadedBy, coverNotes)
  if (!cover) console.warn(`No cover image for "${article.title.slice(0, 80)}": ${coverNotes.join(' | ')}`)
  const warnings = [...report.warnings]
  if (cover && !cover.logoApplied) warnings.push('The NewsEdition logo could not be added to the cover image.')

  // Auto-publish is only safe for articles with nothing left to doubt: hold the rest for an editor.
  let holdReason: string | null = null
  if (!cover) holdReason = `no cover image could be saved (${coverNotes.join('; ').slice(0, 300)})`
  else if (report.ungroundedNames.length >= 3) holdReason = `names that are not in the source reports (${report.ungroundedNames.slice(0, 4).join(', ')})`
  // The audit verdict on the text decides; the cover and links only change the SEO and Discover parts of the score.
  // Only a HOLD (or an IMPROVE that doubts a fact or scores under 65) stops the article; see `auditHoldReason`.
  else {
    const auditHold = auditHoldReason(draftAudit, mode)
    if (auditHold) holdReason = auditHold
  }

  const primary: ExternalSource = { name: reports[0].publisher.name, url: reports[0].finalUrl, title: story.sources.find((s) => s.url === reports[0].finalUrl)?.title }
  const others: ExternalSource[] = reports.slice(1).map((r) => ({
    name: r.publisher.name,
    url: r.finalUrl,
    title: story.sources.find((s) => s.url === r.finalUrl)?.title,
  }))
  // The documents the article was built on come first in "Further reading", cited as the documents themselves.
  const docLinks = primaryDocumentLinks([...official.map((d) => ({ url: d.url, text: d.title })), ...reports.flatMap((r) => r.links)])
  const internal = rankInternalCandidates({ title: article.title, tags, categoryId }, await loadPublished())

  const assembled = assembleArticleHtml({
    bodyHtml: content,
    internal,
    primary,
    others,
    documents: docLinks,
    imageCreditHtml: cover?.creditHtml,
  })

  // Last check before the article can go live (owner 24 Dec 2026, "automatic fix kr dena"): the writer has had its one
  // rewrite for these faults inside rewriteVerified; whatever is still wrong keeps the article as a draft (never deleted).
  const gate = publishGate({
    html: assembled.html,
    faqs,
    primaryKind: anchor.kind,
    outletHits: outletAttributions(`${article.title}\n${htmlToText(assembled.html)}\n${faqs.map((f) => `${f.question} ${f.answer}`).join('\n')}`, reports.map((r) => r.publisher.name)),
    photoCover: cover?.kind === 'commons' || cover?.kind === 'publisher',
    summaries: [article.title, article.seoTitle ?? '', article.excerpt ?? '', article.seoDescription ?? ''],
  })
  if (gate.length > 0) {
    console.warn(`Quality gate: "${article.title.slice(0, 80)}" kept as a draft: ${gate.join('; ')}`)
    holdReason ??= `quality gate: ${gate.join('; ')}`
  }

  // Score again now that the links and the cover are known; the findings about the text are the same.
  const finalAudit = draftAudit
    ? auditArticle({
        title: article.title,
        contentHtml: content,
        faqs,
        sourceText,
        publisherNames: reports.map((r) => r.publisher.name),
        seoTitle: seo.seoTitle,
        seoDescription: seo.seoDescription,
        focusKeyword: article.focusKeyword,
        quality: report,
        llm,
        links: { internal: assembled.internalLinks, external: assembled.externalLinks, documents: docLinks.length },
        cover: { kind: cover?.kind ?? 'none', alt: cover?.alt || article.title },
      })
    : null

  return {
    title: article.title,
    content: assembled.html,
    excerpt: seo.excerpt,
    tags,
    faqs: faqs.length ? faqs : null,
    seoTitle: seo.seoTitle,
    seoDescription: seo.seoDescription,
    categoryId,
    coverImage: cover?.url ?? null,
    coverImageAlt: cover?.alt || null,
    coverImagePublicId: cover?.publicId ?? null,
    sourceUrl: reports[0].finalUrl,
    material: { text: sourceText, outlets: reports.map((r) => r.publisher.name) },
    stats: {
      wordCount: report.wordCount,
      attempts,
      internalLinks: assembled.internalLinks,
      externalLinks: assembled.externalLinks,
      imageSource: cover?.kind ?? 'none',
      focusKeyword: article.focusKeyword,
      holdReason,
      warnings,
      sourcesUsed: reports.map((r) => r.publisher.name),
      documentsUsed: official.map((d) => d.url),
      primaryKind: anchor.kind,
      gate,
      audit: finalAudit && mode !== 'off' ? { ...summarizeAudit(finalAudit), decision: draftAudit?.decision ?? finalAudit.decision, mode } : null,
    },
  }
}
