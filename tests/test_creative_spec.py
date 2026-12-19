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


def test_vision_analyzer_resolves_creative_plan(tmp_path, monkeypatch):
    import json
    from PIL import Image
    from src.ai import vision_analyzer

    img1 = tmp_path / "p1.jpg"
    img2 = tmp_path / "p2.jpg"
    im1 = Image.new("RGB", (64, 64), (10, 20, 30))
    for y in range(0, 64, 8):
        for x in range(64):
            im1.putpixel((x, y), (240, 240, 240))
    im1.save(img1)
    im2 = Image.new("RGB", (64, 64), (200, 180, 150))
    for x in range(0, 64, 8):
        for y in range(64):
            im2.putpixel((x, y), (20, 20, 20))
    im2.save(img2)

    mock_json = {
        "renovation_quality": "euro",
        "hook_sentence_az": "Əla fürsət!",
        "photos": [
            {"index": 0, "room_type": "exterior", "quality_score": 7, "caption_az": "Bina."},
            {"index": 1, "room_type": "living_room", "quality_score": 9, "caption_az": "Qonaq otağı."},
        ],
        "creative_plan": {
            "transition_duration": 0.6,
            "slides": [
                {"photo_index": 1, "motion_profile": "push_in", "transition_to_next": "zoomin", "spoken_text": "Bu işıqlı qonaq otağına baxın!"},
                {"photo_index": 0, "motion_profile": "pan_left_to_right", "transition_to_next": "fade", "spoken_text": "Sizcə bu ev qiymətinə dəyərmi?"},
            ],
            "badge_overrides": {"hero": {"enabled": True, "hook_text": "Sizcə dəyərmi?", "end_time": 3.0}},
            "creative_tags": {"opener_type": "best_interior_question", "pacing_profile": "fast", "has_interactive_cta": True, "has_visual_insert": False, "concept_summary_az": "Best room opener"},
        },
    }

    class FakeResp:
        status_code = 200
        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": json.dumps(mock_json)}]}}]}

    monkeypatch.setattr(vision_analyzer.requests, "post", lambda *a, **kw: FakeResp())
    profile = vision_analyzer.analyze_listing_photos(
        [img1, img2],
        api_key="test-key",
        listing={"title": "2 otaqlı", "price": 120000, "location": "Yasamal"},
        explore_mode="EXPLORE",
    )
    assert profile.creative_plan is not None
    assert profile.creative_plan.slides[0].photo_path == str(img2)
    assert profile.creative_plan.slides[1].photo_path == str(img1)
    assert profile.creative_plan.badge_overrides.hero.hook_text == "Sizcə dəyərmi?"


def test_ffmpeg_compositor_accepts_creative_plan_and_tracks_dynamic_indices(tmp_path, monkeypatch):
    import inspect
    from src.media.ffmpeg_compositor import VideoCompositor

    sig = inspect.signature(VideoCompositor.build_cinematic_video)
    for param in ("motion_sequence", "transitions", "transition_duration", "ai_video_clips", "creative_plan"):
        assert param in sig.parameters

    comp = VideoCompositor(ffmpeg_path="ffmpeg")
    captured_cmds = []

    monkeypatch.setattr("src.media.motion_engine.render_cinematic_walkthrough", lambda **kw: {"video_path": tmp_path / "raw.mp4", "transitions": []})
    monkeypatch.setattr(comp, "_probe_audio_duration", lambda p: 12.0)

    class FakeRes:
        returncode = 0
        stderr = ""

    def fake_run(cmd, **kw):
        captured_cmds.append(cmd)
        out = Path(cmd[-1])
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"mp4")
        return FakeRes()

    from pathlib import Path
    import subprocess
    monkeypatch.setattr(subprocess, "run", fake_run)

    raw_mp4 = tmp_path / "raw.mp4"
    raw_mp4.write_bytes(b"raw")
    srt = tmp_path / "sub.srt"
    srt.write_text("1\n00:00:00,000 --> 00:00:02,000\nSalam\n", encoding="utf-8")
    aud = tmp_path / "aud.mp3"
    aud.write_bytes(b"mp3")

    spec = validate_and_clamp_creative_spec(
        {
            "slides": [
                {"photo_index": 0, "spoken_text": "Bir."},
                {"photo_index": 1, "spoken_text": "İki."},
                {"photo_index": 0, "spoken_text": "Üç."},
            ],
            "visual_inserts": [{"type": "location_card", "title": "Metro", "body": "2 dəq", "at_slide_index": 1, "y_pos": 360}],
        },
        num_candidate_images=2,
    )
    comp.build_cinematic_video(
        listing={"price": 100000, "location": "Bakı"},
        image_paths=[str(tmp_path / "a.jpg"), str(tmp_path / "b.jpg")],
        audio_path=str(aud),
        srt_path=str(srt),
        output_video_path=tmp_path / "final.mp4",
        duration=12.0,
        slide_durations=[4.0, 4.0, 4.0],
        creative_plan=spec,
    )
    assert captured_cmds
    fc = captured_cmds[0][captured_cmds[0].index("-filter_complex") + 1]
    # Insert PNG takes index 6, so audio_path is at [7:a] instead of hardcoded [6:a]
    assert "[7:a]asplit=2" in fc or "7:a" in captured_cmds[0]


def test_tts_build_segment_specs_from_creative_plan_and_sync(tmp_path):
    from src.media.tts_service import build_segment_specs_from_creative_plan, build_synced_timeline

    spec = validate_and_clamp_creative_spec(
        {
            "transition_duration": 0.6,
            "slides": [
                {"photo_index": 1, "spoken_text": "Bu işıqlı qonaq otağıdır."},
                {"photo_index": 0, "spoken_text": "Sizcə bu mənzil qiymətinə dəyərmi?"},
            ],
        },
        num_candidate_images=2,
    )
    paths = [str(tmp_path / "a.jpg"), str(tmp_path / "b.jpg")]
    full_text, segs = build_segment_specs_from_creative_plan(spec, paths)
    assert len(segs) == 2
    assert segs[0]["path"] == paths[1]
    assert segs[1]["path"] == paths[0]
    assert "qonaq otağıdır" in full_text

    tl_paths, tl_durs = build_synced_timeline(
        srt_path=None,
        segment_specs=segs,
        ordered_photos=paths,
        total_duration=8.0,
        trans_duration=0.6,
        disable_montage_expansion=True,
    )
    assert len(tl_paths) == 2
    assert tl_durs is not None and len(tl_durs) == 2


def test_local_worker_merges_creative_tags_into_ab_metadata():
    from src.worker.local_worker import BakuLocalWorker

    captured = {}

    class FakeRepo:
        def is_configured(self):
            return True
        def update_render_version(self, rv_id, patch):
            captured["rv_patch"] = patch
        def create_or_update_publication(self, **kw):
            captured["pub"] = kw

    worker = BakuLocalWorker.__new__(BakuLocalWorker)
    worker.repo = FakeRepo()

    worker._tag_render_ab_and_create_draft_publication(
        listing={"id": "list-1", "price": 120000, "canonical_niche": "GENERAL"},
        render_result={
            "render_version_id": "rv-1",
            "version_num": 1,
            "duration": 28.0,
            "creative_tags": {"opener_type": "best_room", "pacing_profile": "fast"},
            "explore_mode": "EXPLORE",
            "replication_task_id": "rep-99",
        },
        params={"_adaptive_selection": {"hook_type": "PRICE_FIRST", "duration_bucket": "SHORT_25_30", "evolution_tier": "CHAMPION", "micro_style": "TRUST_KUPCA_FIRST", "verdict": "TESTING", "rationale_az": "Test"}},
        route_info={"target_account_handle": "@bakuestate.official", "channel_niche": "GENERAL"},
    )
    ab_meta = captured["rv_patch"]["ab_metadata"]
    assert ab_meta["creative_tags"]["opener_type"] == "best_room"
    assert ab_meta["explore_mode"] == "EXPLORE"
    assert ab_meta["replication_task_id"] == "rep-99"
