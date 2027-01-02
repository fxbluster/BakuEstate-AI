"""Unit tests for voice-synchronized editorial beat matching."""

from __future__ import annotations

from pathlib import Path

from src.media.voice_beat_sync import match_voice_synced_beats, parse_srt_cues

SAMPLE_LISTING = {
    "title": "Nərimanovda 3 otaqlı kupçalı mənzil",
    "price_azn_normalized": 185000,
    "price": 185000,
    "currency": "AZN",
    "area": 100,
    "rooms": 3,
    "floor": 7,
    "floors": 16,
    "has_bill_of_sale": True,
    "location": "Nərimanov m.",
    "district_normalized": "Nərimanov",
}


def test_parse_srt_cues_reads_timestamps_and_text(tmp_path: Path) -> None:
    srt = tmp_path / "sample.srt"
    srt.write_text(
        "1\n"
        "00:00:00,500 --> 00:00:03,000\n"
        "Təcili satış!\n\n"
        "2\n"
        "00:00:04,200 --> 00:00:06,500\n"
        "Mənzil kupçalıdır və ipotekaya yararlıdır.\n",
        encoding="utf-8",
    )
    cues = parse_srt_cues(srt)
    assert len(cues) == 2
    assert cues[0]["start"] == 0.5
    assert cues[0]["end"] == 3.0
    assert cues[0]["text"] == "Təcili satış!"
    assert cues[1]["start"] == 4.2
    assert "kupçalıdır" in cues[1]["text"]


def test_match_voice_synced_beats_aligns_to_exact_cue_time(tmp_path: Path) -> None:
    srt = tmp_path / "voice.srt"
    srt.write_text(
        "1\n"
        "00:00:05,000 --> 00:00:07,000\n"
        "Sənədi kupçadır, tam hazırdır.\n\n"
        "2\n"
        "00:00:08,500 --> 00:00:10,500\n"
        "Metro stansiyasına cəmi 5 dəqiqə.\n\n"
        "3\n"
        "00:00:12,000 --> 00:00:14,000\n"
        "Tam əla təmirli və kombi istilik sistemi.\n",
        encoding="utf-8",
    )
    beats = match_voice_synced_beats(SAMPLE_LISTING, srt, w_start=2.4, w_end=20.0)
    assert len(beats) == 3
    assert beats[0]["beat_id"] == "kupca_seal_beat"
    assert beats[0]["start"] == 4.9
    assert beats[0]["end"] == 6.9
    assert beats[1]["beat_id"] == "metro_pin_beat"
    assert beats[1]["start"] == 8.4
    assert beats[2]["beat_id"] == "renovation_lux_beat"
    assert beats[2]["start"] == 11.9


def test_match_voice_synced_beats_enforces_min_gap_and_max_beats(tmp_path: Path) -> None:
    srt = tmp_path / "dense.srt"
    srt.write_text(
        "1\n"
        "00:00:04,000 --> 00:00:05,000\n"
        "Kupçalı mənzil.\n\n"
        "2\n"
        "00:00:05,200 --> 00:00:06,200\n"
        "İpotekaya yararlıdır.\n\n"
        "3\n"
        "00:00:07,000 --> 00:00:08,000\n"
        "Metro yaxınlığındadır.\n\n"
        "4\n"
        "00:00:10,000 --> 00:00:11,000\n"
        "Geniş 3 otaqlı.\n\n"
        "5\n"
        "00:00:13,000 --> 00:00:14,000\n"
        "Müasir mətbəx mebeli.\n\n"
        "6\n"
        "00:00:16,000 --> 00:00:17,000\n"
        "Qapalı həyət və mühafizə.\n",
        encoding="utf-8",
    )
    beats = match_voice_synced_beats(SAMPLE_LISTING, srt, w_start=2.4, w_end=22.0, max_beats=4)
    assert len(beats) <= 4
    # Cue 2 (5.1s) is only 1.2s after cue 1 (3.9s) and must be skipped
    beat_ids = [b["beat_id"] for b in beats]
    assert "kupca_seal_beat" in beat_ids
    assert "mortgage_ready_beat" not in beat_ids
    for i in range(1, len(beats)):
        assert beats[i]["start"] - beats[i - 1]["start"] >= 2.4


def test_match_voice_synced_beats_respects_available_beat_ids(tmp_path: Path) -> None:
    srt = tmp_path / "filter.srt"
    srt.write_text(
        "1\n"
        "00:00:04,500 --> 00:00:06,500\n"
        "Mənzil ipotekaya yararlıdır və kombi istidir.\n\n"
        "2\n"
        "00:00:08,000 --> 00:00:10,000\n"
        "Metro yaxınlığında yerləşir.\n",
        encoding="utf-8",
    )
    overlay_v2_beats = {"price_m2_beat", "kupca_seal_beat", "metro_pin_beat"}
    beats_v2 = match_voice_synced_beats(
        SAMPLE_LISTING,
        srt,
        w_start=2.4,
        w_end=18.0,
        available_beat_ids=overlay_v2_beats,
    )
    assert [b["beat_id"] for b in beats_v2] == ["metro_pin_beat"]

    overlay_v3_beats = overlay_v2_beats | {"mortgage_ready_beat", "heating_combi_beat"}
    beats_v3 = match_voice_synced_beats(
        SAMPLE_LISTING,
        srt,
        w_start=2.4,
        w_end=18.0,
        available_beat_ids=overlay_v3_beats,
    )
    assert [b["beat_id"] for b in beats_v3] == ["mortgage_ready_beat", "metro_pin_beat"]


def test_match_voice_synced_beats_falls_back_when_no_srt_or_no_match(tmp_path: Path) -> None:
    # Missing SRT
    fb_missing = match_voice_synced_beats(SAMPLE_LISTING, None, w_start=2.4, w_end=12.0)
    assert len(fb_missing) == 2
    assert fb_missing[0]["beat_id"] == "price_m2_beat"

    # Unmatched SRT text
    srt = tmp_path / "nomatch.srt"
    srt.write_text(
        "1\n"
        "00:00:04,000 --> 00:00:06,000\n"
        "Salam dostlar bu gün maraqlı bir təqdimatımız var.\n",
        encoding="utf-8",
    )
    fb_nomatch = match_voice_synced_beats(SAMPLE_LISTING, srt, w_start=2.4, w_end=12.0)
    assert len(fb_nomatch) == 2
    assert fb_nomatch[0]["beat_id"] == "price_m2_beat"
