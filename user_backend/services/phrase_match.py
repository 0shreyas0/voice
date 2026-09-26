"""Codeword / cancel-word detection in an STT transcript. Pure, no I/O.

Matching:
1. Normalize both texts: lower-case, drop apostrophes, split on anything that is not a
   letter or digit ("Is dinner-ready?" -> ["is", "dinner", "ready"]).
2. Slide a window of n-1, n and n+1 transcript tokens (n = phrase token count) and compare
   the window's joined letters with the phrase's joined letters by Levenshtein distance.
   Joining makes STT word splits/merges ("pine apple" vs "pineapple") harmless.
3. Allowed edits scale with phrase length and stay small, so unrelated text never matches:
   <= 4 letters: exact only, 5-9 letters: 1 edit, >= 10 letters: 2 edits.
"""
import re

import jellyfish

_TOKEN = re.compile(r"[^\W_]+")


def _tokens(text: str) -> list[str]:
    return _TOKEN.findall(text.lower().replace("'", "").replace("’", ""))


def _max_edits(length: int) -> int:
    if length <= 4:
        return 0
    if length <= 9:
        return 1
    return 2


def phrase_in_transcript(phrase: str, transcript: str) -> bool:
    if not phrase or not transcript:
        return False
    phrase_tokens = _tokens(phrase)
    transcript_tokens = _tokens(transcript)
    if not phrase_tokens or not transcript_tokens:
        return False

    target = "".join(phrase_tokens)
    allowed = _max_edits(len(target))
    n = len(phrase_tokens)
    for size in sorted({max(1, n - 1), n, n + 1}):
        for start in range(len(transcript_tokens) - size + 1):
            candidate = "".join(transcript_tokens[start:start + size])
            if jellyfish.levenshtein_distance(candidate, target) <= allowed:
                return True
    return False
