"""
Financial Operations Engine for UCOS Ω∞
Implements invoicing, payments, revenue recognition, and financial reporting.
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Any
from enum import Enum
import hashlib
import json
import time
from decimal import Decimal, ROUND_HALF_UP
from abc import ABC, abstractmethod
from .pricing import Currency


class InvoiceStatus(str, Enum):
    """Invoice status states."""
    DRAFT = "draft"
    SENT = "sent"
    VIEWED = "viewed"
    PARTIAL = "partial"
    PAID = "paid"
    OVERDUE = "overdue"
    CANCELLED = "cancelled"
    REFUNDED = "refunded"


class PaymentStatus(str, Enum):
    """Payment status states."""
    PENDING = "pending"
    PROCESSING = "processing"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    REFUNDED = "refunded"
    DISPUTED = "disputed"


class RevenueRecognitionStatus(str, Enum):
    """Revenue recognition status."""
    DEFERRED = "deferred"
    RECOGNIZED = "recognized"
    PARTIAL = "partial"


@dataclass
class LineItem:
    """Invoice line item."""
    item_id: str
    description: str
    quantity: float
    unit_price: float
    currency: Currency = Currency.USD
    tax_rate: float = 0.0
    discount: float = 0.0
    metadata: Dict[str, Any] = field(default_factory=dict)

    @property
    def line_total(self) -> float:
        return (self.unit_price * self.quantity) * (1 - self.discount)

    @property
    def tax_amount(self) -> float:
        return self.line_total * self.tax_rate

    @property
    def total_with_tax(self) -> float:
        return self.line_total + self.tax_amount

    def to_dict(self) -> Dict[str, Any]:
        return {
            "item_id": self.item_id,
            "description": self.description,
            "quantity": self.quantity,
            "unit_price": self.unit_price,
            "currency": self.currency.value,
            "tax_rate": self.tax_rate,
            "discount": self.discount,
            "line_total": self.line_total,
            "tax_amount": self.tax_amount,
            "total_with_tax": self.total_with_tax,
            "metadata": self.metadata
        }


@dataclass
class Invoice:
    """Invoice document."""
    invoice_id: str
    customer_id: str
    status: InvoiceStatus = InvoiceStatus.DRAFT
    issue_date: float = field(default_factory=time.time)
    due_date: Optional[float] = None
    line_items: List[LineItem] = field(default_factory=list)
    currency: Currency = Currency.USD
    subtotal: float = 0.0
    tax_total: float = 0.0
    discount_total: float = 0.0
    total: float = 0.0
    paid_amount: float = 0.0
    balance_due: float = 0.0
    notes: str = ""
    metadata: Dict[str, Any] = field(default_factory=dict)

    def __post_init__(self):
        self.recalculate()

    def recalculate(self) -> None:
        """Recalculate totals."""
        self.subtotal = sum(item.line_total for item in self.line_items)
        self.tax_total = sum(item.tax_amount for item in self.line_items)
        self.discount_total = sum(
            item.unit_price * item.quantity * item.discount
            for item in self.line_items
        )
        self.total = self.subtotal + self.tax_total
        self.balance_due = self.total - self.paid_amount

        # Update status based on balance
        if self.balance_due <= 0:
            if self.status not in (InvoiceStatus.CANCELLED, InvoiceStatus.REFUNDED):
                self.status = InvoiceStatus.PAID
        elif self.due_date and time.time() > self.due_date and self.status == InvoiceStatus.SENT:
            self.status = InvoiceStatus.OVERDUE

    def add_line_item(self, item: LineItem) -> None:
        self.line_items.append(item)
        self.recalculate()

    def remove_line_item(self, item_id: str) -> bool:
        for i, item in enumerate(self.line_items):
            if item.item_id == item_id:
                self.line_items.pop(i)
                self.recalculate()
                return True
        return False

    def apply_payment(self, amount: float) -> None:
        """Apply a payment to the invoice."""
        self.paid_amount += amount
        self.recalculate()

    def to_dict(self) -> Dict[str, Any]:
        return {
            "invoice_id": self.invoice_id,
            "customer_id": self.customer_id,
            "status": self.status.value,
            "issue_date": self.issue_date,
            "due_date": self.due_date,
            "line_items": [item.to_dict() for item in self.line_items],
            "currency": self.currency.value,
            "subtotal": self.subtotal,
            "tax_total": self.tax_total,
            "discount_total": self.discount_total,
            "total": self.total,
            "paid_amount": self.paid_amount,
            "balance_due": self.balance_due,
            "notes": self.notes,
            "metadata": self.metadata
        }


@dataclass
class Payment:
    """Payment record."""
    payment_id: str
    invoice_id: str
    customer_id: str
    amount: float
    currency: Currency = Currency.USD
    status: PaymentStatus = PaymentStatus.PENDING
    method: str = ""  # e.g., "stripe", "paypal", "bank_transfer"
    transaction_id: str = ""
    initiated_at: float = field(default_factory=time.time)
    completed_at: Optional[float] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def mark_succeeded(self, transaction_id: str = "") -> None:
        self.status = PaymentStatus.SUCCEEDED
        self.completed_at = time.time()
        if transaction_id:
            self.transaction_id = transaction_id

    def mark_failed(self, reason: str = "") -> None:
        self.status = PaymentStatus.FAILED
        self.completed_at = time.time()
        self.metadata["failure_reason"] = reason

    def to_dict(self) -> Dict[str, Any]:
        return {
            "payment_id": self.payment_id,
            "invoice_id": self.invoice_id,
            "customer_id": self.customer_id,
            "amount": self.amount,
            "currency": self.currency.value,
            "status": self.status.value,
            "method": self.method,
            "transaction_id": self.transaction_id,
            "initiated_at": self.initiated_at,
            "completed_at": self.completed_at,
            "metadata": self.metadata
        }


@dataclass
class RevenueSchedule:
    """Revenue recognition schedule for an invoice/line item."""
    schedule_id: str
    invoice_id: str
    line_item_id: str
    total_amount: float
    recognized_amount: float = 0.0
    deferred_amount: float = 0.0
    start_date: float = field(default_factory=time.time)
    end_date: Optional[float] = None
    recognition_method: str = "straight_line"  # straight_line, milestone, percentage
    status: RevenueRecognitionStatus = RevenueRecognitionStatus.DEFERRED
    periods: List[Dict[str, Any]] = field(default_factory=list)  # Period recognitions
    metadata: Dict[str, Any] = field(default_factory=dict)

    def recognize_revenue(self, amount: float, period: str, date: Optional[float] = None) -> None:
        """Recognize revenue for a period."""
        self.recognized_amount += amount
        self.deferred_amount = self.total_amount - self.recognized_amount
        self.periods.append({
            "period": period,
            "amount": amount,
            "date": date or time.time(),
            "cumulative_recognized": self.recognized_amount
        })
        if self.deferred_amount <= 0:
            self.status = RevenueRecognitionStatus.RECOGNIZED
        else:
            self.status = RevenueRecognitionStatus.PARTIAL

    def generate_straight_line_schedule(self, months: int) -> List[Dict[str, Any]]:
        """Generate straight-line recognition schedule."""
        if months <= 0:
            return []
        monthly = self.total_amount / months
        schedule = []
        for i in range(months):
            period_start = self.start_date + (i * 30 * 24 * 3600)  # Approximate months
            schedule.append({
                "period": f"month_{i+1}",
                "amount": monthly,
                "start_date": period_start,
                "end_date": period_start + (30 * 24 * 3600)
            })
        self.periods = schedule
        return schedule

    def to_dict(self) -> Dict[str, Any]:
        return {
            "schedule_id": self.schedule_id,
            "invoice_id": self.invoice_id,
            "line_item_id": self.line_item_id,
            "total_amount": self.total_amount,
            "recognized_amount": self.recognized_amount,
            "deferred_amount": self.deferred_amount,
            "start_date": self.start_date,
            "end_date": self.end_date,
            "recognition_method": self.recognition_method,
            "status": self.status.value,
            "periods": self.periods,
            "metadata": self.metadata
        }


@dataclass
class FinancialReport:
    """Financial report for a period."""
    report_id: str
    name: str
    period_start: float
    period_end: float
    generated_at: float = field(default_factory=time.time)
    metrics: Dict[str, float] = field(default_factory=dict)
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "report_id": self.report_id,
            "name": self.name,
            "period_start": self.period_start,
            "period_end": self.period_end,
            "generated_at": self.generated_at,
            "metrics": self.metrics,
            "metadata": self.metadata
        }


class FinancialOperationsEngine:
    """Engine for financial operations: invoicing, payments, revenue recognition."""

    def __init__(self):
        self.invoices: Dict[str, Invoice] = {}
        self.payments: Dict[str, Payment] = {}
        self.revenue_schedules: Dict[str, RevenueSchedule] = {}
        self.reports: Dict[str, FinancialReport] = {}
        self._invoice_counter = 0
        self._payment_counter = 0

    # Invoice operations
    def create_invoice(
        self,
        customer_id: str,
        line_items: List[LineItem],
        due_date: Optional[float] = None,
        currency: Currency = Currency.USD,
        notes: str = ""
    ) -> Invoice:
        """Create a new invoice."""
        self._invoice_counter += 1
        invoice_id = f"INV-{time.strftime('%Y%m')}-{self._invoice_counter:06d}"

        invoice = Invoice(
            invoice_id=invoice_id,
            customer_id=customer_id,
            due_date=due_date,
            line_items=line_items,
            currency=currency,
            notes=notes
        )
        self.invoices[invoice_id] = invoice
        return invoice

    def get_invoice(self, invoice_id: str) -> Optional[Invoice]:
        return self.invoices.get(invoice_id)

    def list_invoices(
        self,
        customer_id: Optional[str] = None,
        status: Optional[InvoiceStatus] = None
    ) -> List[Invoice]:
        invoices = list(self.invoices.values())
        if customer_id:
            invoices = [i for i in invoices if i.customer_id == customer_id]
        if status:
            invoices = [i for i in invoices if i.status == status]
        return sorted(invoices, key=lambda i: i.issue_date, reverse=True)

    def send_invoice(self, invoice_id: str) -> bool:
        """Mark invoice as sent."""
        invoice = self.invoices.get(invoice_id)
        if invoice and invoice.status == InvoiceStatus.DRAFT:
            invoice.status = InvoiceStatus.SENT
            return True
        return False

    def cancel_invoice(self, invoice_id: str) -> bool:
        """Cancel an invoice."""
        invoice = self.invoices.get(invoice_id)
        if invoice and invoice.status in (InvoiceStatus.DRAFT, InvoiceStatus.SENT):
            invoice.status = InvoiceStatus.CANCELLED
            return True
        return False

    # Payment operations
    def create_payment(
        self,
        invoice_id: str,
        customer_id: str,
        amount: float,
        method: str,
        currency: Currency = Currency.USD
    ) -> Payment:
        """Create a new payment."""
        self._payment_counter += 1
        payment_id = f"PAY-{time.strftime('%Y%m')}-{self._payment_counter:06d}"

        payment = Payment(
            payment_id=payment_id,
            invoice_id=invoice_id,
            customer_id=customer_id,
            amount=amount,
            currency=currency,
            method=method
        )
        self.payments[payment_id] = payment
        return payment

    def process_payment(self, payment_id: str, transaction_id: str = "") -> bool:
        """Process a payment (mark as succeeded)."""
        payment = self.payments.get(payment_id)
        if not payment or payment.status != PaymentStatus.PENDING:
            return False

        payment.mark_succeeded(transaction_id)
        invoice = self.invoices.get(payment.invoice_id)
        if invoice:
            invoice.apply_payment(payment.amount)
        return True

    def fail_payment(self, payment_id: str, reason: str) -> bool:
        """Mark payment as failed."""
        payment = self.payments.get(payment_id)
        if not payment or payment.status != PaymentStatus.PENDING:
            return False

        payment.mark_failed(reason)
        return True

    def get_payment(self, payment_id: str) -> Optional[Payment]:
        return self.payments.get(payment_id)

    def list_payments(
        self,
        invoice_id: Optional[str] = None,
        customer_id: Optional[str] = None,
        status: Optional[PaymentStatus] = None
    ) -> List[Payment]:
        payments = list(self.payments.values())
        if invoice_id:
            payments = [p for p in payments if p.invoice_id == invoice_id]
        if customer_id:
            payments = [p for p in payments if p.customer_id == customer_id]
        if status:
            payments = [p for p in payments if p.status == status]
        return sorted(payments, key=lambda p: p.initiated_at, reverse=True)

    # Revenue recognition
    def create_revenue_schedule(
        self,
        invoice_id: str,
        line_item_id: str,
        total_amount: float,
        start_date: Optional[float] = None,
        end_date: Optional[float] = None,
        recognition_method: str = "straight_line",
        months: int = 12
    ) -> RevenueSchedule:
        """Create a revenue recognition schedule."""
        schedule_id = f"REV-{invoice_id}-{line_item_id}"

        schedule = RevenueSchedule(
            schedule_id=schedule_id,
            invoice_id=invoice_id,
            line_item_id=line_item_id,
            total_amount=total_amount,
            start_date=start_date or time.time(),
            end_date=end_date,
            recognition_method=recognition_method
        )

        if recognition_method == "straight_line":
            schedule.generate_straight_line_schedule(months)

        self.revenue_schedules[schedule_id] = schedule
        return schedule

    def recognize_revenue(
        self,
        schedule_id: str,
        amount: float,
        period: str,
        date: Optional[float] = None
    ) -> bool:
        """Recognize revenue for a schedule."""
        schedule = self.revenue_schedules.get(schedule_id)
        if not schedule:
            return False
        schedule.recognize_revenue(amount, period, date)
        return True

    def get_revenue_schedule(self, schedule_id: str) -> Optional[RevenueSchedule]:
        return self.revenue_schedules.get(schedule_id)

    def get_deferred_revenue(self, as_of: Optional[float] = None) -> float:
        """Get total deferred revenue as of a date."""
        as_of = as_of or time.time()
        total = 0.0
        for schedule in self.revenue_schedules.values():
            if schedule.start_date <= as_of:
                total += schedule.deferred_amount
        return total

    def get_recognized_revenue(self, period_start: float, period_end: float) -> float:
        """Get recognized revenue for a period."""
        total = 0.0
        for schedule in self.revenue_schedules.values():
            for period in schedule.periods:
                if period_start <= period.get("date", 0) <= period_end:
                    total += period.get("amount", 0)
        return total

    # Reporting
    def generate_financial_report(
        self,
        name: str,
        period_start: float,
        period_end: float
    ) -> FinancialReport:
        """Generate a financial report for a period."""
        report_id = f"RPT-{name.replace(' ', '-').upper()}-{time.strftime('%Y%m%d')}"

        # Calculate metrics
        invoices_in_period = [
            i for i in self.invoices.values()
            if period_start <= i.issue_date <= period_end
        ]
        payments_in_period = [
            p for p in self.payments.values()
            if period_start <= p.initiated_at <= period_end and p.status == PaymentStatus.SUCCEEDED
        ]

        total_invoiced = sum(i.total for i in invoices_in_period)
        total_collected = sum(p.amount for p in payments_in_period)
        total_outstanding = sum(i.balance_due for i in self.invoices.values() if i.balance_due > 0)
        recognized_revenue = self.get_recognized_revenue(period_start, period_end)
        deferred_revenue = self.get_deferred_revenue(period_end)

        report = FinancialReport(
            report_id=report_id,
            name=name,
            period_start=period_start,
            period_end=period_end,
            metrics={
                "total_invoiced": total_invoiced,
                "total_collected": total_collected,
                "total_outstanding": total_outstanding,
                "recognized_revenue": recognized_revenue,
                "deferred_revenue": deferred_revenue,
                "invoice_count": len(invoices_in_period),
                "payment_count": len(payments_in_period),
                "collection_rate": total_collected / total_invoiced if total_invoiced > 0 else 0
            }
        )
        self.reports[report_id] = report
        return report

    def get_report(self, report_id: str) -> Optional[FinancialReport]:
        return self.reports.get(report_id)

    def list_reports(self) -> List[FinancialReport]:
        return sorted(self.reports.values(), key=lambda r: r.generated_at, reverse=True)

    # Utility
    def generate_invoice_number(self) -> str:
        self._invoice_counter += 1
        return f"INV-{time.strftime('%Y%m')}-{self._invoice_counter:06d}"

    def generate_payment_number(self) -> str:
        self._payment_counter += 1
        return f"PAY-{time.strftime('%Y%m')}-{self._payment_counter:06d}"


# Default engine instance
_default_financial_engine: Optional[FinancialOperationsEngine] = None


def get_financial_operations_engine() -> FinancialOperationsEngine:
    """Get or create the default financial operations engine."""
    global _default_financial_engine
    if _default_financial_engine is None:
        _default_financial_engine = FinancialOperationsEngine()
    return _default_financial_engine