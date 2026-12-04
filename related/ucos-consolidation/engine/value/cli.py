#!/usr/bin/env python3
"""
Value Engine CLI for UCOS Ω∞
Provides command-line interface for pricing, value-based pricing, revenue models, metrics, and financial operations.
"""

import argparse
import json
import sys
import os
from typing import Dict, Any, List, Optional

# Add engine to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from engine.value.pricing import (
    PricingEngine, PricingRule, PriceComponent, PricingModel, Currency, PricingResult,
    get_pricing_engine, compute_price
)
from engine.value.value_based_pricing import (
    ValueBasedPricingEngine, ValueProposition, ValueDriver, ValueMetric, ValueTier,
    ValueBasedPricingResult, get_value_based_pricing_engine, calculate_value_price
)
from engine.value.revenue_models import (
    RevenueModelsEngine, RevenueModel, RevenueStream, RevenueModelType,
    BillingCycle, RevenueRecognitionMethod, get_revenue_models_engine,
    create_saas_subscription_model, create_marketplace_model, create_freemium_model
)
from engine.value.metrics import (
    ValueMetricsEngine, MetricDefinition, MetricValue, MetricSeries,
    MetricType, MetricFrequency, MetricDirection, get_value_metrics_engine
)
from engine.value.financial_operations import (
    FinancialOperationsEngine, Invoice, LineItem, Payment, RevenueSchedule,
    InvoiceStatus, PaymentStatus, RevenueRecognitionStatus, FinancialReport,
    get_financial_operations_engine
)


def main():
    parser = argparse.ArgumentParser(description="UCOS Ω∞ Value Engine CLI")
    subparsers = parser.add_subparsers(dest="command", help="Commands")

    # ===== PRICING COMMANDS =====
    pricing_parser = subparsers.add_parser("pricing", help="Pricing engine commands")
    pricing_sub = pricing_parser.add_subparsers(dest="pricing_command")

    # pricing compute
    compute_parser = pricing_sub.add_parser("compute", help="Compute price for product")
    compute_parser.add_argument("--product-id", required=True)
    compute_parser.add_argument("--context", type=json.loads, default="{}")
    compute_parser.add_argument("--quantity", type=float, default=1.0)
    compute_parser.add_argument("--registry", type=json.loads, default="{}")

    # pricing rules
    rules_parser = pricing_sub.add_parser("rules", help="Get applicable rules")
    rules_parser.add_argument("--context", type=json.loads, default="{}")

    # pricing rule add
    rule_add_parser = pricing_sub.add_parser("rule", help="Rule management")
    rule_add_sub = rule_add_parser.add_subparsers(dest="rule_action")
    rule_add_sub.add_parser("add", help="Add rule").add_argument("--rule", type=json.loads, required=True)
    rule_add_sub.add_parser("remove", help="Remove rule").add_argument("--rule-id", required=True)

    # pricing load
    load_parser = pricing_sub.add_parser("load", help="Load from registry")
    load_parser.add_argument("--registry", type=json.loads, default="{}")

    # pricing export
    pricing_sub.add_parser("export", help="Export all rules")

    # ===== VALUE-BASED PRICING COMMANDS =====
    value_parser = subparsers.add_parser("value", help="Value-based pricing commands")
    value_sub = value_parser.add_subparsers(dest="value_command")

    # value compute
    vcompute_parser = value_sub.add_parser("compute", help="Compute value-based price")
    vcompute_parser.add_argument("--proposition-id", required=True)
    vcompute_parser.add_argument("--customer-id", required=True)
    vcompute_parser.add_argument("--measured-values", type=json.loads, required=True)
    vcompute_parser.add_argument("--context", type=json.loads, default="{}")

    # value proposition
    vprop_parser = value_sub.add_parser("proposition", help="Proposition management")
    vprop_sub = vprop_parser.add_subparsers(dest="vprop_action")
    vprop_sub.add_parser("add", help="Add proposition").add_argument("--proposition", type=json.loads, required=True)
    vprop_sub.add_parser("get", help="Get proposition").add_argument("--proposition-id", required=True)
    vprop_sub.add_parser("list", help="List propositions").add_argument("--product-id")

    # ===== REVENUE MODELS COMMANDS =====
    revenue_parser = subparsers.add_parser("revenue", help="Revenue models commands")
    revenue_sub = revenue_parser.add_subparsers(dest="revenue_command")

    revenue_sub.add_parser("model", help="Model management").add_subparsers(dest="model_action")
    # model create
    model_create = revenue_sub.choices["model"]._subparsers.choices["create"] = argparse.ArgumentParser(add_help=False)
    model_create.add_argument("--model", type=json.loads, required=True)
    # model get
    revenue_sub.choices["model"]._subparsers.choices["get"] = argparse.ArgumentParser(add_help=False)
    revenue_sub.choices["model"]._subparsers.choices["get"].add_argument("--model-id", required=True)
    # model compare
    model_compare = revenue_sub.choices["model"]._subparsers.choices["compare"] = argparse.ArgumentParser(add_help=False)
    model_compare.add_argument("--model-ids", type=json.loads, required=True)

    revenue_sub.add_parser("forecast", help="Forecast revenue").add_argument("--months", type=int, default=12)

    # ===== METRICS COMMANDS =====
    metrics_parser = subparsers.add_parser("metrics", help="Value metrics commands")
    metrics_sub = metrics_parser.add_subparsers(dest="metrics_command")

    metrics_sub.add_parser("record", help="Record metric").add_argument("--metric-id", required=True).add_argument("--value", type=float, required=True).add_argument("--dimensions", type=json.loads, default="{}")
    metrics_sub.add_parser("evaluate", help="Evaluate metric").add_argument("--metric-id", required=True)
    metrics_sub.add_parser("dashboard", help="Get dashboard").add_argument("--dashboard-id", required=True)

    # ===== FINANCIAL OPERATIONS COMMANDS =====
    finance_parser = subparsers.add_parser("finance", help="Financial operations commands")
    finance_sub = finance_parser.add_subparsers(dest="finance_command")

    # invoice
    invoice_parser = finance_sub.add_parser("invoice", help="Invoice management")
    invoice_sub = invoice_parser.add_subparsers(dest="invoice_action")
    invoice_sub.add_parser("create", help="Create invoice").add_argument("--invoice", type=json.loads, required=True)

    # payment
    payment_parser = finance_sub.add_parser("payment", help="Payment management")
    payment_sub = payment_parser.add_subparsers(dest="payment_action")
    payment_sub.add_parser("process", help="Process payment").add_argument("--payment-id", required=True).add_argument("--transaction-id", default="")

    # report
    report_parser = finance_sub.add_parser("report", help="Report generation")
    report_sub = report_parser.add_subparsers(dest="report_action")
    report_sub.add_parser("generate", help="Generate report").add_argument("--name", required=True).add_argument("--period-start", type=float, required=True).add_argument("--period-end", type=float, required=True)

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        return 1

    try:
        result = execute_command(args)
        print(json.dumps(result))
        return 0
    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stderr)
        return 1


def execute_command(args) -> Dict[str, Any]:
    """Execute the parsed command."""

    # --- PRICING ---
    if args.command == "pricing":
        engine = get_pricing_engine()

        if args.pricing_command == "compute":
            registry = args.registry if args.registry else None
            if registry:
                engine.load_from_registry(registry)
            result = engine.compute_price(args.product_id, args.context, args.quantity)
            return result.to_dict()

        elif args.pricing_command == "rules":
            rules = engine.get_applicable_rules(args.context)
            return {"rules": [r.to_dict() for r in rules]}

        elif args.pricing_command == "rule":
            if args.rule_action == "add":
                rule_data = args.rule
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
                engine.add_rule(rule)
                return {"success": True, "rule_id": rule.rule_id}

            elif args.rule_action == "remove":
                success = engine.remove_rule(args.rule_id)
                return {"success": success}

        elif args.pricing_command == "load":
            engine.load_from_registry(args.registry)
            return {"success": True, "rules_loaded": len(engine.rules)}

        elif args.pricing_command == "export":
            return {"rules": engine.export_rules()}

    # --- VALUE-BASED PRICING ---
    elif args.command == "value":
        engine = get_value_based_pricing_engine()

        if args.value_command == "compute":
            result = engine.calculate_price(
                args.proposition_id,
                args.customer_id,
                args.measured_values,
                args.context
            )
            return result.to_dict()

        elif args.value_command == "proposition":
            if args.vprop_action == "add":
                prop_data = args.proposition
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
                engine.add_proposition(proposition)
                return {"success": True, "proposition_id": proposition.proposition_id}

            elif args.vprop_action == "get":
                prop = engine.get_proposition(args.proposition_id)
                return prop.to_dict() if prop else {"error": "Not found"}

            elif args.vprop_action == "list":
                props = engine.list_propositions(args.product_id)
                return {"propositions": [p.to_dict() for p in props]}

    # --- REVENUE MODELS ---
    elif args.command == "revenue":
        engine = get_revenue_models_engine()

        if args.revenue_command == "model":
            if args.model_action == "create":
                model_data = args.model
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
                engine.add_model(model)
                return {"success": True, "model_id": model.model_id}

            elif args.model_action == "get":
                model = engine.get_model(args.model_id)
                return model.to_dict() if model else {"error": "Not found"}

            elif args.model_action == "compare":
                return engine.compare_models(args.model_ids)

        elif args.revenue_command == "forecast":
            return engine.forecast_consolidated(args.months)

    # --- METRICS ---
    elif args.command == "metrics":
        engine = get_value_metrics_engine()

        if args.metrics_command == "record":
            mv = engine.record_value(args.metric_id, args.value, dimensions=args.dimensions)
            return mv.to_dict()

        elif args.metrics_command == "evaluate":
            result = engine.evaluate_metric(args.metric_id)
            return result or {"error": "Metric not found or no data"}

        elif args.metrics_command == "dashboard":
            return engine.get_dashboard(args.dashboard_id)

    # --- FINANCIAL OPERATIONS ---
    elif args.command == "finance":
        engine = get_financial_operations_engine()

        if args.finance_command == "invoice":
            if args.invoice_action == "create":
                inv_data = args.invoice
                line_items = [
                    LineItem(
                        item_id=li["item_id"],
                        description=li["description"],
                        quantity=li["quantity"],
                        unit_price=li["unit_price"],
                        currency=Currency(li.get("currency", "USD")),
                        tax_rate=li.get("tax_rate", 0.0),
                        discount=li.get("discount", 0.0),
                        metadata=li.get("metadata", {})
                    )
                    for li in inv_data["line_items"]
                ]
                invoice = engine.create_invoice(
                    customer_id=inv_data["customer_id"],
                    line_items=line_items,
                    due_date=inv_data.get("due_date"),
                    currency=Currency(inv_data.get("currency", "USD")),
                    notes=inv_data.get("notes", "")
                )
                return invoice.to_dict()

        elif args.finance_command == "payment":
            if args.payment_action == "process":
                success = engine.process_payment(args.payment_id, args.transaction_id)
                payment = engine.get_payment(args.payment_id)
                return {"success": success, "payment": payment.to_dict() if payment else None}

        elif args.finance_command == "report":
            if args.report_action == "generate":
                report = engine.generate_financial_report(
                    args.name,
                    args.period_start,
                    args.period_end
                )
                return report.to_dict()

    return {"error": f"Unknown command: {args.command} {getattr(args, 'subcommand', '')}"}


if __name__ == "__main__":
    sys.exit(main())