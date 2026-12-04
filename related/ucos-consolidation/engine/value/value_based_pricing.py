"""
Value-Based Pricing Engine for UCOS Ω∞
Implements value-based pricing models tied to customer outcomes and value delivery.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Callable
from enum import Enum
import hashlib
import json
import time
from abc import ABC, abstractmethod
from .pricing import PricingEngine, PricingRule, PriceComponent, PricingModel, Currency, PricingResult


class ValueMetric(str, Enum):
    """Types of value metrics for value-based pricing."""
    REVENUE_INCREASE = "revenue_increase"
    COST_SAVINGS = "cost_savings"
    TIME_SAVINGS = "time_savings"
    EFFICIENCY_GAIN = "efficiency_gain"
    USER_GROWTH = "user_growth"
    CONVERSION_RATE = "conversion_rate"
    RETENTION_RATE = "retention_rate"
    CUSTOM_SATISFACTION = "customer_satisfaction"
    CUSTOM = "custom"


class ValueTier(str, Enum):
    """Value delivery tiers."""
    STARTER = "starter"
    PROFESSIONAL = "professional"
    ENTERPRISE = "enterprise"
    CUSTOM = "custom"


@dataclass
class ValueDriver:
    """A driver of value for the customer."""
    driver_id: str
    name: str
    metric: ValueMetric
    measurement_method: str  # How to measure this value
    weight: float = 1.0  # Relative importance
    baseline: Optional[float] = None
    target: Optional[float] = None
    unit: str = "units"
    metadata: Dict[str, Any] = field(default_factory=dict)

    def calculate_value_delivered(self, actual: float, baseline: float) -> float:
        """Calculate value delivered based on actual vs baseline."""
        if baseline == 0:
            return 0.0
        return ((actual - baseline) / baseline) * 100  # Percentage improvement

    def to_dict(self) -> Dict[str, Any]:
        return {
            "driver_id": self.driver_id,
            "name": self.name,
            "metric": self.metric.value,
            "measurement_method": self.measurement_method,
            "weight": self.weight,
            "baseline": self.baseline,
            "target": self.target,
            "unit": self.unit,
            "metadata": self.metadata
        }


@dataclass
class ValueProposition:
    """A value proposition linking product to customer outcomes."""
    proposition_id: str
    product_id: str
    name: str
    description: str
    value_drivers: List[ValueDriver]
    tier: ValueTier = ValueTier.PROFESSIONAL
    price_anchor: float = 0.0  # Reference price
    value_share: float = 0.1  # Percentage of value captured as price (10% default)
    min_price: float = 0.0
    max_price: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def calculate_value_based_price(self, measured_values: Dict[str, float]) -> float:
        """Calculate price based on measured value delivery."""
        total_value = 0.0
        total_weight = 0.0

        for driver in self.value_drivers:
            if driver.driver_id in measured_values:
                actual = measured_values[driver.driver_id]
                baseline = driver.baseline or 0
                if baseline > 0:
                    value_pct = driver.calculate_value_delivered(actual, baseline)
                    # Convert percentage to monetary value using price_anchor
                    driver_value = (value_pct / 100) * self.price_anchor * driver.weight
                    total_value += driver_value
                    total_weight += driver.weight

        if total_weight == 0:
            return self.price_anchor

        avg_value = total_value / total_weight
        price = avg_value * self.value_share

        # Apply bounds
        price = max(price, self.min_price)
        if self.max_price:
            price = min(price, self.max_price)

        return price

    def to_dict(self) -> Dict[str, Any]:
        return {
            "proposition_id": self.proposition_id,
            "product_id": self.product_id,
            "name": self.name,
            "description": self.description,
            "value_drivers": [d.to_dict() for d in self.value_drivers],
            "tier": self.tier.value,
            "price_anchor": self.price_anchor,
            "value_share": self.value_share,
            "min_price": self.min_price,
            "max_price": self.max_price,
            "metadata": self.metadata
        }


@dataclass
class ValueBasedPricingResult:
    """Result of value-based pricing calculation."""
    result_id: str
    proposition_id: str
    customer_id: str
    measured_values: Dict[str, float]
    calculated_price: float
    currency: Currency
    value_delivered: Dict[str, float]
    confidence_score: float  # 0-1 based on data quality
    calculated_at: float = field(default_factory=time.time)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "result_id": self.result_id,
            "proposition_id": self.proposition_id,
            "customer_id": self.customer_id,
            "measured_values": self.measured_values,
            "calculated_price": self.calculated_price,
            "currency": self.currency.value,
            "value_delivered": self.value_delivered,
            "confidence_score": self.confidence_score,
            "calculated_at": self.calculated_at,
            "metadata": self.metadata
        }


class ValueBasedPricingEngine:
    """Engine for value-based pricing calculations."""

    def __init__(self, pricing_engine: Optional[PricingEngine] = None):
        self.propositions: Dict[str, ValueProposition] = {}
        self.pricing_engine = pricing_engine or PricingEngine()
        self._results_cache: Dict[str, ValueBasedPricingResult] = {}

    def add_proposition(self, proposition: ValueProposition) -> None:
        """Add a value proposition."""
        self.propositions[proposition.proposition_id] = proposition
        self._results_cache.clear()

    def remove_proposition(self, proposition_id: str) -> bool:
        """Remove a value proposition."""
        if proposition_id in self.propositions:
            del self.propositions[proposition_id]
            self._results_cache.clear()
            return True
        return False

    def calculate_price(
        self,
        proposition_id: str,
        customer_id: str,
        measured_values: Dict[str, float],
        context: Optional[Dict[str, Any]] = None
    ) -> ValueBasedPricingResult:
        """Calculate value-based price for a customer."""
        if proposition_id not in self.propositions:
            raise ValueError(f"Proposition {proposition_id} not found")

        proposition = self.propositions[proposition_id]

        # Calculate value delivered for each driver
        value_delivered = {}
        for driver in proposition.value_drivers:
            if driver.driver_id in measured_values:
                actual = measured_values[driver.driver_id]
                baseline = driver.baseline or 0
                if baseline > 0:
                    value_delivered[driver.driver_id] = driver.calculate_value_delivered(actual, baseline)

        # Calculate price
        calculated_price = proposition.calculate_value_based_price(measured_values)

        # Calculate confidence score based on data completeness
        expected_drivers = {d.driver_id for d in proposition.value_drivers}
        provided_drivers = set(measured_values.keys())
        confidence = len(provided_drivers & expected_drivers) / len(expected_drivers) if expected_drivers else 0.5

        result = ValueBasedPricingResult(
            result_id=self._generate_result_id(proposition_id, customer_id),
            proposition_id=proposition_id,
            customer_id=customer_id,
            measured_values=measured_values,
            calculated_price=calculated_price,
            currency=Currency.USD,  # Default, could be from proposition
            value_delivered=value_delivered,
            confidence_score=confidence,
            metadata={
                "tier": proposition.tier.value,
                "value_share": proposition.value_share,
                "context": context or {}
            }
        )

        self._results_cache[result.result_id] = result
        return result

    def get_proposition(self, proposition_id: str) -> Optional[ValueProposition]:
        """Get a value proposition by ID."""
        return self.propositions.get(proposition_id)

    def list_propositions(self, product_id: Optional[str] = None) -> List[ValueProposition]:
        """List all propositions, optionally filtered by product."""
        props = list(self.propositions.values())
        if product_id:
            props = [p for p in props if p.product_id == product_id]
        return props

    def _generate_result_id(self, proposition_id: str, customer_id: str) -> str:
        """Generate unique result ID."""
        key_data = f"{proposition_id}:{customer_id}:{time.time()}"
        return f"vbp_{hashlib.sha256(key_data.encode()).hexdigest()[:12]}"

    def export_propositions(self) -> List[Dict[str, Any]]:
        """Export all propositions as dictionaries."""
        return [p.to_dict() for p in self.propositions.values()]

    def load_from_registry(self, registry: Dict) -> None:
        """Load value propositions from registry configuration."""
        if "value_propositions" in registry:
            for prop_data in registry["value_propositions"]:
                drivers = [
                    ValueDriver(
                        driver_id=d["driver_id"],
                        name=d["name"],
                        metric=ValueMetric(d["metric"]),
                        measurement_method=d["measurement_method"],
                        weight=d.get("weight", 1.0),
                        baseline=d.get("baseline"),
                        target=d.get("target"),
                        unit=d.get("unit", "units"),
                        metadata=d.get("metadata", {})
                    )
                    for d in prop_data["value_drivers"]
                ]
                proposition = ValueProposition(
                    proposition_id=prop_data["proposition_id"],
                    product_id=prop_data["product_id"],
                    name=prop_data["name"],
                    description=prop_data["description"],
                    value_drivers=drivers,
                    tier=ValueTier(prop_data.get("tier", "professional")),
                    price_anchor=prop_data.get("price_anchor", 0.0),
                    value_share=prop_data.get("value_share", 0.1),
                    min_price=prop_data.get("min_price", 0.0),
                    max_price=prop_data.get("max_price"),
                    metadata=prop_data.get("metadata", {})
                )
                self.add_proposition(proposition)


# Default engine instance
_default_vbp_engine: Optional[ValueBasedPricingEngine] = None


def get_value_based_pricing_engine(
    pricing_engine: Optional[PricingEngine] = None
) -> ValueBasedPricingEngine:
    """Get or create the default value-based pricing engine."""
    global _default_vbp_engine
    if _default_vbp_engine is None:
        _default_vbp_engine = ValueBasedPricingEngine(pricing_engine)
    return _default_vbp_engine


def calculate_value_price(
    proposition_id: str,
    customer_id: str,
    measured_values: Dict[str, float],
    context: Optional[Dict[str, Any]] = None
) -> ValueBasedPricingResult:
    """Convenience function to calculate value-based price."""
    engine = get_value_based_pricing_engine()
    return engine.calculate_price(proposition_id, customer_id, measured_values, context)