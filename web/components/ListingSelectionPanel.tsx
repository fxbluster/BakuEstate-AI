"use client";

import Link from "next/link";
import { Filter, ShieldAlert, Sparkles, Eye, CheckCircle2, Ban } from "lucide-react";

export interface SelectionEvolutionAccountState {
  cycle_index?: number;
  matured_count?: number;
  winning_bucket?: string | null;
  last_mode?: string | null;
  last_bucket?: string | null;
  bucket_stats?: Record<string, { count?: number; smoothed_lift?: number }>;
  updated_at?: string | null;
}

export interface SelectionEvolutionMap {
  enabled?: boolean;
  AFFORDABLE?: SelectionEvolutionAccountState;
  GENERAL?: SelectionEvolutionAccountState;
  LUXURY?: SelectionEvolutionAccountState;
}

export interface BinaFilterCatalog {
  verified_date?: string;
  categories?: Record<string, { name?: string; slug?: string; property_type?: string }>;
  residential_allowed_category_ids?: string[];
  residential_blocked_category_ids?: string[];
  rotation_presets?: Array<{
    id?: string;
    category_id?: number;
    label?: string;
    has_bill_of_sale?: boolean;
    has_mortgage?: boolean;
    has_repair?: boolean;
  }>;
}

export interface SelectionScoredListing {
  bina_id: string;
  title?: string | null;
  canonical_niche?: string | null;
  property_type?: string | null;
  deal_type?: string | null;
  renovation_tier?: string | null;
  photo_count?: number | null;
  seller_verification_status?: string | null;
  visual_quality_score?: number | null;
  is_real_interior_ok?: boolean | null;
  selection_bucket?: string | null;
  visual_scored_at?: string | null;
}

export interface ListingSelectionStats {
  visionScoredToday: number;
  visionDailyCap: number;
  unverifiedHoldCount: number;
  recentScoredListings: SelectionScoredListing[];
}

const ACCOUNTS = [
  { key: "AFFORDABLE" as const, label: "Sərfəli", handle: "@baku.serfeli.evler" },
  { key: "GENERAL" as const, label: "Rəsmi", handle: "@bakuestate.official" },
  { key: "LUXURY" as const, label: "Premium", handle: "@bakuestate.premium" },
];

const PROP_LABELS: Record<string, string> = {
  apartment: "Mənzil",
  house_villa: "Həyət evi",
  land: "Torpaq",
  commercial: "Obyekt",
  garage: "Qaraj",
  other: "Digər",
};

const RENO_LABELS: Record<string, string> = {
  renovated: "Təmirli",
  average: "Orta təmir",
  unrenovated: "Təmirsiz",
  unknown: "—",
};

const MODE_LABELS: Record<string, { label: string; cls: string }> = {
  COLD_START_STATIC: {
    label: "Soyuq Start (Keyfiyyət balı)",
    cls: "border-slate-700 bg-obsidian-950 text-slate-300",
  },
  CHAMPION: {
    label: "Qalib (70%)",
    cls: "border-gold-500/40 bg-gold-500/15 text-gold-200",
  },
  EXPLORER: {
    label: "Test (30%)",
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  },
  OUTREACH_PRIORITY: {
    label: "Komissiya Prioriteti",
    cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  },
  FALLBACK_RELAX_PHOTOS: {
    label: "Fallback (az foto)",
    cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  },
};

export function ListingSelectionPanel({
  selectionEvolution = null,
  binaFilterCatalog = null,
  stats = null,
}: {
  selectionEvolution?: SelectionEvolutionMap | null;
  binaFilterCatalog?: BinaFilterCatalog | null;
  stats?: ListingSelectionStats | null;
}) {
  const presets = binaFilterCatalog?.rotation_presets ?? [];
  const categories = binaFilterCatalog?.categories ?? {};
  const blockedIds = binaFilterCatalog?.residential_blocked_category_ids ?? ["7", "8", "10"];
  const allowedIds = binaFilterCatalog?.residential_allowed_category_ids ?? ["1", "2", "3", "5", "9"];
  const scoredToday = stats?.visionScoredToday ?? 0;
  const dailyCap = stats?.visionDailyCap ?? 12;
  const holdCount = stats?.unverifiedHoldCount ?? 0;
  const recentListings = stats?.recentScoredListings ?? [];

  return (
    <section className="space-y-4 pt-2">
      {/* Header Summary Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-obsidian-900/70 backdrop-blur-md p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="h-4 w-4 text-gold-300" />
            <h2 className="text-sm font-bold text-slate-100">
              Elan Seçimi &amp; Bina.az Filtrləri
            </h2>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              Aktiv
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Obyekt, ofis, qaraj və kirayə elanları cari 3 hesabdan bloklanır. Yeni namizədlər əvvəl pulsuz qaydalarla (min. 5 foto, sahibindən), sonra gündəlik Vision limiti ilə qiymətləndirilir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
          <div className="rounded-xl border border-white/[0.07] bg-obsidian-950/80 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">
              Bu gün Vision
            </div>
            <div className="mt-0.5 font-mono font-bold text-gold-200">
              {scoredToday} / {dailyCap} elan
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-obsidian-950/80 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">
              Şübhəli (Hold)
            </div>
            <div className="mt-0.5 font-mono font-bold text-amber-300 inline-flex items-center gap-1">
              {holdCount > 0 && <ShieldAlert className="h-3.5 w-3.5" />}
              {holdCount}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-obsidian-950/80 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">
              Qərar qapısı
            </div>
            <div className="mt-0.5 font-mono font-bold text-slate-200">
              70% / 30% (30+)
            </div>
          </div>
        </div>
      </div>

      {/* Allowed / Blocked bina.az categories */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
              Bina.az Kateqoriya Qaydaları
            </span>
            {binaFilterCatalog?.verified_date && (
              <span className="text-[10px] font-mono text-slate-500">
                {binaFilterCatalog.verified_date}
              </span>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 mr-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> İcazəli:
              </span>
              {allowedIds.map((id) => (
                <span
                  key={id}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200"
                >
                  {categories[id]?.name || `ID ${id}`}
                </span>
              ))}
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200">
                Yalnız Satış
              </span>
              <span className="rounded-full border border-white/[0.08] bg-obsidian-950 px-2 py-0.5 text-[11px] text-slate-300">
                min. 5 foto (torpaq: 3)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 mr-1">
                <Ban className="h-3.5 w-3.5" /> Bloklanan:
              </span>
              {blockedIds.map((id) => (
                <span
                  key={id}
                  className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-200"
                >
                  {categories[id]?.name || `ID ${id}`}
                </span>
              ))}
              <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-200">
                Kirayə
              </span>
              <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-200">
                Makler / Agentlik
              </span>
            </div>
          </div>
        </div>

        {/* Active filter rotation presets */}
        <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 p-4 space-y-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
            Avtomatik Filtr Rotasiyası ({presets.length} preset)
          </span>
          {presets.length === 0 ? (
            <p className="text-xs text-slate-500">Hələ filtr preseti yüklənməyib.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {presets.map((p, idx) => (
                <span
                  key={p.id || idx}
                  className="rounded-full border border-white/[0.08] bg-obsidian-950 px-2.5 py-1 text-[11px] text-slate-200"
                >
                  <span className="font-mono text-slate-500 mr-1">{idx + 1}.</span>
                  {p.label || p.id}
                </span>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500">
            Hər axtarışda növbəti preset yoxlanılır; 0 uyğun elan çıxarsa avtomatik ümumi qiymət axtarışına keçir.
          </p>
        </div>
      </div>

      {/* Per-account 70/30 selection status */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {ACCOUNTS.map((acct) => {
          const st = selectionEvolution?.[acct.key];
          const matured = st?.matured_count ?? 0;
          const pct = Math.min(100, Math.round((matured / 30) * 100));
          const cycleIdx = (st?.cycle_index ?? 0) % 10;
          const nextPreset = presets.length > 0 ? presets[cycleIdx % presets.length] : null;
          const modeMeta =
            (st?.last_mode && MODE_LABELS[st.last_mode]) || MODE_LABELS.COLD_START_STATIC;

          return (
            <div
              key={acct.key}
              className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100">{acct.label}</div>
                  <div className="font-mono text-[10px] text-slate-500 truncate">
                    {acct.handle}
                  </div>
                </div>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium shrink-0 ${modeMeta.cls}`}>
                  {modeMeta.label}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>Yetişmiş video (qapı)</span>
                  <span className="font-mono text-slate-200">{matured} / 30</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-obsidian-950 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gold-400/80 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-0.5 text-[11px] text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Qalib qrup:</span>
                  <span className="font-mono text-slate-200 truncate">
                    {st?.winning_bucket || "Hələ yoxdur"}
                  </span>
                </div>
                {nextPreset && (
                  <div className="flex items-center justify-between gap-2">
                    <span>Növbəti preset:</span>
                    <span className="text-gold-200/90 truncate">
                      {nextPreset.label || nextPreset.id}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Recently classified / Vision-scored listings */}
      <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-gold-300" />
            <span className="text-xs font-bold text-slate-100">
              Son Etiketlənən və Qiymətləndirilən Elanlar
            </span>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            {recentListings.length} elan
          </span>
        </div>

        {recentListings.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Yeni qaydadan sonra hələ elan çəkilməyib. Növbəti çəkimdə əmlak tipi, təmir və Vision balı burada görünəcək.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {recentListings.map((l) => (
              <div
                key={l.bina_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Link
                    href={`/listings/${l.bina_id}`}
                    className="font-mono font-semibold text-gold-300 hover:underline"
                  >
                    #{l.bina_id}
                  </Link>
                  <span className="text-slate-200 truncate max-w-[240px]">
                    {l.title || "Elan"}
                  </span>
                  {l.property_type && (
                    <span className="rounded-full border border-white/[0.08] bg-obsidian-950 px-2 py-0.5 text-[10px] text-slate-300">
                      {PROP_LABELS[l.property_type] || l.property_type}
                    </span>
                  )}
                  {l.renovation_tier && l.renovation_tier !== "unknown" && (
                    <span className="rounded-full border border-white/[0.08] bg-obsidian-950 px-2 py-0.5 text-[10px] text-slate-300">
                      {RENO_LABELS[l.renovation_tier] || l.renovation_tier}
                    </span>
                  )}
                  {l.seller_verification_status === "unverified_hold" && (
                    <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200">
                      Hold
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                  {typeof l.photo_count === "number" && (
                    <span className="text-slate-400">{l.photo_count} foto</span>
                  )}
                  {typeof l.visual_quality_score === "number" ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-gold-500/35 bg-gold-500/10 px-2 py-0.5 font-bold text-gold-200">
                      <Eye className="h-3 w-3" />
                      {l.visual_quality_score}/10
                    </span>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
