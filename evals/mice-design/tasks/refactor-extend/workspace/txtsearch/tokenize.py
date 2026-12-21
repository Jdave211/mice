"""Tokenization shared by indexing, queries, and persistence."""

from __future__ import annotations

import re

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def tokenize(text: str) -> list[str]:
    """Return lowercase ASCII alphanumeric tokens in encounter order.

    Case folding runs before matching, so ``Straße`` contributes ``strasse``.
    Punctuation and whitespace separate tokens and are otherwise discarded.
    """
    return _TOKEN_RE.findall(text.casefold())
