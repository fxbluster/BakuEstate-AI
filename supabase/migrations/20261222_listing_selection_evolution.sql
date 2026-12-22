-- Smart Listing Selection & Account-Scoped Evolution
-- Adds nullable, backward-compatible classification, broker-audit,
-- and cached Stage-2 Vision quality columns to public.listings.

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS property_type TEXT
    CHECK (property_type IS NULL OR property_type IN ('apartment', 'house_villa', 'land', 'commercial', 'garage', 'other')),
  ADD COLUMN IF NOT EXISTS deal_type TEXT
    CHECK (deal_type IS NULL OR deal_type IN ('sale', 'rent', 'unknown')),
  ADD COLUMN IF NOT EXISTS renovation_tier TEXT
    CHECK (renovation_tier IS NULL OR renovation_tier IN ('renovated', 'average', 'unrenovated', 'unknown')),
  ADD COLUMN IF NOT EXISTS photo_count INTEGER
    CHECK (photo_count IS NULL OR photo_count >= 0),
  ADD COLUMN IF NOT EXISTS agency_name TEXT,
  ADD COLUMN IF NOT EXISTS has_agency_logo BOOLEAN,
  ADD COLUMN IF NOT EXISTS contact_type_name TEXT,
  ADD COLUMN IF NOT EXISTS seller_verification_status TEXT
    CHECK (seller_verification_status IS NULL OR seller_verification_status IN ('verified_owner', 'rejected_broker', 'unverified_hold', 'manual_override')),
  ADD COLUMN IF NOT EXISTS visual_quality_score NUMERIC(3,1)
    CHECK (visual_quality_score IS NULL OR (visual_quality_score >= 1 AND visual_quality_score <= 10)),
  ADD COLUMN IF NOT EXISTS is_real_interior_ok BOOLEAN,
  ADD COLUMN IF NOT EXISTS visual_score_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS visual_score_error TEXT,
  ADD COLUMN IF NOT EXISTS visual_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS selection_bucket TEXT;

CREATE INDEX IF NOT EXISTS idx_listings_selection_stage1
  ON public.listings (agency_id, deal_type, property_type, seller_verification_status);

CREATE INDEX IF NOT EXISTS idx_listings_visual_scored_at
  ON public.listings (agency_id, visual_scored_at);
