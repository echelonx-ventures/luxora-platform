"""
Value Metrics Engine for UCOS Ω∞
Implements value metrics tracking, KPIs, and business health indicators.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any, Callable
from enum import Enum
import hashlib
import json
import time
from collections import defaultdict
from abc import ABC, abstractmethod


class MetricType(str, Enum):
    """Types of value metrics."""
    FINANCIAL = "financial"
    OPERATIONAL = "operational"
    CUSTOMER = "customer"
    PRODUCT = "product"
    GROWTH = "growth"
    EFFICIENCY = "efficiency"
    QUALITY = "quality"


class MetricFrequency(str, Enum):
    """Metric collection frequency."""
    REAL_TIME = "real_time"
    HOURLY = "hourly"
    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANNUAL = "annual"


class MetricDirection(str, Enum):
    """Desired direction for the metric."""
    HIGHER_IS_BETTER = "higher_is_better"
    LOWER_IS_BETTER = "lower_is_better"
    TARGET_RANGE = "target_range"


@dataclass
class MetricDefinition:
    """Definition of a value metric."""
    metric_id: str
    name: str
    description: str
    metric_type: MetricType
    unit: str
    frequency: MetricFrequency
    direction: MetricDirection
    formula: str  # Human-readable formula
    computation: Optional[Callable] = None  # Actual computation function
    target_value: Optional[float] = None
    target_min: Optional[float] = None
    target_max: Optional[float] = None
    warning_threshold: Optional[float] = None
    critical_threshold: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def evaluate(self, value: float) -> Dict[str, Any]:
        """Evaluate metric value against thresholds."""
        status = "healthy"
        if self.direction == MetricDirection.HIGHER_IS_BETTER:
            if self.critical_threshold and value <= self.critical_threshold:
                status = "critical"
            elif self.warning_threshold and value <= self.warning_threshold:
                status = "warning"
            elif self.target_value and value >= self.target_value:
                status = "target_met"
        elif self.direction == MetricDirection.LOWER_IS_BETTER:
            if self.critical_threshold and value >= self.critical_threshold:
                status = "critical"
            elif self.warning_threshold and value >= self.warning_threshold:
                status = "warning"
            elif self.target_value and value <= self.target_value:
                status = "target_met"
        elif self.direction == MetricDirection.TARGET_RANGE:
            if self.target_min is not None and self.target_max is not None:
                if value < self.target_min or value > self.target_max:
                    if self.critical_threshold and (value < self.target_min * 0.5 or value > self.target_max * 1.5):
                        status = "critical"
                    else:
                        status = "warning"
                else:
                    status = "target_met"

        return {
            "metric_id": self.metric_id,
            "value": value,
            "status": status,
            "target": self.target_value,
            "direction": self.direction.value
        }

    def to_dict(self) -> Dict[str, Any]:
        return {
            "metric_id": self.metric_id,
            "name": self.name,
            "description": self.description,
            "metric_type": self.metric_type.value,
            "unit": self.unit,
            "frequency": self.frequency.value,
            "direction": self.direction.value,
            "formula": self.formula,
            "target_value": self.target_value,
            "target_min": self.target_min,
            "target_max": self.target_max,
            "warning_threshold": self.warning_threshold,
            "critical_threshold": self.critical_threshold,
            "metadata": self.metadata
        }


@dataclass
class MetricValue:
    """A recorded metric value."""
    metric_id: str
    value: float
    timestamp: float
    dimensions: Dict[str, str] = field(default_factory=dict)  # e.g., {"region": "us-east", "product": "pro"}
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "metric_id": self.metric_id,
            "value": self.value,
            "timestamp": self.timestamp,
            "dimensions": self.dimensions,
            "metadata": self.metadata
        }


@dataclass
class MetricSeries:
    """Time series of metric values."""
    metric_id: str
    values: List[MetricValue] = field(default_factory=list)

    def add_value(self, value: MetricValue) -> None:
        self.values.append(value)
        self.values.sort(key=lambda v: v.timestamp)

    def latest(self) -> Optional[MetricValue]:
        return self.values[-1] if self.values else None

    def get_range(self, start: float, end: float) -> List[MetricValue]:
        return [v for v in self.values if start <= v.timestamp <= end]

    def aggregate(self, func: Callable[[List[float]], float], start: float, end: float) -> Optional[float]:
        vals = [v.value for v in self.get_range(start, end)]
        return func(vals) if vals else None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "metric_id": self.metric_id,
            "values": [v.to_dict() for v in self.values]
        }


class ValueMetricsEngine:
    """Engine for tracking and analyzing value metrics."""

    def __init__(self):
        self.definitions: Dict[str, MetricDefinition] = {}
        self.series: Dict[str, MetricSeries] = defaultdict(MetricSeries)
        self._dashboards: Dict[str, List[str]] = {}  # dashboard_id -> list of metric_ids

    def register_metric(self, definition: MetricDefinition) -> None:
        """Register a metric definition."""
        self.definitions[definition.metric_id] = definition
        if definition.metric_id not in self.series:
            self.series[definition.metric_id] = MetricSeries(definition.metric_id)

    def record_value(
        self,
        metric_id: str,
        value: float,
        timestamp: Optional[float] = None,
        dimensions: Optional[Dict[str, str]] = None,
        metadata: Optional[Dict[str, Any]] = None
    ) -> MetricValue:
        """Record a metric value."""
        if metric_id not in self.definitions:
            raise ValueError(f"Metric {metric_id} not registered")

        mv = MetricValue(
            metric_id=metric_id,
            value=value,
            timestamp=timestamp or time.time(),
            dimensions=dimensions or {},
            metadata=metadata or {}
        )
        self.series[metric_id].add_value(mv)
        return mv

    def get_metric(self, metric_id: str) -> Optional[MetricSeries]:
        """Get metric series by ID."""
        return self.series.get(metric_id)

    def evaluate_metric(self, metric_id: str) -> Optional[Dict[str, Any]]:
        """Evaluate latest metric value against thresholds."""
        series = self.series.get(metric_id)
        definition = self.definitions.get(metric_id)
        if not series or not definition:
            return None
        latest = series.latest()
        if not latest:
            return None
        return definition.evaluate(latest.value)

    def evaluate_all(self) -> Dict[str, Dict[str, Any]]:
        """Evaluate all metrics with recent values."""
        results = {}
        for metric_id, series in self.series.items():
            latest = series.latest()
            if latest:
                definition = self.definitions.get(metric_id)
                if definition:
                    results[metric_id] = definition.evaluate(latest.value)
        return results

    def create_dashboard(self, dashboard_id: str, metric_ids: List[str]) -> None:
        """Create a dashboard with selected metrics."""
        for mid in metric_ids:
            if mid not in self.definitions:
                raise ValueError(f"Metric {mid} not registered")
        self._dashboards[dashboard_id] = metric_ids

    def get_dashboard(self, dashboard_id: str) -> Dict[str, Any]:
        """Get dashboard data."""
        metric_ids = self._dashboards.get(dashboard_id, [])
        return {
            "dashboard_id": dashboard_id,
            "metrics": {
                mid: {
                    "definition": self.definitions[mid].to_dict() if mid in self.definitions else None,
                    "latest": self.series[mid].latest().to_dict() if self.series[mid].latest() else None,
                    "evaluation": self.evaluate_metric(mid)
                }
                for mid in metric_ids
            }
        }

    def list_dashboards(self) -> List[str]:
        return list(self._dashboards.keys())

    # Standard financial metrics
    def register_standard_financial_metrics(self) -> None:
        """Register standard financial metrics."""
        metrics = [
            MetricDefinition(
                metric_id="mrr",
                name="Monthly Recurring Revenue",
                description="Predictable revenue from subscriptions",
                metric_type=MetricType.FINANCIAL,
                unit="USD",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Sum of all active subscription MRR",
                target_value=100000,
                warning_threshold=50000,
                critical_threshold=10000
            ),
            MetricDefinition(
                metric_id="arr",
                name="Annual Recurring Revenue",
                description="Annualized recurring revenue",
                metric_type=MetricType.FINANCIAL,
                unit="USD",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="MRR * 12",
                target_value=1200000
            ),
            MetricDefinition(
                metric_id="ltv",
                name="Customer Lifetime Value",
                description="Average revenue per customer over lifetime",
                metric_type=MetricType.FINANCIAL,
                unit="USD",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="ARPU / Churn Rate",
                target_value=5000,
                warning_threshold=2000
            ),
            MetricDefinition(
                metric_id="cac",
                name="Customer Acquisition Cost",
                description="Cost to acquire a new customer",
                metric_type=MetricType.FINANCIAL,
                unit="USD",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.LOWER_IS_BETTER,
                formula="Total Sales & Marketing Spend / New Customers",
                target_value=500,
                warning_threshold=1000,
                critical_threshold=2000
            ),
            MetricDefinition(
                metric_id="ltv_cac_ratio",
                name="LTV:CAC Ratio",
                description="Ratio of lifetime value to acquisition cost",
                metric_type=MetricType.FINANCIAL,
                unit="ratio",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="LTV / CAC",
                target_value=3.0,
                warning_threshold=2.0,
                critical_threshold=1.0
            ),
            MetricDefinition(
                metric_id="churn_rate",
                name="Monthly Churn Rate",
                description="Percentage of customers lost per month",
                metric_type=MetricType.FINANCIAL,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.LOWER_IS_BETTER,
                formula="Churned Customers / Total Customers at Start",
                target_value=2.0,
                warning_threshold=5.0,
                critical_threshold=10.0
            ),
            MetricDefinition(
                metric_id="net_revenue_retention",
                name="Net Revenue Retention",
                description="Revenue retained from existing customers including expansion",
                metric_type=MetricType.FINANCIAL,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="(Starting MRR + Expansion - Contraction - Churn) / Starting MRR",
                target_value=110.0,
                warning_threshold=95.0,
                critical_threshold=85.0
            ),
            MetricDefinition(
                metric_id="gross_margin",
                name="Gross Margin",
                description="Revenue minus cost of goods sold",
                metric_type=MetricType.FINANCIAL,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="(Revenue - COGS) / Revenue",
                target_value=80.0,
                warning_threshold=60.0,
                critical_threshold=40.0
            ),
        ]
        for m in metrics:
            self.register_metric(m)

    # Standard customer metrics
    def register_standard_customer_metrics(self) -> None:
        """Register standard customer metrics."""
        metrics = [
            MetricDefinition(
                metric_id="nps",
                name="Net Promoter Score",
                description="Customer loyalty and satisfaction",
                metric_type=MetricType.CUSTOMER,
                unit="score",
                frequency=MetricFrequency.QUARTERLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="%Promoters - %Detractors",
                target_value=50,
                warning_threshold=30,
                critical_threshold=0
            ),
            MetricDefinition(
                metric_id="csat",
                name="Customer Satisfaction Score",
                description="Customer satisfaction with product/service",
                metric_type=MetricType.CUSTOMER,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Satisfied Responses / Total Responses",
                target_value=90,
                warning_threshold=75,
                critical_threshold=60
            ),
            MetricDefinition(
                metric_id="active_users_dau",
                name="Daily Active Users",
                description="Unique users active daily",
                metric_type=MetricType.CUSTOMER,
                unit="count",
                frequency=MetricFrequency.DAILY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Count of unique users with activity today",
                target_value=10000
            ),
            MetricDefinition(
                metric_id="active_users_mau",
                name="Monthly Active Users",
                description="Unique users active monthly",
                metric_type=MetricType.CUSTOMER,
                unit="count",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Count of unique users with activity this month",
                target_value=50000
            ),
            MetricDefinition(
                metric_id="activation_rate",
                name="User Activation Rate",
                description="Percentage of signups that become active",
                metric_type=MetricType.CUSTOMER,
                unit="%",
                frequency=MetricFrequency.WEEKLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Activated Users / Total Signups",
                target_value=40,
                warning_threshold=20,
                critical_threshold=10
            ),
        ]
        for m in metrics:
            self.register_metric(m)

    # Standard product metrics
    def register_standard_product_metrics(self) -> None:
        """Register standard product metrics."""
        metrics = [
            MetricDefinition(
                metric_id="feature_adoption",
                name="Feature Adoption Rate",
                description="Percentage of users adopting key features",
                metric_type=MetricType.PRODUCT,
                unit="%",
                frequency=MetricFrequency.WEEKLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Users Using Feature / Total Active Users",
                target_value=60,
                warning_threshold=30
            ),
            MetricDefinition(
                metric_id="api_latency_p99",
                name="API Latency P99",
                description="99th percentile API response time",
                metric_type=MetricType.PRODUCT,
                unit="ms",
                frequency=MetricFrequency.REAL_TIME,
                direction=MetricDirection.LOWER_IS_BETTER,
                formula="P99 of API response times",
                target_value=200,
                warning_threshold=500,
                critical_threshold=1000
            ),
            MetricDefinition(
                metric_id="error_rate",
                name="Error Rate",
                description="Percentage of requests resulting in errors",
                metric_type=MetricType.PRODUCT,
                unit="%",
                frequency=MetricFrequency.REAL_TIME,
                direction=MetricDirection.LOWER_IS_BETTER,
                formula="Error Requests / Total Requests",
                target_value=0.1,
                warning_threshold=1.0,
                critical_threshold=5.0
            ),
            MetricDefinition(
                metric_id="uptime",
                name="System Uptime",
                description="Percentage of time system is operational",
                metric_type=MetricType.PRODUCT,
                unit="%",
                frequency=MetricFrequency.REAL_TIME,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Uptime Minutes / Total Minutes",
                target_value=99.99,
                warning_threshold=99.9,
                critical_threshold=99.5
            ),
        ]
        for m in metrics:
            self.register_metric(m)

    # Standard growth metrics
    def register_standard_growth_metrics(self) -> None:
        """Register standard growth metrics."""
        metrics = [
            MetricDefinition(
                metric_id="revenue_growth_mom",
                name="Month-over-Month Revenue Growth",
                description="Monthly revenue growth rate",
                metric_type=MetricType.GROWTH,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="(Current Month Revenue - Previous Month Revenue) / Previous Month Revenue",
                target_value=15,
                warning_threshold=5,
                critical_threshold=0
            ),
            MetricDefinition(
                metric_id="customer_growth_mom",
                name="Month-over-Month Customer Growth",
                description="Monthly customer count growth rate",
                metric_type=MetricType.GROWTH,
                unit="%",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="(Current Customers - Previous Customers) / Previous Customers",
                target_value=10,
                warning_threshold=3
            ),
            MetricDefinition(
                metric_id="expansion_revenue",
                name="Expansion Revenue",
                description="Revenue from existing customer upgrades",
                metric_type=MetricType.GROWTH,
                unit="USD",
                frequency=MetricFrequency.MONTHLY,
                direction=MetricDirection.HIGHER_IS_BETTER,
                formula="Sum of upgrade revenue from existing customers",
                target_value=20000
            ),
        ]
        for m in metrics:
            self.register_metric(m)

    def register_all_standard_metrics(self) -> None:
        """Register all standard metric categories."""
        self.register_standard_financial_metrics()
        self.register_standard_customer_metrics()
        self.register_standard_product_metrics()
        self.register_standard_growth_metrics()

    def export_definitions(self) -> List[Dict[str, Any]]:
        """Export all metric definitions."""
        return [d.to_dict() for d in self.definitions.values()]

    def export_series(self, metric_id: Optional[str] = None) -> Dict[str, Any]:
        """Export metric series data."""
        if metric_id:
            series = self.series.get(metric_id)
            return {metric_id: series.to_dict()} if series else {}
        return {mid: s.to_dict() for mid, s in self.series.items()}


# Default engine instance
_default_metrics_engine: Optional[ValueMetricsEngine] = None


def get_value_metrics_engine() -> ValueMetricsEngine:
    """Get or create the default value metrics engine."""
    global _default_metrics_engine
    if _default_metrics_engine is None:
        _default_metrics_engine = ValueMetricsEngine()
        _default_metrics_engine.register_all_standard_metrics()
    return _default_metrics_engine