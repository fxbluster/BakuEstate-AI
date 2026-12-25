export interface ApifyTikTokCommentItem {
  cid?: string | number;
  id?: string | number;
  text?: string;
  uniqueId?: string;
  authorMeta?: {
    name?: string;
    nickName?: string;
  };
  diggCount?: number;
  createTime?: number;
  createTimeISO?: string;
}

export interface NormalizedTikTokComment {
  agency_id: string;
  publication_id: string;
  platform_comment_id: string;
  author_handle: string;
  comment_text: string;
  like_count: number;
  is_intent_lead: boolean;
  created_at: string;
}

export const DEFAULT_OWN_TIKTOK_HANDLES = new Set([
  "baku.serfeli.evler",
  "bakuestate.official",
  "bakuestate.premium",
  "baku.estate.vip",
]);

export const APIFY_ACTOR_ID = "clockworks~tiktok-comments-scraper";
export const MAX_APIFY_VIDEOS_PER_SYNC = 5;

export function shouldTriggerApifyComments(
  prevCount: number,
  nextCount: number,
  force = false
): boolean {
  if (force) return nextCount > 0;
  return nextCount > prevCount && nextCount > 0;
}

function toIsoTimestamp(item: ApifyTikTokCommentItem): string {
  if (typeof item.createTimeISO === "string" && item.createTimeISO.trim()) {
    const parsed = new Date(item.createTimeISO);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  if (typeof item.createTime === "number" && Number.isFinite(item.createTime)) {
    const ms = item.createTime > 1e12 ? item.createTime : item.createTime * 1000;
    const parsed = new Date(ms);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

export function normalizeApifyTikTokComments(params: {
  items: ApifyTikTokCommentItem[];
  agencyId: string;
  publicationId: string;
  ownHandles?: Set<string>;
}): NormalizedTikTokComment[] {
  const own = params.ownHandles ?? DEFAULT_OWN_TIKTOK_HANDLES;
  const seenIds = new Set<string>();
  const out: NormalizedTikTokComment[] = [];

  for (const raw of params.items) {
    if (!raw || typeof raw !== "object") continue;
    const commentId = String(raw.cid ?? raw.id ?? "").trim();
    const text = String(raw.text ?? "").trim();
    if (!commentId || !text) continue;
    if (seenIds.has(commentId)) continue;

    const handleRaw = String(
      raw.uniqueId ?? raw.authorMeta?.name ?? ""
    )
      .trim()
      .replace(/^@/, "");
    const handleLower = handleRaw.toLowerCase();
    if (handleLower && own.has(handleLower)) {
      continue;
    }

    seenIds.add(commentId);
    out.push({
      agency_id: params.agencyId,
      publication_id: params.publicationId,
      platform_comment_id: commentId,
      author_handle: handleRaw || "unknown",
      comment_text: text,
      like_count: Math.max(0, Number(raw.diggCount || 0) || 0),
      is_intent_lead: false,
      created_at: toIsoTimestamp(raw),
    });
  }

  return out;
}

export async function fetchTikTokCommentsViaApify(params: {
  videoUrl: string;
  expectedCount: number;
  apiToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<ApifyTikTokCommentItem[]> {
  const token = (params.apiToken ?? process.env.APIFY_API_TOKEN ?? "").trim();
  if (!token) return [];
  const videoUrl = params.videoUrl.trim();
  if (!videoUrl) return [];

  const fetchFn = params.fetchImpl ?? fetch;
  const commentsPerPost = Math.min(
    100,
    Math.max(20, Math.ceil(params.expectedCount) + 10)
  );
  const endpoint = `https://api.apify.com/v2/acts/${APIFY_ACTOR_ID}/run-sync-get-dataset-items?token=${encodeURIComponent(
    token
  )}`;

  const res = await fetchFn(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      postURLs: [videoUrl],
      commentsPerPost,
      maxRepliesPerComment: 5,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Apify HTTP ${res.status}`);
  }

  const data = (await res.json().catch(() => [])) as unknown;
  return Array.isArray(data) ? (data as ApifyTikTokCommentItem[]) : [];
}

export interface TikTokCommentSyncTarget {
  publicationId: string;
  videoUrl: string;
  expectedCount: number;
}

export async function syncTikTokCommentsForPublications(params: {
  supabase: {
    from: (table: string) => {
      upsert: (
        rows: NormalizedTikTokComment[],
        opts: { onConflict: string; ignoreDuplicates?: boolean }
      ) => PromiseLike<{ error: { message: string } | null }>;
    };
  };
  agencyId: string;
  targets: TikTokCommentSyncTarget[];
  apiToken?: string;
  fetchImpl?: typeof fetch;
  maxVideos?: number;
}): Promise<{
  triggeredCount: number;
  syncedCount: number;
  errors: string[];
}> {
  const token = (params.apiToken ?? process.env.APIFY_API_TOKEN ?? "").trim();
  if (!token || params.targets.length === 0) {
    return { triggeredCount: 0, syncedCount: 0, errors: [] };
  }

  const cap = params.maxVideos ?? MAX_APIFY_VIDEOS_PER_SYNC;
  const batch = params.targets.slice(0, Math.max(1, cap));
  let triggeredCount = 0;
  let syncedCount = 0;
  const errors: string[] = [];

  for (const target of batch) {
    triggeredCount += 1;
    try {
      const items = await fetchTikTokCommentsViaApify({
        videoUrl: target.videoUrl,
        expectedCount: target.expectedCount,
        apiToken: token,
        fetchImpl: params.fetchImpl,
      });
      const normalized = normalizeApifyTikTokComments({
        items,
        agencyId: params.agencyId,
        publicationId: target.publicationId,
      });
      if (normalized.length === 0) continue;

      // ignoreDuplicates: true preserves any existing replied_at / suggested_reply
      const { error } = await params.supabase
        .from("social_comments")
        .upsert(normalized, {
          onConflict: "publication_id,platform_comment_id",
          ignoreDuplicates: true,
        });

      if (error) {
        errors.push(`apify_db:${target.publicationId}:${error.message}`);
      } else {
        syncedCount += normalized.length;
      }
    } catch (err) {
      errors.push(
        `apify:${target.publicationId}:${err instanceof Error ? err.message : "unknown"}`
      );
    }
  }

  return { triggeredCount, syncedCount, errors };
}
