"""JSON persistence for a SearchIndex with version 1 migration."""

from __future__ import annotations

import json
from pathlib import Path

from .index import SearchIndex
from .models import Document, SearchError, StoreError

FORMAT_VERSION = 2
SUPPORTED_VERSIONS = (1, 2)


def save_index(index: SearchIndex, path: str | Path) -> None:
    """Write a version 2 index file with documents and term frequencies."""
    target = Path(path)
    payload = {
        "version": FORMAT_VERSION,
        "documents": [document.to_dict() for document in index.list()],
        "term_frequencies": index.term_frequencies(),
    }
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(target.name + ".tmp")
        temp.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        temp.replace(target)
    except OSError as exc:
        raise StoreError(f"cannot write index {target}: {exc}") from exc


def load_index(path: str | Path) -> SearchIndex:
    """Load version 1 or 2 index files, returning an empty index if absent."""
    source = Path(path)
    if not source.exists():
        return SearchIndex()
    try:
        data = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise StoreError(f"cannot read index {source}: {exc}") from exc
    if not isinstance(data, dict):
        raise StoreError("unsupported index format")
    version = data.get("version")
    if isinstance(version, bool) or not isinstance(version, int) or version not in SUPPORTED_VERSIONS:
        raise StoreError("unsupported index format")
    entries = data.get("documents")
    if not isinstance(entries, list):
        raise StoreError("index documents must be a list")
    index = SearchIndex()
    for entry in entries:
        document = Document.from_dict(entry)
        try:
            index.add(document)
        except SearchError as exc:
            raise StoreError(f"invalid index: {exc}") from exc
    if version == 2:
        stored = data.get("term_frequencies")
        if not isinstance(stored, dict):
            raise StoreError("index term_frequencies must be an object")
        if stored != index.term_frequencies():
            raise StoreError("index term_frequencies do not match documents")
    return index
