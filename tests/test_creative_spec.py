from src.ai.creative_spec import hex_to_ass_color, validate_and_clamp_creative_spec


def test_hex_to_ass_color_conversion_and_fallback():
    assert hex_to_ass_color("#FFD43B") == "&H003BD4FF&"
    assert hex_to_ass_color("invalid", default="&H00FFFFFF&") == "&H00FFFFFF&"


def test_validate_clamps_bounds_and_merges_slides_for_short_audio():
    raw = {
        "transition_duration": 0.99,
        "slides": [
            {
                "photo_index": 99,
                "motion_profile": "push_in",
                "transition_to_next": "fade",
                "spoken_text": f"Söz {i}.",
            }
            for i in range(6)
        ],
        "subtitle_style": {
            "margin_v": 400,
            "font_size": 70,
            "primary_color": "#FFFFFF",
            "accent_color": "#FFD43B",
        },
        "visual_inserts": [
            {
                "type": "location_card",
                "title": "Metro",
                "body": "2 dəq",
                "at_slide_index": 0,
                "y_pos": 1400,
            }
        ],
        "creative_tags": {
            "opener_type": "best_room",
            "pacing_profile": "fast",
            "has_interactive_cta": True,
            "has_visual_insert": True,
            "concept_summary_az": "Test",
        },
    }
    spec = validate_and_clamp_creative_spec(raw, num_candidate_images=4, total_audio_sec=4.0)
    assert spec is not None
    assert spec.transition_duration == 0.8
    assert spec.subtitle_style.margin_v == 520
    assert spec.subtitle_style.font_size == 58
    assert spec.visual_inserts[0].at_slide_index == 1
    assert spec.visual_inserts[0].y_pos == 1150
    assert all(0 <= s.photo_index <= 3 for s in spec.slides)
    assert len(spec.slides) < 6


def test_validate_returns_none_when_fewer_than_two_slides_or_empty_speech():
    assert (
        validate_and_clamp_creative_spec(
            {"slides": [{"photo_index": 0, "spoken_text": "Salam"}]},
            num_candidate_images=3,
        )
        is None
    )
    assert (
        validate_and_clamp_creative_spec(
            {
                "slides": [
                    {"photo_index": 0, "spoken_text": ""},
                    {"photo_index": 1, "spoken_text": "  "},
                ]
            },
            num_candidate_images=3,
        )
        is None
    )


def test_glass_badge_hook_text_and_info_insert_card(tmp_path):
    from PIL import Image
    from src.media.glass_badge import create_hero_badge, create_info_insert_card

    hero_out = tmp_path / "hero.png"
    create_hero_badge(
        {"price": 120000, "location": "Yasamal", "rooms": 3, "area": 95},
        output_path=hero_out,
        hook_text="Diqqət: Bu qiymətə nadir təklif!",
    )
    with Image.open(hero_out) as im:
        assert im.size == (940, 280)
    create_hero_badge(
        {"price": 120000, "location": "Yasamal"},
        output_path=hero_out,
        width=920,
        height=220,
        hook_text="Diqqət!",
    )
    with Image.open(hero_out) as im:
        assert im.size == (920, 260)

    ins_out = tmp_path / "insert.png"
    create_info_insert_card("İnşaatçılar m.", "Piyada 4 dəqiqə məsafə", ins_out, card_type="location_card", y_pos=360)
    with Image.open(ins_out) as im:
        assert im.size == (1080, 1920)


def test_kinetic_subtitles_custom_colors_and_extra_highlights(tmp_path):
    from src.media.kinetic_subtitles import convert_srt_to_kinetic_ass

    srt = tmp_path / "in.srt"
    srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nMetroya yaxın ev\n", encoding="utf-8")
    ass = tmp_path / "out.ass"
    convert_srt_to_kinetic_ass(
        srt,
        ass,
        primary_color="&H00EAEAEA&",
        accent_color="&H00112233&",
        extra_highlight_words=["metroya"],
    )
    content = ass.read_text(encoding="utf-8")
    assert "&H00EAEAEA&" in content
    assert "&H00112233&" in content
