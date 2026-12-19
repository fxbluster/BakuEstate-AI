"""
glass_badge.py - Floating Glassmorphic UI Badges for BakuEstate-AI.
Generates anti-aliased frosted-glass hero and CTA pills with modern architectural
typography (Bahnschrift / Segoe UI), rounded corners, and subtle borders.
Includes 4 Listing-Type Visual Archetypes (budget, luxury, villa, commercial),
optimized 2.5s hero timing, and mobile-calibrated specs line.
"""

import os
import re
import sys
import logging
from pathlib import Path
from typing import Dict, Any, Optional, Tuple, List
from PIL import Image, ImageDraw, ImageFont

logger = logging.getLogger("glass_badge")

def get_best_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    """Finds best available architectural font with Azerbaijani Latin support."""
    font_candidates = [
        "C:/Windows/Fonts/bahnschrift.ttf",
        "C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in font_candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


# Archetype Styling Configurations
ARCHETYPE_STYLES = {
    "budget": {
        "container_fill": (15, 30, 65, 224),       # Royal Cobalt acrylic rgba(15, 30, 65, 0.88)
        "container_outline": (255, 255, 255, 65),  # Clean subtle light border
        "price_color": (255, 255, 255, 255),       # Clean White price for high contrast
        "specs_color": (203, 213, 225, 240),       # Light slate
        "default_pills": [
            ("DAŞ BİNA", (16, 185, 129, 225)),     # Emerald
            ("İPOTEKAYA YARARLI", (59, 130, 246, 225)), # Cobalt Blue
        ]
    },
    "luxury": {
        "container_fill": (10, 15, 29, 230),       # Obsidian Slate rgba(10, 15, 29, 0.90)
        "container_outline": (245, 215, 145, 125), # Champagne Gold accent border
        "price_color": (245, 215, 145, 255),       # Champagne Gold
        "specs_color": (226, 232, 240, 240),       # Warm Pearl
        "default_pills": [
            ("PREMİUM DİZAYN", (217, 119, 6, 225)), # Amber Gold
            ("PANORAMİK", (6, 182, 212, 225)),     # Cyan
        ]
    },
    "villa": {
        "container_fill": (28, 25, 23, 225),       # Warm Terracotta / Sand rgba(28, 25, 23, 0.88)
        "container_outline": (217, 119, 6, 110),   # Warm Amber outline
        "price_color": (253, 230, 138, 255),       # Warm Sunlight
        "specs_color": (231, 229, 228, 240),       # Stone White
        "default_pills": [
            ("FİLTERLİ HOVUZ", (6, 182, 212, 225)), # Cyan
            ("6 SOT HƏYƏT", (21, 128, 61, 225)),   # Forest Olive
        ]
    },
    "commercial": {
        "container_fill": (15, 23, 42, 235),       # Deep Navy rgba(15, 23, 42, 0.92)
        "container_outline": (6, 182, 212, 140),   # Electric Cyan outline
        "price_color": (251, 191, 36, 255),       # Neon Gold / Amber
        "specs_color": (203, 213, 225, 240),       # Cyan-tinted Slate
        "default_pills": [
            ("GUR İNSAN AXINI", (225, 29, 72, 225)), # Signal Crimson
            ("İLLİK 10% ROI", (6, 182, 212, 225)), # Electric Cyan
        ]
    }
}


def _draw_pill_tag(
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    text: str,
    font: Any,
    bg_rgba: Tuple[int, int, int, int],
    text_rgba: Tuple[int, int, int, int] = (255, 255, 255, 255),
    pad_x: int = 16,
    pad_y: int = 7,
) -> int:
    """Draws a crisp rounded pill tag and returns its right x coordinate."""
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    pw = tw + pad_x * 2
    ph = th + pad_y * 2
    draw.rounded_rectangle([x, y, x + pw, y + ph], radius=ph // 2, fill=bg_rgba)
    draw.text((x + pad_x, y + pad_y - bbox[1]), text, font=font, fill=text_rgba)
    return x + pw


def create_hero_badge(
    listing: Dict[str, Any],
    output_path: Optional[Path] = None,
    width: int = 940,
    height: int = 280,
    archetype: str = "budget",
    hook_text: Optional[str] = None,
) -> Path:
    """
    Renders a bold, high-contrast scroll-stopping editorial intro card:
    - Dark frosted glass card with vibrant archetype accent border & left bar
    - Colored pill badges (TƏCİLİ, KUPÇALI, archetype highlight)
    - Giant bold price, concise location/specs, and punchy 1-line hook headline
    """
    style_key = archetype.lower() if archetype.lower() in ARCHETYPE_STYLES else "budget"
    style = ARCHETYPE_STYLES[style_key]
    clean_hook = str(hook_text or "").strip()
    if clean_hook and height < 260:
        height = 260

    accent_map = {
        "budget": (255, 212, 59, 255),      # Vibrant Gold
        "luxury": (245, 215, 145, 255),     # Champagne Gold
        "villa": (52, 211, 153, 255),       # Emerald Mint
        "commercial": (56, 189, 248, 255),  # Sky Cyan
    }
    accent_color = accent_map.get(style_key, (255, 212, 59, 255))
    scale = min(1.0, height / 260.0) if height < 240 else 1.0

    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 1. Clean Minimal Frosted Dark Card (natural editorial look, no AI clutter)
    draw.rounded_rectangle(
        [0, 0, width - 1, height - 1],
        radius=24,
        fill=(10, 14, 24, 210),
        outline=(255, 255, 255, 45),
        width=2,
    )

    font_tag = get_best_font(size=max(18, int(22 * scale)), bold=True)
    font_price = get_best_font(size=max(42, int(76 * scale)), bold=True)
    font_specs = get_best_font(size=max(24, int(34 * scale)), bold=True)

    # 2. Max 2 crisp factual tags (no generic AI archetype pills)
    has_kupca = bool(listing.get("has_bill_of_sale", False))
    is_urgent = bool(listing.get("is_urgent", False))
    is_owner = bool(listing.get("is_owner", False))
    pill_defs: List[Tuple[str, Tuple[int, int, int, int], Tuple[int, int, int, int]]] = []
    if is_urgent:
        pill_defs.append(("TƏCİLİ", (220, 38, 38, 240), (255, 255, 255, 255)))
    elif is_owner:
        pill_defs.append(("SAHİBİNDƏN", (220, 38, 38, 235), (255, 255, 255, 255)))
    if has_kupca:
        pill_defs.append(("KUPÇALI", (16, 185, 129, 235), (255, 255, 255, 255)))

    x_text = 44
    y_tag = max(16, int(height * 0.10))
    cur_x = x_text
    for p_label, p_bg, p_fg in pill_defs:
        cur_x = _draw_pill_tag(
            draw, cur_x, y_tag, p_label, font_tag, p_bg, p_fg,
            pad_x=max(12, int(16 * scale)), pad_y=max(5, int(7 * scale)),
        ) + 12

    # 3. Giant Bold Price
    price = listing.get("price")
    curr = listing.get("currency") or "AZN"
    try:
        num_price = float(price) if price is not None else 0.0
        formatted_price = f"{int(num_price):,}".replace(",", " ") if num_price > 0 else "Qiymət razılaşma"
    except (ValueError, TypeError):
        formatted_price = "Qiymət razılaşma"

    price_str = f"{formatted_price} {curr}"
    y_price = max(54, int(height * 0.30)) if pill_defs else max(28, int(height * 0.18))
    draw.text((x_text, y_price), price_str, font=font_price, fill=(255, 255, 255, 255))

    # 4. Clean Location & Specs Line
    raw_loc = listing.get("location") or listing.get("address") or "Bakı"
    loc_clean = re.sub(r'\bq\.(?=\s|$|[,\.!])', 'qəs.', raw_loc, flags=re.IGNORECASE).strip()
    loc_clean = re.sub(r'\bm\.(?=\s|$|[,\.!])', 'm.', loc_clean, flags=re.IGNORECASE).strip()
    loc_clean = re.sub(r'\bküç\.(?=\s|$|[,\.!])', 'küç.', loc_clean, flags=re.IGNORECASE).strip()

    rooms = listing.get("rooms")
    area = listing.get("area")
    specs_parts = [loc_clean]
    if rooms:
        specs_parts.append(f"{rooms} otaq")
    if area:
        try:
            specs_parts.append(f"{int(float(area))} m²")
        except Exception:
            specs_parts.append(f"{area} m²")
    specs_display = "  |  ".join(specs_parts)

    y_specs = max(108, int(height * 0.58)) if clean_hook else max(108, int(height * 0.70))
    draw.text((x_text, y_specs), specs_display, font=font_specs, fill=accent_color)

    if clean_hook:
        font_hook = get_best_font(size=24, bold=True)
        hook_display = clean_hook if len(clean_hook) <= 68 else clean_hook[:65].rstrip() + "..."
        draw.text((x_text, max(180, int(height * 0.78))), hook_display, font=font_hook, fill=(226, 232, 240, 255))

    if not output_path:
        output_path = Path("data/output/hero_badge.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    logger.info(f"Created {archetype} editorial hero card: {output_path} ({width}x{height})")
    return output_path


def create_persistent_top_pill(
    listing: Dict[str, Any],
    output_path: Optional[Path] = None,
    width: int = 840,
    height: int = 84,
    archetype: str = "budget",
    text_override: Optional[str] = None,
) -> Path:
    """Prominent persistent top info bar shown after the intro card fades out."""
    style_key = archetype.lower() if archetype.lower() in ARCHETYPE_STYLES else "budget"
    accent_map = {
        "budget": (255, 212, 59, 255),
        "luxury": (245, 215, 145, 255),
        "villa": (52, 211, 153, 255),
        "commercial": (56, 189, 248, 255),
    }
    accent = accent_map.get(style_key, (255, 212, 59, 255))

    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle(
        [0, 0, width - 1, height - 1],
        radius=height // 2,
        fill=(10, 14, 24, 218),
        outline=(accent[0], accent[1], accent[2], 195),
        width=2,
    )

    price = listing.get("price")
    curr = listing.get("currency") or "AZN"
    try:
        num_price = float(price) if price is not None else 0.0
        formatted_price = f"{int(num_price):,}".replace(",", " ") if num_price > 0 else "Münasib Qiymət"
    except (ValueError, TypeError):
        formatted_price = "Münasib Qiymət"

    raw_loc = listing.get("location") or listing.get("address") or "Bakı"
    loc_clean = re.sub(r'\bq\.(?=\s|$|[,\.!])', 'qəs.', raw_loc, flags=re.IGNORECASE).strip()
    parts = [f"{formatted_price} {curr}", loc_clean]
    if listing.get("rooms"):
        parts.append(f"{listing['rooms']} otaq")
    if listing.get("area"):
        try:
            parts.append(f"{int(float(listing['area']))} m²")
        except Exception:
            parts.append(f"{listing['area']} m²")
    text = str(text_override).strip() if (text_override and str(text_override).strip()) else "  ·  ".join(parts)

    font = get_best_font(size=32, bold=True)
    bbox = draw.textbbox((0, 0), text, font=font)
    for sz in (28, 25, 22):
        if (bbox[2] - bbox[0]) <= width - 56:
            break
        font = get_best_font(size=sz, bold=True)
        bbox = draw.textbbox((0, 0), text, font=font)

    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = max(28, (width - tw) // 2)
    ty = (height - th) // 2 - bbox[1]
    draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    if not output_path:
        output_path = Path("data/output/top_info_pill.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    return output_path


def create_logo_watermark(
    output_path: Optional[Path] = None,
    logo_path: Optional[Path] = None,
    brand_text: str = "",
    opacity: float = 0.95,
    width: int = 128,
    height: int = 128
) -> Path:
    """
    Generates a clean, large circular logo emblem watermark (no side text)
    using the exact assets/logo.png for top-right placement.
    """
    if logo_path is None:
        logo_path = Path(__file__).resolve().parent.parent.parent / "assets" / "logo.png"

    size = max(width, height)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    if logo_path.exists():
        try:
            with Image.open(logo_path) as raw_logo:
                logo = raw_logo.convert("RGBA")
                lw, lh = logo.size
                side = min(lw, lh)
                left = (lw - side) // 2
                top = (lh - side) // 2
                logo = logo.crop((left, top, left + side, top + side))
                logo = logo.resize((size, size), Image.Resampling.LANCZOS)

                mask = Image.new("L", (size, size), 0)
                ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
                img.paste(logo, (0, 0), mask)
        except Exception as e:
            logger.warning(f"Could not embed logo image {logo_path}: {e}")

    # Apply global opacity (high by default: 0.95)
    if 0.0 < opacity < 1.0:
        alpha = img.getchannel("A")
        alpha = alpha.point(lambda p: int(p * opacity))
        img.putalpha(alpha)

    if not output_path:
        output_path = Path("data/output/logo_watermark.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    logger.info(f"Created brand logo watermark: {output_path} ({size}x{size})")
    return output_path


def create_cta_badge(
    listing: Optional[Dict[str, Any]] = None,
    output_path: Optional[Path] = None,
    width: int = 920,
    height: int = 140,
    line1_override: Optional[str] = None,
    line2_override: Optional[str] = None,
) -> Path:
    """
    Renders a sleek, mobile safe-zone Call-to-Action badge for the final 3.5 seconds.
    Standardized kinetic CTA:
      Line 1: 'DƏQİQ ÜNVAN VƏ BAXIŞ ÜÇÜN'
      Line 2: 'ŞƏRHƏ 'EV' YAZIN VƏ YA DM GÖNDƏRİN'
      Line 3: 'WHATSAPP: <AGENCY_WHATSAPP_PHONE>'
    Positioned at y=1540 to keep the bottom clear of TikTok/Reels UI button collisions.
    Displays AGENCY_WHATSAPP_PHONE exclusively (protecting direct owner privacy).
    """
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle(
        [0, 0, width, height],
        radius=26,
        fill=(15, 23, 42, 220),
        outline=(16, 185, 129, 130),
        width=2
    )

    agency_phone = ""
    if listing:
        agency_phone = str(
            listing.get("agency_public_phone") or listing.get("public_phone") or ""
        ).strip()

    if not agency_phone:
        try:
            from config.settings import AGENCY_WHATSAPP_PHONE
            agency_phone = str(AGENCY_WHATSAPP_PHONE or "").strip()
        except ImportError:
            agency_phone = os.getenv("AGENCY_WHATSAPP_PHONE", "994501234567")

    phone_raw = re.sub(r"\D", "", agency_phone or "994501234567")
    if len(phone_raw) == 12 and phone_raw.startswith("994"):
        formatted_phone = f"+994 {phone_raw[3:5]} {phone_raw[5:8]} {phone_raw[8:10]} {phone_raw[10:]}"
    elif len(phone_raw) == 10 and phone_raw.startswith("0"):
        formatted_phone = f"+994 {phone_raw[1:3]} {phone_raw[3:6]} {phone_raw[6:8]} {phone_raw[8:]}"
    elif phone_raw:
        formatted_phone = f"+{phone_raw}"
    else:
        formatted_phone = "+994 50 123 45 67"

    font_top = get_best_font(size=20, bold=True)
    font_sub = get_best_font(size=24, bold=True)
    font_phone = get_best_font(size=22, bold=True)

    line1 = str(line1_override).strip() if (line1_override and str(line1_override).strip()) else "DƏQİQ ÜNVAN VƏ BAXIŞ ÜÇÜN"
    line2 = str(line2_override).strip() if (line2_override and str(line2_override).strip()) else "ŞƏRHƏ 'EV' YAZIN VƏ YA DM GÖNDƏRİN"
    line3 = f"WHATSAPP: {formatted_phone}"

    # Center text lines
    bbox1 = draw.textbbox((0, 0), line1, font=font_top)
    w1 = bbox1[2] - bbox1[0]
    draw.text(((width - w1) // 2, 16), line1, font=font_top, fill=(245, 215, 145, 255))

    bbox2 = draw.textbbox((0, 0), line2, font=font_sub)
    w2 = bbox2[2] - bbox2[0]
    draw.text(((width - w2) // 2, 48), line2, font=font_sub, fill=(255, 255, 255, 255))

    bbox3 = draw.textbbox((0, 0), line3, font=font_phone)
    w3 = bbox3[2] - bbox3[0]
    draw.text(((width - w3) // 2, 88), line3, font=font_phone, fill=(52, 211, 153, 255))

    if not output_path:
        output_path = Path("data/output/cta_badge.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    logger.info(f"Created standardized kinetic CTA badge: {output_path} ({width}x{height})")
    return output_path


def create_info_insert_card(
    title: str,
    body: str,
    output_path: Optional[Path] = None,
    *,
    card_type: str = "location_card",
    y_pos: int = 360,
    width: int = 1080,
    height: int = 1920,
) -> Path:
    """Renders a 1080x1920 transparent safe-zone info card overlay (`y_pos` clamped [220, 1150])."""
    y_clamped = max(220, min(1150, int(y_pos)))
    card_w = 880
    card_h = 148
    card_x = (width - card_w) // 2

    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    accent = (56, 189, 248, 230) if card_type == "location_card" else (255, 212, 59, 230)
    draw.rounded_rectangle(
        [card_x, y_clamped, card_x + card_w, y_clamped + card_h],
        radius=22,
        fill=(10, 14, 24, 224),
        outline=accent,
        width=3,
    )
    draw.rounded_rectangle(
        [card_x + 14, y_clamped + 22, card_x + 22, y_clamped + card_h - 22],
        radius=4,
        fill=accent,
    )

    font_title = get_best_font(size=32, bold=True)
    font_body = get_best_font(size=24, bold=False)
    clean_title = (title or "").strip()[:45]
    clean_body = (body or "").strip()[:80]
    draw.text((card_x + 42, y_clamped + 28), clean_title, font=font_title, fill=accent)
    draw.text((card_x + 42, y_clamped + 82), clean_body, font=font_body, fill=(241, 245, 249, 255))

    if not output_path:
        output_path = Path("data/output/info_insert_card.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    return output_path


def create_bottom_scrim_png(
    output_path: Optional[Path] = None,
    width: int = 1080,
    height: int = 1920,
    scrim_start_y: int = 1180,
    max_alpha: int = 140
) -> Path:
    """
    Generates a subtle vertical gradient scrim from transparent (y=1180) to dark (y=1920, alpha~55%).
    Ensures white kinetic subtitles and CTA badges are 100% readable over bright sunlit windows
    and white marble floors without requiring solid rectangular boxes.
    """
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    scrim_height = height - scrim_start_y

    for y in range(scrim_height):
        # Smooth quadratic ease-in gradient
        progress = y / float(scrim_height)
        alpha = int(max_alpha * (progress ** 1.3))
        # Draw a horizontal line of dark scrim
        img.paste((8, 12, 20, alpha), [0, scrim_start_y + y, width, scrim_start_y + y + 1])

    if not output_path:
        output_path = Path("data/output/bottom_scrim.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(output_path), "PNG")
    logger.info(f"Created bottom scrim gradient: {output_path}")
    return output_path


def get_hero_overlay_filter(
    badge_path: Path,
    video_width: int = 1080,
    video_height: int = 1920,
    start_time: float = 0.2,
    end_time: float = 3.2,
    target_y: int = 186
) -> Tuple[str, str]:
    """
    Returns (filter_str, escaped_path) for FFmpeg with optimized min 3.2s hero timing:
    - Centered at x=80 px, y=186 px (for w=920, h=176 inside 1080x1920)
    - Smooth slide-down in first 0.35s
    - Floats proudly for >= 3.0s to hook viewer attention
    - Dissolves / disappears cleanly at 3.2s into the apartment walkthrough
    """
    posix_path = str(badge_path.resolve()).replace("\\", "/")
    if ":" in posix_path:
        drive, rest = posix_path.split(":", 1)
        escaped_path = f"{drive}\\:{rest}"
    else:
        escaped_path = posix_path

    # Smooth slide-down: from (target_y - 80) to target_y in 0.35s
    y_expr = f"'if(lt(t,{start_time + 0.35:.2f}), {target_y}-(({start_time + 0.35:.2f}-t)/0.35)*80, {target_y})'"
    overlay_filter = (
        f"overlay=x=(W-w)/2:y={y_expr}:enable='between(t,{start_time:.2f},{end_time:.2f})':format=auto"
    )
    return overlay_filter, escaped_path


def create_instagram_cover(
    listing: Dict[str, Any],
    hero_image_path: Path | str,
    output_path: Optional[Path] = None,
    width: int = 1080,
    height: int = 1920,
) -> Path:
    """
    Generates a 1080x1920 Instagram Reels cover image:
    - Full-bleed property photo background with subtle dark center/bottom gradient
    - Giant bold yellow typography in the center 4:5 profile-grid safe zone
    - Crisp circular brand logo in the top-right corner
    """
    src = Path(hero_image_path)
    if src.is_file():
        with Image.open(src) as raw:
            bg = raw.convert("RGB")
            bw, bh = bg.size
            scale = max(width / bw, height / bh)
            nw, nh = int(bw * scale), int(bh * scale)
            bg = bg.resize((nw, nh), Image.Resampling.LANCZOS)
            left = (nw - width) // 2
            top = (nh - height) // 2
            bg = bg.crop((left, top, left + width, top + height)).convert("RGBA")
    else:
        bg = Image.new("RGBA", (width, height), (15, 23, 42, 255))

    # Subtle dark gradient across center & lower half so yellow text pops cleanly
    grad = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    for y in range(height):
        # Stronger darkness in middle-lower band (y=480..1450)
        if y < 480:
            alpha = int(55 * (y / 480))
        elif y <= 1420:
            alpha = int(55 + 115 * ((y - 480) / 940))
        else:
            alpha = 170
        gdraw.line([(0, y), (width, y)], fill=(6, 10, 18, alpha))
    bg = Image.alpha_composite(bg, grad)
    draw = ImageDraw.Draw(bg)

    # Top-right circular brand logo (same clean emblem)
    logo_tmp = Path(output_path).with_name("_tmp_cover_logo.png") if output_path else Path("data/output/_tmp_cover_logo.png")
    create_logo_watermark(output_path=logo_tmp, width=128, height=128, opacity=0.95)
    if logo_tmp.is_file():
        with Image.open(logo_tmp) as lg:
            bg.paste(lg.convert("RGBA"), (width - 128 - 36, 36), lg.convert("RGBA"))
        logo_tmp.unlink(missing_ok=True)

    # Extract concise uppercase specs for giant yellow cover text
    raw_loc = str(listing.get("location") or listing.get("address") or "Bakı").strip()
    loc_clean = re.sub(r'\bq\.(?=\s|$|[,\.!])', 'qəs.', raw_loc, flags=re.IGNORECASE).strip()
    loc_upper = loc_clean.replace("i", "İ").replace("ı", "I").upper()

    rooms = listing.get("rooms")
    area = listing.get("area")
    specs_bits: List[str] = []
    if rooms:
        specs_bits.append(f"{rooms} OTAQ")
    if area:
        try:
            specs_bits.append(f"{int(float(area))} m²")
        except Exception:
            specs_bits.append(f"{area} m²")
    line1 = " • ".join(specs_bits) if specs_bits else "SATILIR"

    price = listing.get("price")
    curr = listing.get("currency") or "AZN"
    try:
        num_price = float(price) if price is not None else 0.0
        formatted_price = f"{int(num_price):,}".replace(",", " ") if num_price > 0 else "MÜNASİB"
    except (ValueError, TypeError):
        formatted_price = "MÜNASİB"
    line2 = f"{formatted_price} {curr}"
    line3 = loc_upper

    yellow = (255, 214, 10, 255)
    white = (255, 255, 255, 255)
    stroke_col = (8, 12, 20, 255)

    # Center-safe zone (fits inside Instagram 4:5 grid crop: y=600..1340)
    y_cur = 620

    def _fit_font(text: str, base_size: int) -> Any:
        sz = base_size
        while sz > 44:
            f = get_best_font(size=sz, bold=True)
            bb = draw.textbbox((0, 0), text, font=f)
            if (bb[2] - bb[0]) <= (width - 64):
                return f
            sz -= 6
        return get_best_font(size=sz, bold=True)

    def _draw_centered_outlined(text: str, y_pos: int, base_size: int, fill: Tuple[int, int, int, int], stroke_w: int = 12, gap: int = 34) -> int:
        font = _fit_font(text, base_size)
        bb = draw.textbbox((0, 0), text, font=font)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        x_pos = (width - tw) // 2
        draw.text(
            (x_pos, y_pos - bb[1]),
            text,
            font=font,
            fill=fill,
            stroke_width=stroke_w,
            stroke_fill=stroke_col,
        )
        return y_pos + th + gap

    # Optional top status line in the exact same bold outlined style (no mismatched tiny pill)
    tag_text = None
    tag_color = white
    if listing.get("is_urgent"):
        tag_text = "TƏCİLİ SATILIR!"
        tag_color = (255, 85, 85, 255)
    elif listing.get("has_bill_of_sale"):
        tag_text = "KUPÇALI"
        tag_color = white
    elif listing.get("is_owner"):
        tag_text = "SAHİBİNDƏN"
        tag_color = white

    if tag_text:
        y_cur = _draw_centered_outlined(tag_text, y_cur, 76, tag_color, stroke_w=10, gap=30)

    y_cur = _draw_centered_outlined(line1, y_cur, 122, yellow, stroke_w=12, gap=32)
    y_cur = _draw_centered_outlined(line2, y_cur, 142, white, stroke_w=13, gap=34)
    _draw_centered_outlined(line3, y_cur, 92, yellow, stroke_w=11, gap=24)

    if not output_path:
        output_path = Path("data/output/instagram_cover.png")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    bg.convert("RGB").save(str(output_path), "PNG", quality=95)
    logger.info(f"Created Instagram cover: {output_path} ({width}x{height})")
    return output_path
