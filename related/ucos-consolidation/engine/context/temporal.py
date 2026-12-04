"""UCXI-000001 — Temporal Domain Implementation (Planetary Time, Multiple Calendars).

The temporal context domain provides the authoritative time frame, ordering and
resolution within which all other contexts hold. It supports multiple calendar
systems, planetary time standards, and temporal reasoning.

This implementation follows the ontological shape declared in Part 03:
    - reference_frame (string, required): The clock or epoch the assertion is relative to
    - ordering (string, required): How events are ordered (causal · sequence · none)
    - resolution (string, required): The granularity at which time is distinguished
    - note (string, optional): Human rationale for this context assertion

Reference frames supported:
    - UTC: Coordinated Universal Time (primary)
    - TAI: International Atomic Time
    - TT: Terrestrial Time
    - GPS: GPS Time
    - UNIX: Unix epoch (seconds since 1970-01-01)
    - ISO8601: ISO 8601 calendar dates
    - JULIAN: Julian Day Number
    - MODIFIED_JULIAN: Modified Julian Date
    - PLANETARY: Planetary time (Mars sol, etc.)
    - CUSTOM: Custom reference frame

Ordering modes:
    - causal: Causal ordering (event A causes event B)
    - sequence: Total sequence ordering
    - partial: Partial ordering
    - none: No ordering imposed

Resolution levels:
    - nanosecond: 10^-9 seconds
    - microsecond: 10^-6 seconds
    - millisecond: 10^-3 seconds
    - second: 1 second
    - minute: 60 seconds
    - hour: 3600 seconds
    - day: 86400 seconds
    - week: 7 days
    - month: calendar month
    - year: calendar year
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from engine.context.errors import ContextValidationError
from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority

# --------------------------------------------------------------------------- #
# Reference Frames
# --------------------------------------------------------------------------- #


class TemporalReferenceFrame(str, Enum):
    """Supported temporal reference frames."""

    UTC = "utc"
    TAI = "tai"
    TT = "tt"
    GPS = "gps"
    UNIX = "unix"
    ISO8601 = "iso8601"
    JULIAN = "julian"
    MODIFIED_JULIAN = "modified_julian"
    PLANETARY = "planetary"
    CUSTOM = "custom"

    @classmethod
    def coerce(cls, value: str) -> TemporalReferenceFrame:
        try:
            return cls(value.lower())
        except ValueError:
            raise ContextValidationError(
                f"Unknown temporal reference frame: {value}",
                allowed=[f.value for f in cls],
            )


class TemporalOrdering(str, Enum):
    """Temporal ordering modes."""

    CAUSAL = "causal"
    SEQUENCE = "sequence"
    PARTIAL = "partial"
    NONE = "none"

    @classmethod
    def coerce(cls, value: str) -> TemporalOrdering:
        try:
            return cls(value.lower())
        except ValueError:
            raise ContextValidationError(
                f"Unknown temporal ordering: {value}",
                allowed=[o.value for o in cls],
            )


class TemporalResolution(str, Enum):
    """Temporal resolution/granularity levels."""

    NANOSECOND = "nanosecond"
    MICROSECOND = "microsecond"
    MILLISECOND = "millisecond"
    SECOND = "second"
    MINUTE = "minute"
    HOUR = "hour"
    DAY = "day"
    WEEK = "week"
    MONTH = "month"
    YEAR = "year"

    @classmethod
    def coerce(cls, value: str) -> TemporalResolution:
        try:
            return cls(value.lower())
        except ValueError:
            raise ContextValidationError(
                f"Unknown temporal resolution: {value}",
                allowed=[r.value for r in cls],
            )

    def to_seconds(self) -> float | None:
        """Approximate duration in seconds (None for variable units)."""
        return {
            self.NANOSECOND: 1e-9,
            self.MICROSECOND: 1e-6,
            self.MILLISECOND: 1e-3,
            self.SECOND: 1.0,
            self.MINUTE: 60.0,
            self.HOUR: 3600.0,
            self.DAY: 86400.0,
            self.WEEK: 604800.0,
        }.get(self)


# --------------------------------------------------------------------------- #
# Calendar Systems
# --------------------------------------------------------------------------- #


class CalendarSystem(str, Enum):
    """Supported calendar systems."""

    GREGORIAN = "gregorian"
    JULIAN = "julian"
    ISLAMIC = "islamic"
    HEBREW = "hebrew"
    CHINESE = "chinese"
    PERSIAN = "persian"
    INDIAN_NATIONAL = "indian_national"
    ETHIOPIAN = "ethiopian"
    FRENCH_REPUBLICAN = "french_republican"
    ISO_WEEK = "iso_week"
    MARS_SOL = "mars_sol"  # Martian solar day


# --------------------------------------------------------------------------- #
# Temporal Dimension Specs (matching ontology declaration)
# --------------------------------------------------------------------------- #

TEMPORAL_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="reference_frame",
        value_type="string",
        required=True,
        description="The clock or epoch the assertion is relative to (utc, tai, tt, gps, unix, iso8601, julian, modified_julian, planetary, custom)",
    ),
    DimensionSpec(
        name="ordering",
        value_type="string",
        required=True,
        description="How events are ordered (causal, sequence, partial, none)",
    ),
    DimensionSpec(
        name="resolution",
        value_type="string",
        required=True,
        description="The granularity at which time is distinguished (nanosecond...year)",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended temporal dimensions (optional, for richer temporal contexts)
    DimensionSpec(
        name="calendar_system",
        value_type="string",
        required=False,
        description="Calendar system in use (gregorian, julian, islamic, hebrew, chinese, persian, ...)",
    ),
    DimensionSpec(
        name="timezone",
        value_type="string",
        required=False,
        description="IANA timezone identifier (e.g., America/New_York, UTC)",
    ),
    DimensionSpec(
        name="epoch",
        value_type="string",
        required=False,
        description="Epoch reference for relative time (e.g., unix, gps, custom)",
    ),
    DimensionSpec(
        name="leap_second_handling",
        value_type="string",
        required=False,
        description="How leap seconds are handled (ignore, smear, strict)",
    ),
    DimensionSpec(
        name="planetary_body",
        value_type="string",
        required=False,
        description="Planetary body for planetary time (earth, mars, ...)",
    ),
)


# --------------------------------------------------------------------------- #
# Temporal Context Factory
# --------------------------------------------------------------------------- #


@dataclass(frozen=True, slots=True)
class TemporalContext:
    """A fully-specified temporal context."""

    reference_frame: TemporalReferenceFrame
    ordering: TemporalOrdering
    resolution: TemporalResolution
    calendar_system: CalendarSystem = CalendarSystem.GREGORIAN
    timezone: str = "UTC"
    epoch: str | None = None
    leap_second_handling: str = "ignore"
    planetary_body: str = "earth"
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        """Convert to ContextValue tuple for registration."""
        values = {
            "reference_frame": self.reference_frame.value,
            "ordering": self.ordering.value,
            "resolution": self.resolution.value,
            "calendar_system": self.calendar_system.value,
            "timezone": self.timezone,
            "leap_second_handling": self.leap_second_handling,
            "planetary_body": self.planetary_body,
        }
        if self.epoch:
            values["epoch"] = self.epoch
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "temporal_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        """Create a ContextDeclaration for registration."""
        return ContextDeclaration(
            kind=ContextKind.TEMPORAL.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


# --------------------------------------------------------------------------- #
# Predefined Temporal Contexts
# --------------------------------------------------------------------------- #


def utc_now_context(
    namespace: str = "ucos",
    natural_key: str = "utc-now",
    authority: ContextAuthority = ContextAuthority.OPERATIONAL,
    resolution: TemporalResolution = TemporalResolution.MILLISECOND,
) -> TemporalContext:
    """Create a temporal context for 'now' in UTC."""
    return TemporalContext(
        reference_frame=TemporalReferenceFrame.UTC,
        ordering=TemporalOrdering.SEQUENCE,
        resolution=resolution,
        timezone="UTC",
        note="Current UTC time context",
    )


def unix_epoch_context(
    namespace: str = "ucos",
    natural_key: str = "unix-epoch",
    authority: ContextAuthority = ContextAuthority.OPERATIONAL,
) -> TemporalContext:
    """Create a temporal context using Unix epoch."""
    return TemporalContext(
        reference_frame=TemporalReferenceFrame.UNIX,
        ordering=TemporalOrdering.SEQUENCE,
        resolution=TemporalResolution.SECOND,
        epoch="unix",
        note="Unix epoch (1970-01-01T00:00:00Z) reference",
    )


def gps_time_context(
    namespace: str = "ucos",
    natural_key: str = "gps-time",
    authority: ContextAuthority = ContextAuthority.OPERATIONAL,
) -> TemporalContext:
    """Create a temporal context using GPS time."""
    return TemporalContext(
        reference_frame=TemporalReferenceFrame.GPS,
        ordering=TemporalOrdering.SEQUENCE,
        resolution=TemporalResolution.NANOSECOND,
        note="GPS time (no leap seconds)",
    )


def mars_sol_context(
    namespace: str = "ucos",
    natural_key: str = "mars-sol",
    authority: ContextAuthority = ContextAuthority.OPERATIONAL,
) -> TemporalContext:
    """Create a temporal context for Martian solar time."""
    return TemporalContext(
        reference_frame=TemporalReferenceFrame.PLANETARY,
        ordering=TemporalOrdering.SEQUENCE,
        resolution=TemporalResolution.SECOND,
        calendar_system=CalendarSystem.MARS_SOL,
        planetary_body="mars",
        note="Martian solar day (sol) context",
    )


# --------------------------------------------------------------------------- #
# Time Conversion Utilities
# --------------------------------------------------------------------------- #


def convert_time(
    value: float | datetime,
    from_frame: TemporalReferenceFrame,
    to_frame: TemporalReferenceFrame,
    *,
    at: datetime | None = None,
) -> float | datetime:
    """Convert a time value between reference frames.

    This is a simplified implementation. Full conversion requires external
    libraries (e.g., astropy for TAI/TT/GPS conversions with leap seconds).
    """
    if from_frame == to_frame:
        return value

    # Convert to UTC as intermediate
    utc_value = _to_utc(value, from_frame, at=at)
    return _from_utc(utc_value, to_frame)


def _to_utc(value: float | datetime, frame: TemporalReferenceFrame, at: datetime | None) -> datetime:
    """Convert to UTC datetime."""
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    if frame == TemporalReferenceFrame.UNIX:
        return datetime.fromtimestamp(value, tz=timezone.utc)

    if frame == TemporalReferenceFrame.GPS:
        # GPS epoch: 1980-01-06T00:00:00Z
        gps_epoch = datetime(1980, 1, 6, tzinfo=timezone.utc)
        # GPS doesn't have leap seconds; UTC does
        # Simplified: treat as UTC + offset (changes with leap seconds)
        return gps_epoch + __import__("datetime").timedelta(seconds=value)

    if frame == TemporalReferenceFrame.JULIAN:
        # Julian Day to datetime
        jd = value
        # Algorithm from Fliegel & Van Flandern
        jd_int = int(jd + 0.5)
        f = jd + 0.5 - jd_int
        i = jd_int + 68569
        k = (4 * i) // 146097
        i = i - (146097 * k + 3) // 4
        l = (4000 * (i + 1)) // 1461001
        i = i - (1461 * l) // 4 + 31
        j = (80 * i) // 2447
        day = i - (2447 * j) // 80
        i = j // 11
        month = j + 2 - 12 * i
        year = 100 * (k - 49) + l + i
        hour = int(f * 24)
        minute = int((f * 24 - hour) * 60)
        second = int(((f * 24 - hour) * 60 - minute) * 60)
        return datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc)

    # Default: assume already UTC
    return datetime.fromtimestamp(value, tz=timezone.utc) if isinstance(value, (int, float)) else datetime.now(timezone.utc)


def _from_utc(utc_dt: datetime, frame: TemporalReferenceFrame) -> float | datetime:
    """Convert from UTC datetime to target frame."""
    if frame == TemporalReferenceFrame.UTC:
        return utc_dt

    if frame == TemporalReferenceFrame.UNIX:
        return utc_dt.timestamp()

    if frame == TemporalReferenceFrame.GPS:
        gps_epoch = datetime(1980, 1, 6, tzinfo=timezone.utc)
        return (utc_dt - gps_epoch).total_seconds()

    if frame == TemporalReferenceFrame.JULIAN:
        # Datetime to Julian Day
        year = utc_dt.year
        month = utc_dt.month
        day = utc_dt.day
        hour = utc_dt.hour
        minute = utc_dt.minute
        second = utc_dt.second
        a = (14 - month) // 12
        y = year + 4800 - a
        m = month + 12 * a - 3
        jd = day + ((153 * m + 2) // 5) + 365 * y + (y // 4) - (y // 100) + (y // 400) - 32045
        f = (hour + minute / 60.0 + second / 3600.0) / 24.0
        return jd + f - 0.5

    return utc_dt


def now_in_frame(frame: TemporalReferenceFrame) -> float | datetime:
    """Get current time in the specified reference frame."""
    utc_now = datetime.now(timezone.utc)
    return _from_utc(utc_now, frame)


# --------------------------------------------------------------------------- #
# Period & Schedule Support
# --------------------------------------------------------------------------- #


@dataclass(frozen=True, slots=True)
class TemporalPeriod:
    """A temporal period with start and end."""

    start: datetime
    end: datetime
    reference_frame: TemporalReferenceFrame = TemporalReferenceFrame.UTC

    def contains(self, dt: datetime) -> bool:
        return self.start <= dt <= self.end

    def duration_seconds(self) -> float:
        return (self.end - self.start).total_seconds()

    def overlaps(self, other: TemporalPeriod) -> bool:
        return self.start <= other.end and other.start <= self.end


@dataclass(frozen=True, slots=True)
class TemporalSchedule:
    """A recurring temporal schedule."""

    pattern: str  # cron-like or ISO 8601 recurring interval
    reference_frame: TemporalReferenceFrame = TemporalReferenceFrame.UTC
    timezone: str = "UTC"
    start: datetime | None = None
    end: datetime | None = None

    def next_occurrence(self, after: datetime | None = None) -> datetime | None:
        """Calculate next occurrence (simplified - use croniter for production)."""
        # Placeholder implementation
        return after or datetime.now(timezone.utc)


# --------------------------------------------------------------------------- #
# Exports
# --------------------------------------------------------------------------- #

__all__ = [
    # Enums
    "TemporalReferenceFrame",
    "TemporalOrdering",
    "TemporalResolution",
    "CalendarSystem",
    # Dimensions
    "TEMPORAL_DIMENSIONS",
    # Context
    "TemporalContext",
    # Predefined contexts
    "utc_now_context",
    "unix_epoch_context",
    "gps_time_context",
    "mars_sol_context",
    # Conversion
    "convert_time",
    "now_in_frame",
    # Period/Schedule
    "TemporalPeriod",
    "TemporalSchedule",
]