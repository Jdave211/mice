"""Data types shared by logslice modules."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL")


@dataclass(frozen=True)
class LogRecord:
    timestamp: datetime
    level: str
    service: str
    message: str
    duration_ms: int


@dataclass(frozen=True)
class LineError:
    line: int
    message: str


@dataclass(frozen=True)
class ParseResult:
    records: tuple[LogRecord, ...]
    errors: tuple[LineError, ...]
