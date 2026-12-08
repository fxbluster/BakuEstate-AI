import { resolvePlayableRenderUrl } from "@/lib/r2-media";

export async function sendTelegramCoverPhoto(params: {
  botToken: string;
  chatId: string;
  abMetadata?: Record<string, unknown> | null;
  storageProvider?: string | null;
  binaId: string;
}): Promise<void> {
  const meta = params.abMetadata;
  if (!meta || typeof meta !== "object") return;

  const coverObjectPath =
    typeof meta.cover_object_path === "string"
      ? meta.cover_object_path.trim()
      : null;
  const coverCdnUrl =
    typeof meta.cover_cdn_url === "string" ? meta.cover_cdn_url.trim() : null;

  if (!coverObjectPath && !coverCdnUrl) return;

  try {
    const playableCoverUrl = await resolvePlayableRenderUrl(
      {
        storage_provider: params.storageProvider ?? "r2",
        storage_object_path: coverObjectPath,
        video_cdn_url: coverCdnUrl,
      },
      { expiresInSeconds: 3600 }
    );
    if (!playableCoverUrl) return;

    await fetch(`https://api.telegram.org/bot${params.botToken}/sendPhoto`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: params.chatId,
        photo: playableCoverUrl,
        caption: `📸 Instagram / TikTok Qapaq (Cover) — #${params.binaId}`,
      }),
    });
  } catch (err) {
    console.warn("[TELEGRAM COVER] Failed to send cover photo:", err);
  }
}
