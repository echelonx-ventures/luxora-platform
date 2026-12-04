"""UCXI-000001 — Linguistic Domain Stub.

The linguistic context domain provides language dimensions:
languages, dialects, scripts, text direction, translation context, locale settings, multilingual support.

Ontological shape (from Part 03):
    - language (string, required): The language in force
    - register (string, required): The register or genre of expression
    - encoding (string, required): The encoding carrying the expression
    - note (string, optional): Human rationale

This is a STUB implementation - to be completed per L.1 task.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from engine.context.model import ContextValue, ContextDeclaration, values_from_mapping
from engine.context.ontology import DimensionSpec
from engine.context.taxonomy import ContextKind, ContextAuthority


class TextDirection(str, Enum):
    """Text writing directions."""

    LTR = "ltr"  # Left-to-right
    RTL = "rtl"  # Right-to-left
    TTB = "ttb"  # Top-to-bottom
    BTT = "btt"  # Bottom-to-top


class LanguageRegister(str, Enum):
    """Language registers/genres."""

    FORMAL = "formal"
    INFORMAL = "informal"
    TECHNICAL = "technical"
    LEGAL = "legal"
    ACADEMIC = "academic"
    COLLOQUIAL = "colloquial"
    LITERARY = "literary"
    BUSINESS = "business"
    MEDICAL = "medical"
    SCIENTIFIC = "scientific"


LINGUISTIC_DIMENSIONS: tuple[DimensionSpec, ...] = (
    DimensionSpec(
        name="language",
        value_type="string",
        required=True,
        description="The language in force (ISO 639 code)",
    ),
    DimensionSpec(
        name="register",
        value_type="string",
        required=True,
        description="The register or genre of expression",
    ),
    DimensionSpec(
        name="encoding",
        value_type="string",
        required=True,
        description="The encoding carrying the expression (UTF-8, UTF-16, etc.)",
    ),
    DimensionSpec(
        name="note",
        value_type="string",
        required=False,
        description="Human rationale for this context assertion.",
    ),
    # Extended dimensions
    DimensionSpec(
        name="script",
        value_type="string",
        required=False,
        description="Writing script (ISO 15924 code: Latn, Cyrl, Arab, Hans, etc.)",
    ),
    DimensionSpec(
        name="text_direction",
        value_type="string",
        required=False,
        description="Text direction (ltr, rtl, ttb, btt)",
    ),
    DimensionSpec(
        name="locale",
        value_type="string",
        required=False,
        description="Locale identifier (e.g., en-US, fr-FR, zh-CN)",
    ),
    DimensionSpec(
        name="dialect",
        value_type="string",
        required=False,
        description="Language dialect or variant",
    ),
    DimensionSpec(
        name="translation_context",
        value_type="string",
        required=False,
        description="Translation context identifier (source/target language pair)",
    ),
    DimensionSpec(
        name="terminology_domain",
        value_type="string",
        required=False,
        description="Terminology domain (medical, legal, technical, etc.)",
    ),
)


@dataclass(frozen=True, slots=True)
class LinguisticContext:
    """A linguistic context specification."""

    language: str  # ISO 639 code
    register: str
    encoding: str = "UTF-8"
    script: str | None = None
    text_direction: str = "ltr"
    locale: str | None = None
    dialect: str | None = None
    translation_context: str | None = None
    terminology_domain: str | None = None
    note: str = ""

    def to_values(self, authority: ContextAuthority, source: str) -> tuple[ContextValue, ...]:
        values = {
            "language": self.language,
            "register": self.register,
            "encoding": self.encoding,
            "text_direction": self.text_direction,
        }
        if self.script:
            values["script"] = self.script
        if self.locale:
            values["locale"] = self.locale
        if self.dialect:
            values["dialect"] = self.dialect
        if self.translation_context:
            values["translation_context"] = self.translation_context
        if self.terminology_domain:
            values["terminology_domain"] = self.terminology_domain
        if self.note:
            values["note"] = self.note
        return values_from_mapping(values, authority=authority, source=source)

    def to_declaration(
        self,
        namespace: str,
        natural_key: str,
        authority: ContextAuthority = ContextAuthority.OPERATIONAL,
        source: str = "linguistic_context",
        boundary: str = "universal",
        parent: str | None = None,
        description: str = "",
    ) -> ContextDeclaration:
        return ContextDeclaration(
            kind=ContextKind.LINGUISTIC.value,
            namespace=namespace,
            natural_key=natural_key,
            values=self.to_values(authority, source),
            authority=authority,
            boundary=boundary,
            parent=parent,
            description=description or self.note,
        )


__all__ = [
    "TextDirection",
    "LanguageRegister",
    "LINGUISTIC_DIMENSIONS",
    "LinguisticContext",
]