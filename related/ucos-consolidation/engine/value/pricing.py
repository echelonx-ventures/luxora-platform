"""
Dynamic Pricing Engine for UCOS Ω∞
Implements configurable pricing models with registry-driven configuration.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any
from enum import Enum
import hashlib
import json
import time
from abc import ABC, abstractmethod


class PricingModel(str, Enum):
    """Supported pricing models."""
    FREE = "free"
    ONE_TIME = "one_time"
    RECURRING = "recurring"
    PER_UNIT = "per_unit"
    TIERED = "tiered"
    VOLUME = "volume"
    DYNAMIC = "dynamic"


class Currency(str, Enum):
    """Supported currencies (ISO 4217)."""
    USD = "USD"
    EUR = "EUR"
    GBP = "GBP"
    JPY = "JPY"
    CAD = "CAD"
    AUD = "AUD"
    CHF = "CHF"
    CNY = "CNY"
    INR = "INR"


@dataclass
class PriceComponent:
    """A single price component."""
    model: PricingModel
    amount: float
    currency: Currency = Currency.USD
    unit: Optional[str] = None  # e.g., "month", "year", "item", "api_call"
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "model": self.model.value,
            "amount": self.amount,
            "currency": self.currency.value,
            "unit": self.unit,
            "metadata": self.metadata
        }


@dataclass
class PricingRule:
    """A pricing rule with conditions and price components."""
    rule_id: str
    name: str
    conditions: Dict[str, Any]  # Conditions for rule application
    components: List[PriceComponent]
    priority: int = 0
    enabled: bool = True
    valid_from: Optional[float] = None  # Unix timestamp
    valid_until: Optional[float] = None  # Unix timestamp

    def matches(self, context: Dict[str, Any]) -> bool:
        """Check if rule matches the given context."""
        if not self.enabled:
            return False
        now = time.time()
        if self.valid_from and now < self.valid_from:
            return False
        if self.valid_until and now > self.valid_until:
            return False
        for key, expected in self.conditions.items():
            if key not in context:
                return False
            if isinstance(expected, list):
                if context[key] not in expected:
                    return False
            elif context[key] != expected:
                return False
        return True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "rule_id": self.rule_id,
            "name": self.name,
            "conditions": self.conditions,
            "components": [c.to_dict() for c in self.components],
            "priority": self.priority,
            "enabled": self.enabled,
            "valid_from": self.valid_from,
            "valid_until": self.valid_until
        }


@dataclass
class PricingResult:
    """Result of a pricing calculation."""
    price_id: str
    base_amount: float
    currency: Currency
    components: List[PriceComponent]
    applied_rules: List[str]
    adjustments: Dict[str, float] = field(default_factory=dict)
    total_amount: float = 0.0
    breakdown: Dict[str, Any] = field(default_factory=dict)
    computed_at: float = field(default_factory=time.time)

    def __post_init__(self):
        self.total_amount = self.base_amount + sum(self.adjustments.values())

    def to_dict(self) -> Dict[str, Any]:
        return {
            "price_id": self.price_id,
            "base_amount": self.base_amount,
            "currency": self.currency.value,
            "components": [c.to_dict() for c in self.components],
            "applied_rules": self.applied_rules,
            "adjustments": self.adjustments,
            "total_amount": self.total_amount,
            "breakdown": self.breakdown,
            "computed_at": self.computed_at
        }


class PricingEngine:
    """Dynamic pricing engine with rule-based evaluation."""

    def __init__(self, registry: Optional[Dict] = None):
        self.rules: List[PricingRule] = []
        self.registry = registry or {}
        self._price_cache: Dict[str, PricingResult] = {}

    def add_rule(self, rule: PricingRule) -> None:
        """Add a pricing rule."""
        self.rules.append(rule)
        self.rules.sort(key=lambda r: -r.priority)  # Higher priority first
        self._price_cache.clear()

    def remove_rule(self, rule_id: str) -> bool:
        """Remove a pricing rule by ID."""
        for i, rule in enumerate(self.rules):
            if rule.rule_id == rule_id:
                self.rules.pop(i)
                self._price_cache.clear()
                return True
        return False

    def compute_price(
        self,
        product_id: str,
        context: Dict[str, Any],
        quantity: float = 1.0
    ) -> PricingResult:
        """Compute price for a product given context."""
        cache_key = self._cache_key(product_id, context, quantity)
        if cache_key in self._price_cache:
            return self._price_cache[cache_key]

        # Get base price from registry
        base_price = self._get_base_price(product_id)
        currency = self._get_currency(product_id)

        # Find matching rules
        matching_rules = [r for r in self.rules if r.matches(context)]
        applied_rules = []
        components = []
        adjustments = {}

        for rule in matching_rules:
            applied_rules.append(rule.rule_id)
            for component in rule.components:
                components.append(component)
                if component.model == PricingModel.PER_UNIT:
                    adjustments[f"{rule.rule_id}:{component.unit}"] = component.amount * quantity
                elif component.model == PricingModel.RECURRING:
                    adjustments[f"{rule.rule_id}:recurring"] = component.amount
                elif component.model == PricingModel.ONE_TIME:
                    adjustments[f"{rule.rule_id}:one_time"] = component.amount
                elif component.model == PricingModel.TIERED:
                    adjustments[f"{rule.rule_id}:tier"] = self._compute_tiered(component, quantity)
                elif component.model == PricingModel.VOLUME:
                    adjustments[f"{rule.rule_id}:volume"] = self._compute_volume(component, quantity)

        # Default: if no rules matched, use base as one-time
        if not applied_rules and base_price > 0:
            components.append(PriceComponent(
                model=PricingModel.ONE_TIME,
                amount=base_price,
                currency=currency
            ))
            adjustments["base"] = base_price

        result = PricingResult(
            price_id=self._generate_price_id(product_id, context),
            base_amount=base_price,
            currency=currency,
            components=components,
            applied_rules=applied_rules,
            adjustments=adjustments,
            breakdown={
                "product_id": product_id,
                "context": context,
                "quantity": quantity,
                "matching_rules_count": len(matching_rules)
            }
        )

        self._price_cache[cache_key] = result
        return result

    def _get_base_price(self, product_id: str) -> float:
        """Get base price from registry."""
        if "products" in self.registry and product_id in self.registry["products"]:
            return self.registry["products"][product_id].get("base_price", 0.0)
        return 0.0

    def _get_currency(self, product_id: str) -> Currency:
        """Get currency from registry."""
        if "products" in self.registry and product_id in self.registry["products"]:
            curr = self.registry["products"][product_id].get("currency", "USD")
            try:
                return Currency(curr)
            except ValueError:
                return Currency.USD
        return Currency.USD

    def _compute_tiered(self, component: PriceComponent, quantity: float) -> float:
        """Compute tiered pricing."""
        tiers = component.metadata.get("tiers", [])
        for tier in tiers:
            if tier["min_qty"] <= quantity <= tier.get("max_qty", float("inf")):
                return tier["price"] * quantity
        return component.amount * quantity

    def _compute_volume(self, component: PriceComponent, quantity: float) -> float:
        """Compute volume discount pricing."""
        discounts = component.metadata.get("volume_discounts", {})
        for threshold, discount in sorted(discounts.items()):
            if quantity >= threshold:
                return component.amount * quantity * (1 - discount)
        return component.amount * quantity

    def _cache_key(self, product_id: str, context: Dict[str, Any], quantity: float) -> str:
        """Generate cache key."""
        key_data = f"{product_id}:{json.dumps(context, sort_keys=True)}:{quantity}"
        return hashlib.sha256(key_data.encode()).hexdigest()[:16]

    def _generate_price_id(self, product_id: str, context: Dict[str, Any]) -> str:
        """Generate unique price ID."""
        key_data = f"{product_id}:{json.dumps(context, sort_keys=True)}:{time.time()}"
        return f"price_{hashlib.sha256(key_data.encode()).hexdigest()[:12]}"

    def get_applicable_rules(self, context: Dict[str, Any]) -> List[PricingRule]:
        """Get all rules that match the context."""
        return [r for r in self.rules if r.matches(context)]

    def export_rules(self) -> List[Dict[str, Any]]:
        """Export all rules as dictionaries."""
        return [r.to_dict() for r in self.rules]

    def load_from_registry(self, registry: Dict) -> None:
        """Load pricing rules from registry configuration."""
        self.registry = registry
        if "pricing_rules" in registry:
            for rule_data in registry["pricing_rules"]:
                components = [
                    PriceComponent(
                        model=PricingModel(c["model"]),
                        amount=c["amount"],
                        currency=Currency(c["currency"]),
                        unit=c.get("unit"),
                        metadata=c.get("metadata", {})
                    )
                    for c in rule_data["components"]
                ]
                rule = PricingRule(
                    rule_id=rule_data["rule_id"],
                    name=rule_data["name"],
                    conditions=rule_data["conditions"],
                    components=components,
                    priority=rule_data.get("priority", 0),
                    enabled=rule_data.get("enabled", True),
                    valid_from=rule_data.get("valid_from"),
                    valid_until=rule_data.get("valid_until")
                )
                self.add_rule(rule)


# Default pricing engine instance
_default_engine: Optional[PricingEngine] = None


def get_pricing_engine(registry: Optional[Dict] = None) -> PricingEngine:
    """Get or create the default pricing engine."""
    global _default_engine
    if _default_engine is None:
        _default_engine = PricingEngine(registry)
    elif registry:
        _default_engine.load_from_registry(registry)
    return _default_engine


def compute_price(
    product_id: str,
    context: Dict[str, Any],
    quantity: float = 1.0,
    registry: Optional[Dict] = None
) -> PricingResult:
    """Convenience function to compute price."""
    engine = get_pricing_engine(registry)
    return engine.compute_price(product_id, context, quantity)