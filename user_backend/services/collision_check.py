"""Code word / cancel word collision check (M7).

Pure function: no DB, no network, no clock. The route/repo layer does all I/O.

    collision_check(codeword, cancelword) -> (True, "") | (False, human-readable reason)

Either phrase may be None (not set yet); only the phrases given are checked.
Checks, in order:
  1. Generic: a phrase made only of very common words (e.g. "help", "not now") could fire
     by accident in normal conversation.
  2. Same phrase (ignoring case, punctuation and spacing).
  3. A shared content word (e.g. "leaving now" / "leaving soon").
  4. Content words that sound alike (Metaphone, or Soundex backed by spelling similarity),
     e.g. "ready" / "right".
  5. Whole phrases that sound alike or are spelled alike (e.g. "ice cream" / "I scream").
"""
import re

import jellyfish

# Function words: never distinctive on their own.
STOPWORDS = frozenset("""
a an the and or but if then so as at by for from in into of off on onto out over to up down
with without about above below under again further once here there when where why how
all any both each few more most other some such only own same than too very just now not no nor
can will would should could may might must shall do does did doing done be been being
am is are was were have has had having
i me my mine myself we us our ours ourselves you your yours yourself yourselves
he him his himself she her hers herself it its itself they them their theirs themselves
what which who whom whose this that these those
im ive ill id youre youve youll hes shes theyre thats whats theres lets
dont doesnt didnt cant wont isnt arent wasnt werent havent hasnt hadnt shouldnt wouldnt couldnt
oh um uh ah
""".split())

# Everyday conversational / alarm words that come up constantly in normal speech.
GENERIC_WORDS = frozenset("""
help stop wait yes yeah yep yup no nope nah ok okay alright hello hi hey bye goodbye
please thanks thank sorry excuse sure fine good great nice cool well maybe really actually
like love know think want need see look listen come go going get got call tell say said let
make take give put keep hold run hurry careful watch hear talk
home time day night morning today tonight tomorrow later soon way thing something nothing
everything anything someone somebody everyone people mom dad baby honey
emergency police danger fire sos cancel hurt scared afraid god gosh wow huh hmm
""".split())

COMMON_WORDS = STOPWORDS | GENERIC_WORDS

CONFUSION = "they could be confused under stress or poor audio"


def _normalize(phrase: str) -> str:
    phrase = phrase.lower().replace("'", "").replace("’", "")
    return " ".join(re.sub(r"[^a-z0-9]+", " ", phrase).split())


def _content_words(phrase: str) -> list[str]:
    return [w for w in phrase.split() if w not in STOPWORDS]


def _similarity(a: str, b: str) -> float:
    """1.0 = identical, 0.0 = nothing in common (normalized Levenshtein)."""
    if not a or not b:
        return 0.0
    return 1 - jellyfish.levenshtein_distance(a, b) / max(len(a), len(b))


def _sounds_alike(a: str, b: str) -> bool:
    meta_a, meta_b = jellyfish.metaphone(a), jellyfish.metaphone(b)
    if meta_a and meta_a == meta_b:
        return True
    # Soundex alone is too coarse for short words ("bus" / "big"), so require similar spelling too.
    return jellyfish.soundex(a) == jellyfish.soundex(b) and jellyfish.jaro_winkler_similarity(a, b) >= 0.75


def _generic_reason(label: str, phrase: str) -> str:
    words = phrase.split()
    if not words:
        return f"Your {label} is empty. Choose a word or phrase with at least one letter or number."
    if all(w in COMMON_WORDS for w in words):
        if len(words) == 1:
            return (f'"{phrase}" is too common in everyday speech to use as your {label} - it could go off '
                    f"by accident. Choose a more unusual word or phrase.")
        return (f'Your {label} "{phrase}" is made up only of very common words, so it could come up in normal '
                f"conversation. Add a more distinctive word.")
    return ""


def collision_check(codeword: str | None, cancelword: str | None) -> tuple[bool, str]:
    code = _normalize(codeword) if codeword is not None else None
    cancel = _normalize(cancelword) if cancelword is not None else None

    for label, phrase in (("code word", code), ("cancel word", cancel)):
        if phrase is not None:
            reason = _generic_reason(label, phrase)
            if reason:
                return False, reason

    if code is None or cancel is None:
        return True, ""

    if code == cancel or code.replace(" ", "") == cancel.replace(" ", ""):
        return False, f'Your code word and cancel word are the same ("{code}"). They must be clearly different.'

    code_words, cancel_words = _content_words(code), _content_words(cancel)
    for word in code_words:
        if word in cancel_words:
            return False, (f'Your code word and cancel word both use the word "{word}" - {CONFUSION}. '
                           f"Choose phrases that share no words.")

    for a in code_words:
        for b in cancel_words:
            if _sounds_alike(a, b):
                return False, (f'"{a}" in your code word sounds too much like "{b}" in your cancel word - '
                               f"{CONFUSION}. Choose phrases that sound clearly different.")

    joined_code, joined_cancel = code.replace(" ", ""), cancel.replace(" ", "")
    if _similarity(jellyfish.metaphone(joined_code), jellyfish.metaphone(joined_cancel)) >= 0.8:
        return False, (f'Your code word "{code}" and cancel word "{cancel}" sound too similar - {CONFUSION}. '
                       f"Choose phrases that sound clearly different.")
    if _similarity(code, cancel) >= 0.7:
        return False, (f'Your code word "{code}" and cancel word "{cancel}" are spelled too similarly - '
                       f"{CONFUSION}. Choose phrases that look and sound clearly different.")

    return True, ""
