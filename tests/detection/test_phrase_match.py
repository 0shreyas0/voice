import pytest

from user_backend.services.phrase_match import phrase_in_transcript


@pytest.mark.parametrize("phrase,transcript", [
    ("is dinner ready", "is dinner ready"),
    ("is dinner ready", "Hey mom, IS DINNER READY?"),
    ("is dinner ready", "so... is dinner-ready yet"),
    ("is dinner ready", "is diner ready"),  # STT dropped a letter
    ("is dinner ready", "is dinner reddy"),  # STT misspelling
    ("is dinner ready", "isdinner ready"),  # STT merged words
    ("pineapple", "I could go for some pine apple"),  # STT split word
    ("pineapple", "pineapples are great"),
    ("purple elephant", "I saw a purple elefant today"),
    ("don't forget the milk", "Dont forget the milk!"),
    ("Is Dinner Ready", "  is   dinner   ready  "),
])
def test_matches(phrase, transcript):
    assert phrase_in_transcript(phrase, transcript) is True


@pytest.mark.parametrize("phrase,transcript", [
    ("is dinner ready", "not right now"),
    ("is dinner ready", "I'll be home for dinner soon"),
    ("is dinner ready", "his dinner is ready"),
    ("is dinner ready", "is dinner here"),
    ("is dinner ready", "ready"),
    ("not right now", "is dinner ready"),
    ("pineapple", "apple pie"),
    ("purple elephant", "the elephant was grey"),
    ("blue", "glue"),  # short phrases require an exact token match
    ("blue", "bluebird"),
])
def test_does_not_match_unrelated_text(phrase, transcript):
    assert phrase_in_transcript(phrase, transcript) is False


@pytest.mark.parametrize("phrase,transcript", [
    ("", "is dinner ready"),
    ("is dinner ready", ""),
    (None, "is dinner ready"),
    ("is dinner ready", None),
    ("?!", "is dinner ready"),
    ("is dinner ready", "...!!"),
])
def test_empty_inputs_are_false(phrase, transcript):
    assert phrase_in_transcript(phrase, transcript) is False
