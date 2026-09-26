"""B.5 — collision_check is a pure function: (codeword, cancelword) -> (ok, reason)."""
import inspect

import pytest

from user_backend.services import collision_check as collision_module
from user_backend.services.collision_check import collision_check


def test_module_does_no_io():
    source = inspect.getsource(collision_module)
    for banned in ("psycopg", "redis", "httpx", "requests", "user_backend.db", "socket", "open("):
        assert banned not in source


def rejected(codeword, cancelword) -> str:
    ok, reason = collision_check(codeword, cancelword)
    assert ok is False
    assert reason.strip(), "rejections must carry a human-readable reason"
    return reason


# ── valid pairs pass ─────────────────────────────────────────────


def test_valid_distinct_pair_passes():
    assert collision_check("blue umbrella", "all clear now") == (True, "")


@pytest.mark.parametrize(
    "codeword,cancelword",
    [
        ("purple elephant", "sunny morning"),
        ("pineapple pizza", "green light"),
        ("is dinner ready", "all clear now"),
        ("the eagle has landed", "weather looks nice"),
        ("code red", "all clear"),
        ("banana bread", "piano lesson"),
        ("i forgot my charger", "the kettle is on"),
        ("lighthouse", "bicycle"),
    ],
)
def test_other_sensible_pairs_are_not_over_rejected(codeword, cancelword):
    assert collision_check(codeword, cancelword) == (True, "")


def test_unset_words_only_check_what_is_given():
    assert collision_check(None, None) == (True, "")
    assert collision_check("blue umbrella", None) == (True, "")
    assert collision_check(None, "all clear now") == (True, "")


# ── demo pair (MASTER_PROMPT §12) ────────────────────────────────


def test_demo_phrases_are_individually_acceptable():
    assert collision_check("is dinner ready", None) == (True, "")
    assert collision_check(None, "not right now") == (True, "")


@pytest.mark.parametrize("codeword,cancelword", [("is dinner ready", "not right now"), ("not right now", "is dinner ready")])
def test_demo_pair_rejected_for_ready_sounding_like_right(codeword, cancelword):
    reason = rejected(codeword, cancelword)
    assert '"ready"' in reason and '"right"' in reason
    assert "sounds" in reason


# ── exact / near-exact ───────────────────────────────────────────


def test_exact_match_rejected():
    assert "same" in rejected("blue umbrella", "blue umbrella")


def test_match_ignoring_case_punctuation_and_spacing_rejected():
    assert "same" in rejected("blue umbrella", "  Blue   UMBRELLA! ")
    assert "same" in rejected("bluebird", "blue bird")


def test_shared_content_word_rejected():
    reason = rejected("leaving now", "leaving soon")
    assert '"leaving"' in reason


def test_edit_distance_similarity_rejected():
    assert "spelled too similarly" in rejected("mango", "tango")
    assert "spelled too similarly" in rejected("red rover", "bread over")


# ── phonetic ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "codeword,cancelword,a,b",
    [
        ("safe word", "save bird", "safe", "save"),  # Metaphone SF = SF
        ("sea shell", "see bell", "sea", "see"),  # homophones
        ("tiger lily", "taker hill", "tiger", "taker"),  # Soundex T260 + similar spelling
        ("pepper", "paper", "pepper", "paper"),
    ],
)
def test_phonetic_content_word_match_rejected(codeword, cancelword, a, b):
    reason = rejected(codeword, cancelword)
    assert f'"{a}"' in reason and f'"{b}"' in reason


def test_whole_phrase_phonetic_match_rejected():
    assert "sound too similar" in rejected("ice cream", "i scream")


# ── generic words ────────────────────────────────────────────────


@pytest.mark.parametrize("word", ["help", "stop", "wait", "yes", "no", "okay", "hello", "Help!"])
def test_generic_single_word_rejected_as_codeword(word):
    assert "too common" in rejected(word, None)


def test_generic_word_rejected_as_cancelword():
    reason = rejected(None, "stop")
    assert "too common" in reason and "cancel word" in reason


@pytest.mark.parametrize("phrase", ["help me", "please stop", "good night", "call me later", "i am fine"])
def test_phrase_of_only_common_words_rejected(phrase):
    assert "very common words" in rejected(phrase, None)


def test_generic_check_applies_even_when_other_word_is_fine():
    assert "too common" in rejected("blue umbrella", "okay")


def test_empty_after_normalization_rejected():
    assert "empty" in rejected("!!!", None)
