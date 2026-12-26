"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Video,
  X,
} from "lucide-react";
import { buildShareCaption, formatAzn } from "@/lib/format";
import { resolveClientCoverSrc, resolveClientVideoSrc } from "@/lib/r2-media-client";
import type { ActiveChannelNiche, Listing, RenderVersion } from "@/lib/types";

export interface SharePackTarget {
  binaId: string;
  niche: ActiveChannelNiche;
  accountHandle: string;
  title?: string;
  priceAzn?: number | null;
  isInfoDay?: boolean;
  infoTopic?: string | null;
}

export function SharePackModal({
  target,
  onClose,
}: {
  target: SharePackTarget | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [render, setRender] = useState<RenderVersion | null>(null);
  const [caption, setCaption] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!target) return;
    let active = true;
    setLoading(true);
    setError(null);
    setCopied(false);
    setListing(null);
    setRender(null);
    setCaption(
      `📍 ${target.title || `Elan #${target.binaId}`}${
        target.priceAzn ? `\n💰 Qiymət: ${target.priceAzn.toLocaleString()} AZN` : ""
      }\n\n📲 Ətraflı məlumat və baxış üçün şərhə 'EV' yazın, DM göndərin və ya WhatsApp-a yazın: +994 99 101 41 59\n\n#bakıevlər #mənzilsatışı #daşınmazəmlak #bakuestate`
    );

    if (!target.binaId) {
      setLoading(false);
      setCaption(
        `📌 ${target.infoTopic || "Bakı Əmlak Məlumat Videosu"}\n\n📲 Ətraflı məlumat və suallar üçün şərhə yazın, DM göndərin və ya WhatsApp-a yazın: +994 99 101 41 59\n\n#bakıevlər #əmlakməlumatı #daşınmazəmlak #bakuestate`
      );
      return;
    }

    fetch(`/api/dashboard/share-pack?bina_id=${encodeURIComponent(target.binaId)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json: { ok?: boolean; listing?: Listing; render?: RenderVersion | null; error?: string }) => {
        if (!active) return;
        if (!json.ok || !json.listing) {
          setError(json.error || "Paylaşım paketi yüklənə bilmədi.");
          return;
        }
        setListing(json.listing);
        setRender(json.render ?? null);
        const customCaption = String(
          (
            (json.render as { ab_metadata?: { caption_az?: string } | null } | null)
              ?.ab_metadata
          )?.caption_az || ""
        ).trim();
        setCaption(customCaption || buildShareCaption(json.listing));
      })
      .catch(() => {
        if (active) setError("Şəbəkə xətası: məlumat yüklənmədi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const videoSrc = resolveClientVideoSrc(render) ?? render?.video_cdn_url ?? null;
  const coverSrc = resolveClientCoverSrc(render);
  const videoDownloadUrl = render?.id
    ? `/api/media/render/${encodeURIComponent(render.id)}?download=1`
    : videoSrc
      ? `${videoSrc}${videoSrc.includes("?") ? "&" : "?"}download=1`
      : null;
  const coverDownloadUrl =
    coverSrc && render?.id
      ? `/api/media/render/${encodeURIComponent(render.id)}?kind=cover&download=1`
      : coverSrc
        ? `${coverSrc}${coverSrc.includes("?") ? "&" : "?"}download=1`
        : null;

  const profileDir =
    target.niche === "AFFORDABLE"
      ? "Profile 3"
      : target.niche === "LUXURY"
        ? "Profile 4"
        : "Default";
  const ttTargetUrl = "https://www.tiktok.com/tiktokstudio/upload";
  const igTargetUrl =
    target.niche === "AFFORDABLE"
      ? "https://business.facebook.com/latest/reels_composer/?asset_id=1484385501425918&business_id=1715476346711521&ir_qe_exposed=1&context_ref=CONTENT_CALENDAR"
      : target.niche === "LUXURY"
        ? "https://business.facebook.com/latest/reels_composer/?asset_id=1544937168698724&business_id=1074790555641424&ir_qe_exposed=1&context_ref=CONTENT_CALENDAR"
        : "https://business.facebook.com/latest/reels_composer/?asset_id=1496506846880387&business_id=4704110889812284&ir_qe_exposed=1&context_ref=CONTENT_CALENDAR";
  const bothHref = profileDir
    ? `bakuestate-open://open?profile=${encodeURIComponent(profileDir)}&url=${encodeURIComponent(ttTargetUrl)}&url2=${encodeURIComponent(igTargetUrl)}`
    : ttTargetUrl;

  async function handleCopy() {
    if (!caption) return;
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleContinueClick() {
    if (caption && typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(caption).catch(() => {});
    }
    if (!profileDir) {
      window.open(ttTargetUrl, "_blank", "noopener,noreferrer");
      window.open(igTargetUrl, "_blank", "noopener,noreferrer");
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-pack-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.10] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#F3D999]">
                {target.accountHandle}
              </span>
              <span className="rounded-md border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-[#F2F4F0]">
                #{target.binaId}
              </span>
              {(listing?.price_azn_normalized ?? target.priceAzn) ? (
                <span className="font-mono text-xs font-semibold text-emerald-300">
                  {formatAzn(Number(listing?.price_azn_normalized ?? target.priceAzn))}
                </span>
              ) : null}
            </div>
            <h3
              id="share-pack-title"
              className="mt-1 truncate text-sm font-semibold text-white"
            >
              {listing?.title || target.title || "Paylaşım Paketi"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bağla"
            className="rounded-lg border border-white/[0.12] bg-white/[0.06] p-1.5 text-[#AEB6BE] transition hover:bg-white/[0.10] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B968]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#AEB6BE]">
              <Loader2 className="h-4 w-4 animate-spin text-[#E5B968]" />
              <span>Video, qapaq və mətn hazırlanır...</span>
            </div>
          ) : (
            <>
              {error && (
                <div className="rounded-xl border border-amber-400/35 bg-amber-400/10 p-3 text-xs text-amber-200">
                  {error}
                </div>
              )}
              {Boolean(target.binaId) && (
              <div className="flex flex-col gap-3 rounded-xl border border-white/[0.10] bg-white/[0.045] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  {coverSrc ? (
                    <img
                      src={coverSrc}
                      alt="Video Qapağı"
                      className="h-16 w-10 shrink-0 rounded-lg border border-white/[0.14] bg-[#14171B] object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-[#14171B] text-[#8E969E]">
                      <ImageIcon className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      Video və Qapaq Faylları
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#AEB6BE]">
                      Əvvəl ikisini də yüklə, sonra mətni kopyalayıb davam et.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {videoDownloadUrl ? (
                    <a
                      href={videoDownloadUrl}
                      download={`video_${target.binaId}_v${render?.version_num ?? 1}.mp4`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <Video className="h-3.5 w-3.5" />
                      <span>Videonu Yüklə</span>
                      <Download className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="text-[11px] text-amber-300">Video yoxdur</span>
                  )}

                  {coverDownloadUrl ? (
                    <a
                      href={coverDownloadUrl}
                      download={`cover_${target.binaId}_v${render?.version_num ?? 1}.png`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/[0.12] px-3 py-2 text-xs font-semibold text-[#F3D999] transition hover:bg-[#E5B968]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B968]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>Qapağı Yüklə</span>
                      <Download className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="text-[11px] text-[#8E969E]">Qapaq yoxdur</span>
                  )}
                </div>
              </div>
              )}

              {Boolean(render?.ab_metadata && typeof (render.ab_metadata as Record<string, unknown>).source_note === "string") && (
                <p className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-100/90">
                  {String((render?.ab_metadata as Record<string, unknown>).source_note)}
                </p>
              )}

              {/* Caption */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="share-pack-caption"
                    className="text-xs font-semibold text-[#F2F4F0]"
                  >
                    Paylaşım Mətni
                  </label>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8CC4FF] ${
                      copied
                        ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-300"
                        : "border-sky-400/30 bg-sky-400/[0.12] text-[#8CC4FF] hover:bg-sky-400/20"
                    }`}
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Mətni Kopyala</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  id="share-pack-caption"
                  rows={6}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  className="exec-input text-xs leading-relaxed placeholder:text-[#8E969E]"
                />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.10] bg-white/[0.03] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="exec-btn-secondary text-xs"
          >
            Bağla
          </button>

          {profileDir ? (
            <a
              href={bothHref}
              onClick={handleContinueClick}
              className="exec-btn-primary text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3D999]"
            >
              <span>Davam Et (TT + IG Aç)</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={handleContinueClick}
              className="exec-btn-primary text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3D999]"
            >
              <span>Davam Et (TT + IG Aç)</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
