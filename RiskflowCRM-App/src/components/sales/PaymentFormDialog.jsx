import React, { useEffect, useId, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrency } from '@/lib/CurrencyContext';
import { safeFormatDate } from '@/lib/dateUtils';
import { roundMoney } from '@/lib/money';

const buildInitialForm = () => ({
  reference_type: 'manual',
  reference_id: '',
  customer_name: '',
  amount: '',
  payment_date: safeFormatDate(new Date(), 'yyyy-MM-dd', ''),
  method: 'bank_transfer',
  status: 'received',
  notes: '',
});

export default function PaymentFormDialog({ open, onOpenChange, payment, orders = [], onSave, isSaving = false }) {
  const { currencyInfo, formatMoney } = useCurrency();
  const [form, setForm] = useState(buildInitialForm);
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setForm(
      payment
        ? {
            ...buildInitialForm(),
            ...payment,
            payment_date: payment.payment_date
              ? safeFormatDate(payment.payment_date, 'yyyy-MM-dd', '')
              : buildInitialForm().payment_date,
          }
        : buildInitialForm()
    );
    setErrors({});
  }, [payment, open]);

  const selectedOrder = useMemo(
    () => orders.find((item) => item.id === form.reference_id),
    [orders, form.reference_id]
  );

  const updateField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const flagInvalid = (name, missing) => (event) => {
    event.preventDefault();
    const message = event.target.validity.valueMissing ? missing : event.target.validationMessage;
    setErrors((prev) => ({ ...prev, [name]: message }));
  };

  const fieldProps = (name) => ({
    id: fid(name),
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? fid(`${name}-error`) : undefined,
  });

  const errorFor = (name) => <FieldError id={fid(`${name}-error`)}>{errors[name]}</FieldError>;

  const handleReferenceChange = (value) => {
    const order = orders.find((item) => item.id === value);
    const defaultAmount = order ? (order.balance_due ?? order.total_amount ?? '') : '';
    setForm((current) => ({
      ...current,
      reference_type: value ? 'sales_order' : 'manual',
      reference_id: value,
      customer_name: value ? (order?.customer_name || current.customer_name) : current.customer_name,
      amount: value ? defaultAmount : current.amount,
    }));
    setErrors((prev) => {
      if (!prev.amount && !prev.customer_name) return prev;
      const next = { ...prev };
      delete next.amount;
      delete next.customer_name;
      return next;
    });
  };

  const currencyLabel = currencyInfo?.code ? `(${currencyInfo.symbol} ${currencyInfo.code})` : '';

  const validate = () => {
    const nextErrors = {};
    if (!String(form.customer_name || '').trim()) {
      nextErrors.customer_name = 'Customer name is required.';
    }
    const amt = Number(form.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      nextErrors.amount = 'Payment amount must be greater than 0.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{payment?.id ? 'Edit Payment' : 'Record Payment'}</DialogTitle>
          <DialogDescription>Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!validate()) return;
            onSave({
              ...form,
              customer_name: String(form.customer_name).trim(),
              amount: roundMoney(Number(form.amount)),
            });
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor={fid('reference_id')}>Sales Order</Label>
            <Select
              value={form.reference_id || 'none'}
              onValueChange={(value) => handleReferenceChange(value === 'none' ? '' : value)}
            >
              <SelectTrigger {...fieldProps('reference_id')}><SelectValue placeholder="Select order" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Manual payment</SelectItem>
                {orders.map((order) => (
                  <SelectItem key={order.id} value={order.id}>
                    {order.document_number} - {order.customer_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedOrder && (
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                Order total: {formatMoney(selectedOrder.total_amount)} · Balance due: {formatMoney(selectedOrder.balance_due ?? selectedOrder.total_amount)}
              </p>
            )}
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor={fid('customer_name')}>Customer Name *</Label>
              <Input
                {...fieldProps('customer_name')}
                aria-required="true"
                value={form.customer_name}
                onChange={(event) => updateField('customer_name', event.target.value)}
                onInvalid={flagInvalid('customer_name', 'Customer name is required.')}
                required
              />
              {errorFor('customer_name')}
            </div>
            <div>
              <Label htmlFor={fid('amount')}>Amount {currencyLabel} *</Label>
              <Input
                {...fieldProps('amount')}
                aria-required="true"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                className="tabular-nums"
                value={form.amount}
                onChange={(event) => updateField('amount', event.target.value)}
                onInvalid={flagInvalid('amount', 'Amount is required.')}
                required
              />
              {errorFor('amount')}
            </div>
            <div>
              <Label htmlFor={fid('payment_date')}>Payment Date</Label>
              <Input
                {...fieldProps('payment_date')}
                type="date"
                value={form.payment_date}
                onChange={(event) => updateField('payment_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('method')}>Method</Label>
              <Select value={form.method} onValueChange={(value) => updateField('method', value)}>
                <SelectTrigger {...fieldProps('method')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <Label htmlFor={fid('notes')}>Notes</Label>
              <Input
                {...fieldProps('notes')}
                value={form.notes}
                onChange={(event) => updateField('notes', event.target.value)}
                placeholder="Reference, receipt note, or transfer details"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save Payment'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
