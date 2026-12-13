// =============================================================================
// BakuEstate-AI: Daily Cloud Liveness & Price-Change Check (Supabase Edge Function)
// File: supabase/functions/listing-liveness-check/index.ts
//
// Scheduled once daily at 10:00 Baku (06:00 UTC) via pg_cron:
//   - Checks all PUBLISHED listings against Bina.az
//   - Detects REMOVED_ON_BINA (sold/deleted) without deleting social videos
//   - Detects PRICE_CHANGED (drops/increases) and logs listing_events
//   - Sends concise Telegram notifications when changes occur
// =============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function parseBinaPriceAzn(html: string): number | null {
  // 1. Try <span class="price-val">108 000</span> or similar
  const priceValMatch = html.match(/class=["'][^"']*price-val[^"']*["'][^>]*>([\d\s.,]+)</i);
  if (priceValMatch?.[1]) {
    const digits = priceValMatch[1].replace(/[^\d]/g, "");
    const num = Number(digits);
    if (Number.isFinite(num) && num >= 1000) return num;
  }

  // 2. Try JSON-LD / Next.js state "price":108000
  const jsonPriceMatch = html.match(/"price"\s*:\s*(\d{4,9})/);
  if (jsonPriceMatch?.[1]) {
    const num = Number(jsonPriceMatch[1]);
    if (Number.isFinite(num) && num >= 1000) return num;
  }

  return null;
}

function isExplicitlyRemoved(status: number, html: string): boolean {
  if (status === 404 || status === 410) return true;
  if (status !== 200) return false;
  const lower = html.toLowerCase();
  return (
    lower.includes("elan silinib") ||
    lower.includes("bu elan artıq mövcud deyil") ||
    lower.includes("elan tapılmadı") ||
    lower.includes("elan arxivdədir")
  );
}

function isBotBlocked(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  const lower = html.toLowerCase();
  return (
    lower.includes("just a moment") ||
    lower.includes("cf-browser-verification") ||
    lower.includes("attention required! | cloudflare")
  );
}

async function sendTelegramAlert(text: string): Promise<void> {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Deno.env.get("TELEGRAM_CHAT_ID") || Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");
  if (!botToken || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // Non-fatal
  }
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronSecret = Deno.env.get("CRON_SECRET") || "";

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const xCronSecret = (req.headers.get("x-cron-secret") || "").trim();
  const isAuthorized =
    (serviceKey && timingSafeEqual(token, serviceKey)) ||
    (cronSecret && timingSafeEqual(token, cronSecret)) ||
    (cronSecret && xCronSecret && timingSafeEqual(xCronSecret, cronSecret));

  if (!isAuthorized) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const { data: pubRows, error: pubErr } = await supabase
    .from("publications")
    .select(
      "listing_id, listings!inner(id, agency_id, bina_id, url, title, price_azn_normalized, source_availability)"
    )
    .eq("status", "PUBLISHED");

  if (pubErr) {
    return new Response(JSON.stringify({ ok: false, error: pubErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  type JoinedListing = {
    id: string;
    agency_id: string;
    bina_id: string;
    url: string | null;
    title: string | null;
    price_azn_normalized: number | string | null;
    source_availability: string | null;
  };

  const uniqueListings = new Map<string, JoinedListing>();
  for (const row of (pubRows || []) as Array<{
    listing_id: string;
    listings: JoinedListing | JoinedListing[];
  }>) {
    const listing = Array.isArray(row.listings) ? row.listings[0] : row.listings;
    if (listing?.id && !uniqueListings.has(listing.id)) {
      uniqueListings.set(listing.id, listing);
    }
  }

  const results: Array<{
    bina_id: string;
    outcome: "ACTIVE" | "REMOVED_ON_BINA" | "PRICE_CHANGED" | "BLOCKED" | "ERROR";
    detail?: string;
  }> = [];

  for (const listing of uniqueListings.values()) {
    const targetUrl = listing.url || `https://bina.az/items/${listing.bina_id}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "az,en-US;q=0.9,en;q=0.8",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });
      clearTimeout(timeout);

      const html = res.status === 200 || res.status === 404 || res.status === 410 ? await res.text() : "";

      if (isBotBlocked(res.status, html)) {
        results.push({ bina_id: listing.bina_id, outcome: "BLOCKED", detail: `HTTP ${res.status}` });
        continue;
      }

      if (isExplicitlyRemoved(res.status, html)) {
        if (listing.source_availability !== "REMOVED_ON_BINA") {
          await supabase
            .from("listings")
            .update({ source_availability: "REMOVED_ON_BINA" })
            .eq("id", listing.id);

          await supabase.from("listing_events").insert({
            agency_id: listing.agency_id,
            listing_id: listing.id,
            event_type: "REMOVED_ON_BINA",
            actor: "liveness_poller",
            old_value_json: { source_availability: listing.source_availability || "ACTIVE" },
            new_value_json: { source_availability: "REMOVED_ON_BINA" },
          });

          await sendTelegramAlert(
            `❌ #${listing.bina_id} (${listing.title || "Elan"}) Bina.az-dan silindi (satılıb).\nVideonu SİLMƏ — kommenti yenilə:\n"❌ Bu mənzil artıq SATILIB. Oxşar əmlaklar üçün WhatsApp/DM yazın."`
          );
        }
        results.push({ bina_id: listing.bina_id, outcome: "REMOVED_ON_BINA" });
        continue;
      }

      if (res.status === 200) {
        const newPrice = parseBinaPriceAzn(html);
        const oldPrice = Number(listing.price_azn_normalized || 0);
        if (
          newPrice &&
          oldPrice > 0 &&
          Math.abs(newPrice - oldPrice) >= Math.max(500, oldPrice * 0.01)
        ) {
          const deltaPct = Number((((newPrice - oldPrice) / oldPrice) * 100).toFixed(2));
          await supabase
            .from("listings")
            .update({
              price_azn_normalized: newPrice,
              price: String(newPrice),
            })
            .eq("id", listing.id);

          await supabase.from("listing_events").insert({
            agency_id: listing.agency_id,
            listing_id: listing.id,
            event_type: "PRICE_CHANGED",
            actor: "liveness_poller",
            old_value_json: { price_azn: oldPrice },
            new_value_json: { price_azn: newPrice },
            price_delta_pct: deltaPct,
          });

          const direction = deltaPct < 0 ? "düşdü 🔥" : "qalxdı 📈";
          await sendTelegramAlert(
            `💰 #${listing.bina_id} qiyməti ${direction}: ${oldPrice.toLocaleString()} → ${newPrice.toLocaleString()} AZN (${deltaPct}%). İcmalda "Endirim videosu yarat" düyməsi hazırdır.`
          );
          results.push({
            bina_id: listing.bina_id,
            outcome: "PRICE_CHANGED",
            detail: `${oldPrice} -> ${newPrice}`,
          });
          continue;
        }
        results.push({ bina_id: listing.bina_id, outcome: "ACTIVE" });
      } else {
        results.push({ bina_id: listing.bina_id, outcome: "ERROR", detail: `HTTP ${res.status}` });
      }
    } catch (err) {
      results.push({
        bina_id: listing.bina_id,
        outcome: "ERROR",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      checked: uniqueListings.size,
      results,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
