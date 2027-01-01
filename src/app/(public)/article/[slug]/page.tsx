import type { Metadata } from 'next'
import { isFreshBreaking } from '@/lib/news/ticker'
import { notFound } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { db } from '@/lib/db'
import { articles, categories, users, comments } from '@/lib/db/schema'
import { eq, and, desc, ne, gte, or, arrayOverlaps } from 'drizzle-orm'
import { pickReadNext } from '@/lib/readNext'
import { ShareButtons } from '@/components/news/ShareButtons'
import { ViewBeacon } from '@/components/news/ViewBeacon'
import { ArticleCard } from '@/components/news/ArticleCard'
import { NewsletterSignup } from '@/components/news/NewsletterSignup'
import { WhatsAppFollow } from '@/components/news/WhatsAppFollow'
import { GoogleFavorite } from '@/components/news/GoogleFavorite'
import { formatDate, formatIstDateTime } from '@/lib/utils'
import { UP_ELECTION_PATH, isUpElectionStory } from '@/lib/upElection'
import { splitSources, unlinkPublisherLinks } from '@/lib/news/sourcesBlock'
import { cleanCaption, cleanStoredArticle, hasAiCoverLabel, hideAiCoverLabel } from '@/lib/news/contentFix'
import { bioForArticle } from '@/lib/authors'
import {
  siteUrl, SITE_NAME, SITE_LOCALE, TWITTER_HANDLE, pageAlternates, cleanName, authorPath, authorRoleLabel,
  articleTitleField, articleTitleText, articleDescription, newsArticleJsonLd, breadcrumbJsonLd, wasUpdated,
  wordCountOf, sourceCitations,
} from '@/lib/seo'
import { AdSlot } from '@/components/ads/AdSlot'
import { isThinArticle } from '@/lib/thin'
import { adsenseClient, configuredPublisherId, configuredSlotId, splitAfterParagraph } from '@/lib/ads'
import styles from './page.module.scss'
import type { ArticleWithRelations } from '@/types'
import { mediaBase, rewriteHtmlMedia, shareImageUrl } from '@/lib/media/keys'
import { getSetting } from '@/lib/settings'
import { articleVideoKey, parseArticleVideo, videoJsonLd } from '@/lib/ians/clipQueue'

interface Props {
  params: Promise<{ slug: string }>
}

async function getArticle(slug: string) {
  const rows = await db.select({
    id: articles.id, title: articles.title, slug: articles.slug,
    content: articles.content, excerpt: articles.excerpt,
    coverImage: articles.coverImage, coverImageAlt: articles.coverImageAlt,
    coverImagePublicId: articles.coverImagePublicId,
    status: articles.status, isFeatured: articles.isFeatured,
    isBreaking: articles.isBreaking, tags: articles.tags, faqs: articles.faqs,
    seoTitle: articles.seoTitle, seoDescription: articles.seoDescription,
    viewCount: articles.viewCount, publishedAt: articles.publishedAt,
    createdAt: articles.createdAt, updatedAt: articles.updatedAt,
    isAiGenerated: articles.isAiGenerated,
    categoryId: categories.id, categoryName: categories.name,
    categorySlug: categories.slug, categoryColor: categories.color,
    authorId: users.id, authorName: users.name, authorImage: users.image,
    authorBio: users.bio, authorRole: users.role,
  })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(and(eq(articles.slug, slug), eq(articles.status, 'published')))
    .limit(1)

  return rows[0] ?? null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const row = await getArticle(slug)
  if (!row) return { title: 'Article Not Found' }

  const url = `${siteUrl}/article/${slug}`
  // SEO title, or the full headline when the stored SEO title was cut mid-phrase (see articleTitleText).
  const headline = articleTitleText(row.seoTitle, row.title)
  const description = articleDescription({ seoDescription: row.seoDescription, excerpt: row.excerpt, content: row.content })
  const authorName = row.authorName ? cleanName(row.authorName) : null

  return {
    title: articleTitleField(headline),
    description,
    alternates: pageAlternates(url),
    openGraph: {
      type: 'article',
      url,
      siteName: SITE_NAME,
      locale: SITE_LOCALE,
      title: headline,
      description,
      images: row.coverImage ? [{ url: shareImageUrl(row.coverImage, mediaBase()) as string, width: 1200, height: 630, alt: row.coverImageAlt || row.title }] : [],
      publishedTime: row.publishedAt?.toISOString(),
      modifiedTime: (row.updatedAt ?? row.publishedAt)?.toISOString(),
      authors: authorName ? [authorName] : [],
      section: row.categoryName || undefined,
      tags: row.tags || undefined,
    },
    twitter: { card: 'summary_large_image', site: TWITTER_HANDLE, title: headline, description },
    // A short article stays readable but is kept out of Google's index (AdSense "Low-value content", see lib/thin.ts).
    ...(isThinArticle(row.content) && { robots: { index: false, follow: true } }),
  }
}

export async function generateStaticParams() {
  // A test copy of the site (Vercel preview) makes only the newest article pages while it builds, the rest open on the
  // first visit: about 2,000 pages were two thirds of every build's paid minutes. The live site still makes all of them.
  if (process.env.VERCEL_ENV === 'preview') {
    return db.select({ slug: articles.slug }).from(articles).where(eq(articles.status, 'published')).orderBy(desc(articles.publishedAt)).limit(20)
  }
  const rows = await db.select({ slug: articles.slug }).from(articles).where(eq(articles.status, 'published'))
  return rows.map((r) => ({ slug: r.slug }))
}

export const revalidate = false

export default async function ArticlePage({ params }: Props) {
  const { slug } = await params
  const row = await getArticle(slug)
  if (!row) notFound()

  const article: ArticleWithRelations = {
    id: row.id, title: row.title, slug: row.slug, content: row.content,
    excerpt: row.excerpt, coverImage: row.coverImage, coverImageAlt: row.coverImageAlt,
    coverImagePublicId: row.coverImagePublicId, status: row.status as 'published',
    isFeatured: row.isFeatured, isBreaking: row.isBreaking, tags: row.tags,
    faqs: row.faqs, seoTitle: row.seoTitle, seoDescription: row.seoDescription,
    viewCount: row.viewCount, publishedAt: row.publishedAt,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    category: row.categoryId ? { id: row.categoryId, name: row.categoryName!, slug: row.categorySlug!, color: row.categoryColor! } : null,
    author: row.authorId ? { id: row.authorId, name: row.authorName!, image: row.authorImage } : null,
  }

  // Card fields for the sidebar's related stories and the Read next block.
  const cardFields = {
    id: articles.id, title: articles.title, slug: articles.slug,
    excerpt: articles.excerpt, coverImage: articles.coverImage,
    coverImageAlt: articles.coverImageAlt, coverImagePublicId: articles.coverImagePublicId,
    content: articles.content, status: articles.status, isFeatured: articles.isFeatured,
    isBreaking: articles.isBreaking, tags: articles.tags, seoTitle: articles.seoTitle,
    seoDescription: articles.seoDescription, viewCount: articles.viewCount,
    publishedAt: articles.publishedAt, createdAt: articles.createdAt, updatedAt: articles.updatedAt,
    categoryId: categories.id, categoryName: categories.name, categorySlug: categories.slug, categoryColor: categories.color,
    authorId: users.id, authorName: users.name, authorImage: users.image,
  }

  // Read next (25 Dec 2026): stories of the last 10 days that share this article's topic tags or category; lib/readNext.ts ranks them.
  const tagList = (row.tags ?? []).filter(Boolean)
  const readNextSince = new Date((row.publishedAt ?? new Date()).getTime() - 10 * 24 * 60 * 60 * 1000)

  // Fetch related articles, Read next candidates, the newest stories (Read next fill) & approved comments in parallel
  const [related, readNextPool, latestPool, approvedComments] = await Promise.all([
    db.select(cardFields)
      .from(articles)
      .leftJoin(categories, eq(articles.categoryId, categories.id))
      .leftJoin(users, eq(articles.authorId, users.id))
      .where(and(
        eq(articles.status, 'published'),
        ne(articles.slug, slug),
        row.categoryId ? eq(articles.categoryId, row.categoryId) : undefined,
      ))
      .orderBy(desc(articles.publishedAt))
      .limit(3),

    db.select(cardFields)
      .from(articles)
      .leftJoin(categories, eq(articles.categoryId, categories.id))
      .leftJoin(users, eq(articles.authorId, users.id))
      .where(and(
        eq(articles.status, 'published'),
        ne(articles.slug, slug),
        gte(articles.publishedAt, readNextSince),
        or(
          row.categoryId ? eq(articles.categoryId, row.categoryId) : undefined,
          tagList.length ? arrayOverlaps(articles.tags, tagList) : undefined,
        ),
      ))
      .orderBy(desc(articles.publishedAt))
      .limit(24),

    // Newest stories of any section: tops Read next up when the topic and section picks are too few (a story in a
    // thin section with no shared tags had no Read next block and linked to no other story, 27 Dec 2026).
    db.select(cardFields)
      .from(articles)
      .leftJoin(categories, eq(articles.categoryId, categories.id))
      .leftJoin(users, eq(articles.authorId, users.id))
      .where(and(eq(articles.status, 'published'), ne(articles.slug, slug)))
      .orderBy(desc(articles.publishedAt))
      .limit(40),

    db.select({
      id: comments.id, content: comments.content, createdAt: comments.createdAt,
      guestName: comments.guestName, userId: comments.userId,
      userName: users.name, userImage: users.image,
    })
      .from(comments)
      .leftJoin(users, eq(comments.userId, users.id))
      .where(and(eq(comments.articleId, row.id), eq(comments.status, 'approved')))
      .orderBy(desc(comments.createdAt))
      .limit(50),
  ])

  // The sidebar's three stories are not repeated below the article unless too few others are left.
  const relatedIds = new Set(related.map((r) => r.id))
  const freshPool = readNextPool.filter((r) => !relatedIds.has(r.id))
  const readNext = pickReadNext(
    { slug, title: row.title, tags: row.tags, categoryId: row.categoryId },
    freshPool.length >= 4 ? freshPool : readNextPool,
    4,
    latestPool,
    relatedIds,
  )

  const articleUrl = `${siteUrl}/article/${slug}`
  const showUpdated = wasUpdated(article.publishedAt, article.updatedAt)

  // Sources and image credit are shown small, at the very bottom of the page. Older AI articles also link
  // publisher names inside the text; those links are dropped here (the same links are in the sources block).
  const { body: storedBody, sources: storedSources } = splitSources(article.content)
  // The AI-illustration line is kept in the stored HTML (social posts read it) but not shown on the site (owner 24 Dec 2026).
  const rawBody = hideAiCoverLabel(storedBody)
  const sourcesHtml = /<a\b|<p\b|<li\b/i.test(hideAiCoverLabel(storedSources).replace(/<div[^>]*>|<\/div>/gi, '')) ? hideAiCoverLabel(storedSources) : ''
  // An illustrated cover shows no real moment, so its description is not printed under it as if it were a photo's caption, nor
  // given to readers' screen readers or to Google as one (1 Jan 2027: "State officials and ministers gathered in Delhi to sign ...").
  const caption = hasAiCoverLabel(article.content) ? '' : cleanCaption(article.coverImageAlt)
  // AI articles published before 24 Dec 2026 carry template faults the AdSense review found: literal "\n", "the reports
  // do not mention" lines, FAQs that repeat or contradict the text, and a related-reading block of unrelated stories
  // (newer articles use the heading "More on this story"). They are cleaned when the page is built (lib/news/contentFix.ts).
  const cleaned = row.isAiGenerated ? cleanStoredArticle({ content: rawBody, faqs: article.faqs ?? null }, { dropRelated: true }) : null
  const splitBody = cleaned?.content ?? rawBody
  const contentHtml = rewriteHtmlMedia(row.isAiGenerated ? unlinkPublisherLinks(splitBody) : splitBody, mediaBase())
  const authorBio = bioForArticle(row.authorBio, row.categoryName)

  // Manual AdSense units (each renders only when its slot ID env var is set; see lib/ads.ts).
  const adClient = adsenseClient(configuredPublisherId())
  const inArticleSlot = configuredSlotId('inArticle')
  const afterArticleSlot = configuredSlotId('afterArticle')
  const sidebarSlot = configuredSlotId('sidebar')
  const contentParts = adClient && inArticleSlot ? splitAfterParagraph(contentHtml) : null

  const jsonLd = newsArticleJsonLd({
    slug,
    title: article.title,
    excerpt: article.excerpt || article.seoDescription,
    coverImage: article.coverImage,
    coverImageAlt: caption || article.title,
    publishedAt: article.publishedAt,
    updatedAt: article.updatedAt,
    tags: article.tags,
    category: article.category,
    author: article.author,
    wordCount: wordCountOf(splitBody),
    citations: sourceCitations(sourcesHtml),
  })

  // The statement's video (IANS clip articles, owner 31 Dec 2026; lib/ians/clipQueue.ts): shown in place of the cover picture.
  const clipVideo = parseArticleVideo(await getSetting(articleVideoKey(row.id)).catch(() => null))
  const videoLd = clipVideo ? videoJsonLd(clipVideo, { description: article.excerpt || article.seoDescription || article.title, fallbackThumb: article.coverImage, publishedAt: article.publishedAt }) : null

  const faqs = (cleaned ? cleaned.faqs : article.faqs) ?? []
  const faqLd = faqs.length > 0 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  } : null

  const breadcrumbLd = breadcrumbJsonLd([
    { name: 'Home', url: siteUrl },
    ...(article.category ? [{ name: article.category.name, url: `${siteUrl}/${article.category.slug}` }] : []),
    { name: article.title, url: articleUrl },
  ])

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />
      {faqLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />}
      {videoLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(videoLd) }} />}

      <ViewBeacon slug={article.slug} />
      <div className={styles.page}>
        <article className={styles.article}>
          {/* Breadcrumb */}
          <nav className={styles.breadcrumb} aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            {article.category && (
              <>
                <span aria-hidden="true">›</span>
                <Link href={`/${article.category.slug}`}>{article.category.name}</Link>
              </>
            )}
            <span aria-hidden="true">›</span>
            <span aria-current="page">{article.title}</span>
          </nav>

          {/* Meta */}
          <div className={styles.meta}>
            {article.category && (
              <Link href={`/${article.category.slug}`} className={styles.category} style={{ background: article.category.color }}>
                {article.category.name}
              </Link>
            )}
            {isFreshBreaking(article) && <span className={styles.breaking}>Breaking</span>}
          </div>

          <h1 className={styles.title} data-speakable>{article.title}</h1>
          {article.excerpt && <p className={styles.excerpt} data-speakable>{article.excerpt}</p>}

          <div className={styles.byline}>
            {article.author && (
              <Link href={authorPath(article.author)} className={styles.author}>
                <div className={styles.authorAvatar}>
                  {article.author.image ? (
                    <Image src={article.author.image} alt={cleanName(article.author.name)} width={40} height={40} />
                  ) : <span aria-hidden="true">{cleanName(article.author.name).charAt(0).toUpperCase()}</span>}
                </div>
                <div>
                  <span className={styles.authorName}>{cleanName(article.author.name)}</span>
                  {article.publishedAt && (
                    <time className={styles.date} dateTime={article.publishedAt.toISOString()}>
                      {formatIstDateTime(article.publishedAt)}
                    </time>
                  )}
                  {showUpdated && article.updatedAt && (
                    <time className={styles.date} dateTime={article.updatedAt.toISOString()}>
                      Updated {formatIstDateTime(article.updatedAt)}
                    </time>
                  )}
                </div>
              </Link>
            )}
            <ShareButtons title={article.title} url={articleUrl} />
          </div>

          {/* The statement on video (IANS clip articles), else the cover image */}
          {clipVideo ? (
            <figure className={styles.clipVideo}>
              <video
                controls
                playsInline
                preload="none"
                poster={clipVideo.poster ?? article.coverImage ?? undefined}
                width={clipVideo.width ?? 540}
                height={clipVideo.height ?? 960}
                className={styles.clipVideoPlayer}
              >
                <source src={clipVideo.video} type="video/mp4" />
              </video>
              <figcaption>
                Watch: {clipVideo.title}
                {clipVideo.youtubeId && (
                  <>
                    {' '}· <a href={`https://www.youtube.com/shorts/${clipVideo.youtubeId}`} target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
                  </>
                )}
                {' '}· <Link href="/videos">More videos</Link>
              </figcaption>
            </figure>
          ) : article.coverImage && (
            <figure className={styles.coverImage}>
              <Image
                src={article.coverImage}
                alt={caption || article.title}
                width={1200}
                height={630}
                sizes="(max-width: 768px) 100vw, (max-width: 1280px) 75vw, 800px"
                priority
                className={styles.img}
              />
              {caption && <figcaption>{caption}</figcaption>}
            </figure>
          )}

          {/* Content (with one in-article ad after the 2nd paragraph on longer stories) */}
          {contentParts && adClient && inArticleSlot ? (
            <div className={`article-content ${styles.content}`}>
              <div dangerouslySetInnerHTML={{ __html: contentParts[0] }} />
              <AdSlot client={adClient} slot={inArticleSlot} />
              <div dangerouslySetInnerHTML={{ __html: contentParts[1] }} />
            </div>
          ) : (
            <div
              className={`article-content ${styles.content}`}
              dangerouslySetInnerHTML={{ __html: contentHtml }}
            />
          )}

          <div className={styles.follow}>
            {isUpElectionStory({ title: article.title, tags: article.tags }) && (
              <Link href={UP_ELECTION_PATH} className={styles.topicLink}>UP election 2027: all stories, dates and voter list →</Link>
            )}
            <GoogleFavorite />
          </div>

          {adClient && afterArticleSlot && <AdSlot client={adClient} slot={afterArticleSlot} />}

          {/* Read next: more on the same topic, right where a reader finishes (phones do not show the sidebar) */}
          {readNext.length > 0 && (
            <section className={styles.readNext} aria-label="Read next">
              <p className={styles.readNextTitle} role="heading" aria-level={2}>Read next</p>
              <div className={styles.readNextGrid}>
                {readNext.map((r) => (
                  <ArticleCard key={r.id} article={{
                    ...r,
                    status: r.status as 'published',
                    category: r.categoryId ? { id: r.categoryId, name: r.categoryName!, slug: r.categorySlug!, color: r.categoryColor! } : null,
                    author: r.authorId ? { id: r.authorId, name: r.authorName!, image: r.authorImage } : null,
                  }} variant="compact" />
                ))}
              </div>
            </section>
          )}

          {/* Author box: who published this, with a link to the full profile */}
          {article.author && (
            <aside className={styles.authorBox} aria-label={row.isAiGenerated ? 'Published by' : 'About the author'}>
              <div className={styles.authorAvatar}>
                {article.author.image ? (
                  <Image src={article.author.image} alt={cleanName(article.author.name)} width={40} height={40} />
                ) : <span aria-hidden="true">{cleanName(article.author.name).charAt(0).toUpperCase()}</span>}
              </div>
              <div className={styles.authorBoxText}>
                <p className={styles.authorBoxLabel}>{row.isAiGenerated ? 'Published by' : 'About the author'}</p>
                <Link href={authorPath(article.author)} className={styles.authorBoxName}>
                  {cleanName(article.author.name)}
                </Link>
                <span className={styles.authorBoxRole}>{authorRoleLabel(row.authorRole, article.author.name)}</span>
                {authorBio && <p className={styles.authorBoxBio}>{authorBio}</p>}
                <Link href={authorPath(article.author)} className={styles.authorBoxMore}>
                  More articles by {cleanName(article.author.name)}
                </Link>
              </div>
            </aside>
          )}

          {/* Tags */}
          {article.tags && article.tags.length > 0 && (
            <div className={styles.tags}>
              <span className={styles.tagsLabel}>Tags:</span>
              {article.tags.map((tag) => (
                <Link key={tag} href={`/search?q=${encodeURIComponent(tag)}`} className={styles.tag}>{tag}</Link>
              ))}
            </div>
          )}

          {/* FAQ */}
          {faqs.length > 0 && (
            <section className={styles.faqSection} aria-label="Frequently asked questions">
              <h2 className={styles.faqTitle}>Frequently Asked Questions</h2>
              <div className={styles.faqList}>
                {faqs.map((faq, i) => (
                  <details key={i} className={styles.faqItem}>
                    <summary className={styles.faqQuestion}>{faq.question}</summary>
                    <p className={styles.faqAnswer}>{faq.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          )}

          <div className={styles.shareBottom}>
            <ShareButtons title={article.title} url={articleUrl} />
          </div>

          <div className={styles.newsletterWrap}>
            <WhatsAppFollow />
          </div>

          <div className={styles.newsletterWrap}>
            <NewsletterSignup />
          </div>

          {sourcesHtml && (
            <aside
              className={styles.sources}
              aria-label="Sources and image credits"
              dangerouslySetInnerHTML={{ __html: sourcesHtml }}
            />
          )}
        </article>

        <aside className={styles.sidebar} aria-label="Article sidebar">
          {adClient && sidebarSlot && <AdSlot client={adClient} slot={sidebarSlot} className={styles.sidebarAd} />}
          {related.length > 0 && (
            <div className={styles.sidebarCard}>
              <h3 className={styles.sidebarTitle}>Related Stories</h3>
              <div className={styles.relatedList}>
                {related.map((r) => (
                  <ArticleCard key={r.id} article={{
                    ...r,
                    status: r.status as 'published',
                    category: r.categoryId ? { id: r.categoryId, name: r.categoryName!, slug: r.categorySlug!, color: r.categoryColor! } : null,
                    author: r.authorId ? { id: r.authorId, name: r.authorName!, image: r.authorImage } : null,
                  }} variant="compact" />
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Comments */}
      <section className={styles.commentsSection} aria-label="Comments">
        <div className={styles.commentsInner}>
          <h2 className={styles.commentsTitle}>
            Comments ({approvedComments.length})
          </h2>
          <CommentForm articleId={article.id} />
          <div className={styles.commentsList}>
            {approvedComments.map((c) => (
              <div key={c.id} className={styles.comment}>
                <div className={styles.commentAvatar}>
                  {c.userImage ? (
                    <Image src={c.userImage} alt={c.userName || ''} width={36} height={36} />
                  ) : (c.userName || c.guestName || 'A').charAt(0).toUpperCase()}
                </div>
                <div className={styles.commentBody}>
                  <div className={styles.commentMeta}>
                    <span className={styles.commentAuthor}>{c.userName || c.guestName || 'Anonymous'}</span>
                    <time className={styles.commentDate}>{formatDate(c.createdAt)}</time>
                  </div>
                  <p className={styles.commentContent}>{c.content}</p>
                </div>
              </div>
            ))}
            {approvedComments.length === 0 && (
              <p className={styles.noComments}>Be the first to comment!</p>
            )}
          </div>
        </div>
      </section>
    </>
  )
}

// Inline comment form (client component)
import { CommentFormInline as CommentForm } from './CommentForm'
