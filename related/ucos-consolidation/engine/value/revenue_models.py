"""
Revenue Models Engine for UCOS Ω∞
Implements various revenue models: subscription, marketplace, freemium, advertising, etc.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any
from enum import Enum
import hashlib
import json
import time
from abc import ABC, abstractmethod
from .pricing import PricingEngine, PriceComponent, PricingModel, Currency


class RevenueModelType(str, Enum):
    """Types of revenue models."""
    SUBSCRIPTION = "subscription"
    MARKETPLACE = "marketplace"
    FREEMIUM = "freemium"
    ADVERTISING = "advertising"
    AFFILIATE = "affiliate"
    LICENSING = "licensing"
    USAGE_BASED = "usage_based"
    TRANSACTION_FEE = "transaction_fee"
    DATA_MONETIZATION = "data_monetization"
    WHITE_LABEL = "white_label"
    PROFESSIONAL_SERVICES = "professional_services"
    HYBRID = "hybrid"


class BillingCycle(str, Enum):
    """Billing cycle options."""
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANNUAL = "annual"
    PER_USE = "per_use"
    CUSTOM = "custom"


class RevenueRecognitionMethod(str, Enum):
    """Revenue recognition methods (ASC 606 / IFRS 15)."""
    POINT_IN_TIME = "point_in_time"
    OVER_TIME = "over_time"
    MILESTONE = "milestone"
    PERCENTAGE_OF_COMPLETION = "percentage_of_completion"


@dataclass
class RevenueStream:
    """A single revenue stream within a model."""
    stream_id: str
    name: str
    model_type: RevenueModelType
    pricing_components: List[PriceComponent]
    billing_cycle: BillingCycle = BillingCycle.MONTHLY
    recognition_method: RevenueRecognitionMethod = RevenueRecognitionMethod.OVER_TIME
    forecast_growth_rate: float = 0.0  # Monthly growth rate
    seasonality: Dict[int, float] = field(default_factory=dict)  # Month -> multiplier
    metadata: Dict[str, Any] = field(default_factory=dict)

    def forecast_revenue(self, base_amount: float, months: int) -> List[float]:
        """Forecast revenue for given months."""
        forecast = []
        for month in range(1, months + 1):
            seasonal = self.seasonality.get(month, 1.0)
            growth = (1 + self.forecast_growth_rate) ** month
            forecast.append(base_amount * seasonal * growth)
        return forecast

    def to_dict(self) -> Dict[str, Any]:
        return {
            "stream_id": self.stream_id,
            "name": self.name,
            "model_type": self.model_type.value,
            "pricing_components": [c.to_dict() for c in self.pricing_components],
            "billing_cycle": self.billing_cycle.value,
            "recognition_method": self.recognition_method.value,
            "forecast_growth_rate": self.forecast_growth_rate,
            "seasonality": self.seasonality,
            "metadata": self.metadata
        }


@dataclass
class RevenueModel:
    """A complete revenue model configuration."""
    model_id: str
    name: str
    description: str
    model_type: RevenueModelType
    streams: List[RevenueStream]
    target_market: str = ""
    value_proposition: str = ""
    unit_economics: Dict[str, float] = field(default_factory=dict)  # CAC, LTV, etc.
    metadata: Dict[str, Any] = field(default_factory=dict)

    def total_mrr(self) -> float:
        """Calculate total Monthly Recurring Revenue."""
        mrr = 0.0
        for stream in self.streams:
            if stream.billing_cycle == BillingCycle.MONTHLY:
                for comp in stream.pricing_components:
                    if comp.model in (PricingModel.RECURRING, PricingModel.SUBSCRIPTION):
                        mrr += comp.amount
            elif stream.billing_cycle == BillingCycle.ANNUAL:
                for comp in stream.pricing_components:
                    if comp.model in (PricingModel.RECURRING, PricingModel.SUBSCRIPTION):
                        mrr += comp.amount / 12
        return mrr

    def total_arr(self) -> float:
        """Calculate total Annual Recurring Revenue."""
        return self.total_mrr() * 12

    def ltv_cac_ratio(self) -> Optional[float]:
        """Calculate LTV:CAC ratio if both are available."""
        ltv = self.unit_economics.get("ltv")
        cac = self.unit_economics.get("cac")
        if ltv and cac and cac > 0:
            return ltv / cac
        return None

    def payback_period_months(self) -> Optional[float]:
        """Calculate payback period in months."""
        cac = self.unit_economics.get("cac")
        mrr_per_customer = self.unit_economics.get("mrr_per_customer")
        gross_margin = self.unit_economics.get("gross_margin", 1.0)
        if cac and mrr_per_customer and mrr_per_customer > 0:
            return cac / (mrr_per_customer * gross_margin)
        return None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "model_id": self.model_id,
            "name": self.name,
            "description": self.description,
            "model_type": self.model_type.value,
            "streams": [s.to_dict() for s in self.streams],
            "target_market": self.target_market,
            "value_proposition": self.value_proposition,
            "unit_economics": self.unit_economics,
            "metadata": self.metadata,
            "computed": {
                "mrr": self.total_mrr(),
                "arr": self.total_arr(),
                "ltv_cac_ratio": self.ltv_cac_ratio(),
                "payback_period_months": self.payback_period_months()
            }
        }


class RevenueModelsEngine:
    """Engine for managing and analyzing revenue models."""

    def __init__(self):
        self.models: Dict[str, RevenueModel] = {}

    def add_model(self, model: RevenueModel) -> None:
        """Add a revenue model."""
        self.models[model.model_id] = model

    def remove_model(self, model_id: str) -> bool:
        """Remove a revenue model."""
        if model_id in self.models:
            del self.models[model_id]
            return True
        return False

    def get_model(self, model_id: str) -> Optional[RevenueModel]:
        """Get a revenue model by ID."""
        return self.models.get(model_id)

    def list_models(self, model_type: Optional[RevenueModelType] = None) -> List[RevenueModel]:
        """List all models, optionally filtered by type."""
        models = list(self.models.values())
        if model_type:
            models = [m for m in models if m.model_type == model_type]
        return models

    def compare_models(self, model_ids: List[str]) -> Dict[str, Any]:
        """Compare multiple revenue models."""
        comparison = {}
        for mid in model_ids:
            if mid in self.models:
                model = self.models[mid]
                comparison[mid] = {
                    "name": model.name,
                    "type": model.model_type.value,
                    "mrr": model.total_mrr(),
                    "arr": model.total_arr(),
                    "streams": len(model.streams),
                    "ltv_cac": model.ltv_cac_ratio(),
                    "payback_months": model.payback_period_months(),
                    "unit_economics": model.unit_economics
                }
        return comparison

    def forecast_consolidated(self, months: int = 12) -> Dict[str, List[float]]:
        """Forecast consolidated revenue across all models."""
        consolidated = {}
        for model in self.models.values():
            for stream in model.streams:
                base = sum(c.amount for c in stream.pricing_components if c.model == PricingModel.RECURRING)
                if base > 0:
                    forecast = stream.forecast_revenue(base, months)
                    if stream.stream_id not in consolidated:
                        consolidated[stream.stream_id] = [0.0] * months
                    for i, val in enumerate(forecast):
                        consolidated[stream.stream_id][i] += val
        return consolidated

    def export_models(self) -> List[Dict[str, Any]]:
        """Export all models as dictionaries."""
        return [m.to_dict() for m in self.models.values()]

    def load_from_registry(self, registry: Dict) -> None:
        """Load revenue models from registry configuration."""
        if "revenue_models" in registry:
            for model_data in registry["revenue_models"]:
                streams = [
                    RevenueStream(
                        stream_id=s["stream_id"],
                        name=s["name"],
                        model_type=RevenueModelType(s["model_type"]),
                        pricing_components=[
                            PriceComponent(
                                model=PricingModel(c["model"]),
                                amount=c["amount"],
                                currency=Currency(c["currency"]),
                                unit=c.get("unit"),
                                metadata=c.get("metadata", {})
                            )
                            for c in s["pricing_components"]
                        ],
                        billing_cycle=BillingCycle(s.get("billing_cycle", "monthly")),
                        recognition_method=RevenueRecognitionMethod(s.get("recognition_method", "over_time")),
                        forecast_growth_rate=s.get("forecast_growth_rate", 0.0),
                        seasonality=s.get("seasonality", {}),
                        metadata=s.get("metadata", {})
                    )
                    for s in model_data["streams"]
                ]
                model = RevenueModel(
                    model_id=model_data["model_id"],
                    name=model_data["name"],
                    description=model_data["description"],
                    model_type=RevenueModelType(model_data["model_type"]),
                    streams=streams,
                    target_market=model_data.get("target_market", ""),
                    value_proposition=model_data.get("value_proposition", ""),
                    unit_economics=model_data.get("unit_economics", {}),
                    metadata=model_data.get("metadata", {})
                )
                self.add_model(model)


# Pre-built revenue model templates
def create_saas_subscription_model(
    model_id: str,
    name: str,
    base_price: float,
    currency: Currency = Currency.USD,
    tiers: Optional[List[Dict]] = None
) -> RevenueModel:
    """Create a standard SaaS subscription model."""
    tiers = tiers or [
        {"name": "Starter", "price": base_price, "features": ["basic"]},
        {"name": "Professional", "price": base_price * 3, "features": ["basic", "advanced"]},
        {"name": "Enterprise", "price": base_price * 10, "features": ["basic", "advanced", "premium", "support"]}
    ]

    streams = []
    for i, tier in enumerate(tiers):
        stream = RevenueStream(
            stream_id=f"{model_id}_stream_{i}",
            name=f"{name} - {tier['name']}",
            model_type=RevenueModelType.SUBSCRIPTION,
            pricing_components=[
                PriceComponent(
                    model=PricingModel.RECURRING,
                    amount=tier["price"],
                    currency=currency,
                    unit="month",
                    metadata={"tier": tier["name"], "features": tier["features"]}
                )
            ],
            billing_cycle=BillingCycle.MONTHLY,
            recognition_method=RevenueRecognitionMethod.OVER_TIME
        )
        streams.append(stream)

    return RevenueModel(
        model_id=model_id,
        name=name,
        description=f"SaaS subscription model with {len(tiers)} tiers",
        model_type=RevenueModelType.SUBSCRIPTION,
        streams=streams,
        target_market="B2B SaaS",
        value_proposition="Software access with continuous updates and support"
    )


def create_marketplace_model(
    model_id: str,
    name: str,
    commission_rate: float = 0.15,
    currency: Currency = Currency.USD,
    listing_fee: float = 0.0
) -> RevenueModel:
    """Create a marketplace transaction fee model."""
    streams = [
        RevenueStream(
            stream_id=f"{model_id}_commission",
            name=f"{name} - Commission",
            model_type=RevenueModelType.MARKETPLACE,
            pricing_components=[
                PriceComponent(
                    model=PricingModel.PER_UNIT,
                    amount=commission_rate,
                    currency=currency,
                    unit="transaction",
                    metadata={"type": "commission", "rate": commission_rate}
                )
            ],
            billing_cycle=BillingCycle.PER_USE,
            recognition_method=RevenueRecognitionMethod.POINT_IN_TIME
        )
    ]

    if listing_fee > 0:
        streams.append(RevenueStream(
            stream_id=f"{model_id}_listing",
            name=f"{name} - Listing Fee",
            model_type=RevenueModelType.MARKETPLACE,
            pricing_components=[
                PriceComponent(
                    model=PricingModel.ONE_TIME,
                    amount=listing_fee,
                    currency=currency,
                    unit="listing",
                    metadata={"type": "listing_fee"}
                )
            ],
            billing_cycle=BillingCycle.PER_USE,
            recognition_method=RevenueRecognitionMethod.POINT_IN_TIME
        ))

    return RevenueModel(
        model_id=model_id,
        name=name,
        description=f"Marketplace model with {commission_rate*100}% commission",
        model_type=RevenueModelType.MARKETPLACE,
        streams=streams,
        target_market="Two-sided marketplace",
        value_proposition="Connect buyers and sellers, take commission on transactions"
    )


def create_freemium_model(
    model_id: str,
    name: str,
    premium_price: float,
    currency: Currency = Currency.USD,
    free_features: Optional[List[str]] = None,
    premium_features: Optional[List[str]] = None
) -> RevenueModel:
    """Create a freemium model."""
    free_features = free_features or ["basic"]
    premium_features = premium_features or ["advanced", "priority_support", "analytics"]

    streams = [
        RevenueStream(
            stream_id=f"{model_id}_free",
            name=f"{name} - Free Tier",
            model_type=RevenueModelType.FREEMIUM,
            pricing_components=[
                PriceComponent(
                    model=PricingModel.FREE,
                    amount=0.0,
                    currency=currency,
                    unit="month",
                    metadata={"features": free_features}
                )
            ],
            billing_cycle=BillingCycle.MONTHLY,
            recognition_method=RevenueRecognitionMethod.OVER_TIME
        ),
        RevenueStream(
            stream_id=f"{model_id}_premium",
            name=f"{name} - Premium",
            model_type=RevenueModelType.FREEMIUM,
            pricing_components=[
                PriceComponent(
                    model=PricingModel.RECURRING,
                    amount=premium_price,
                    currency=currency,
                    unit="month",
                    metadata={"features": premium_features}
                )
            ],
            billing_cycle=BillingCycle.MONTHLY,
            recognition_method=RevenueRecognitionMethod.OVER_TIME
        )
    ]

    return RevenueModel(
        model_id=model_id,
        name=name,
        description=f"Freemium model with free and premium tiers",
        model_type=RevenueModelType.FREEMIUM,
        streams=streams,
        target_market="B2C/B2B with viral potential",
        value_proposition="Free access with premium upgrade for power users"
    )


# Default engine instance
_default_revenue_engine: Optional[RevenueModelsEngine] = None


def get_revenue_models_engine() -> RevenueModelsEngine:
    """Get or create the default revenue models engine."""
    global _default_revenue_engine
    if _default_revenue_engine is None:
        _default_revenue_engine = RevenueModelsEngine()
    return _default_revenue_engine