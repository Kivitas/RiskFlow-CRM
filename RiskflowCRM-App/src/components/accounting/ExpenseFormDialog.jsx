import React, { useEffect, useId, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCurrency } from '@/lib/CurrencyContext';

const CATEGORIES = [
  { value: 'operations', label: 'Operations' },
  { value: 'general', label: 'General' },
  { value: 'payroll', label: 'Payroll' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'software', label: 'Software' },
  { value: 'logistics', label: 'Logistics' },
  { value: 'utilities', label: 'Utilities' },
  { value: 'rent', label: 'Rent' },
];

const createInitialForm = () => ({
  title: '',
  vendor_name: '',
  amount: '',
  category: 'operations',
  expense_date: new Date().toISOString().slice(0, 10),
  payment_status: 'paid',
  notes: '',
});

const normalizeCategory = (value) => {
  const normalized = String(value || 'operations').trim().toLowerCase();
  return CATEGORIES.some((c) => c.value === normalized) ? normalized : 'general';
};

export default function ExpenseFormDialog({ open, onOpenChange, expense, onSave, isSaving = false }) {
  const { currencyInfo } = useCurrency();
  const [form, setForm] = useState(createInitialForm);
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const [errors, setErrors] = useState({});

  const baseCurrencyLabel = 'USD';
  const showCurrencyNote = currencyInfo.code !== baseCurrencyLabel;

  useEffect(() => {
    if (!open) return;
    if (expense) {
      setForm({
        ...createInitialForm(),
        ...expense,
        category: normalizeCategory(expense.category),
        amount: expense.amount ?? '',
      });
    } else {
      setForm(createInitialForm());
    }
    setErrors({});
  }, [expense, open]);

  const clearError = (name) => {
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    clearError(name);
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

  const handleSubmit = (event) => {
    event.preventDefault();
    const nextErrors = {};
    const title = String(form.title || '').trim();
    const amount = Number(form.amount);

    if (!title) {
      nextErrors.title = 'Expense title is required.';
    }
    if (form.amount === '' || !Number.isFinite(amount) || amount <= 0) {
      nextErrors.amount = 'Amount must be greater than 0.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      ...form,
      title,
      vendor_name: String(form.vendor_name || '').trim(),
      notes: String(form.notes || '').trim(),
      amount,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{expense ? 'Edit Expense' : 'Add Expense'}</DialogTitle>
          <DialogDescription>
            Fields marked * are required.{showCurrencyNote ? ` Amounts are stored in ${baseCurrencyLabel}; reports display in ${currencyInfo.code}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor={fid('title')}>Expense Title *</Label>
              <Input
                {...fieldProps('title')}
                aria-required="true"
                value={form.title}
                onChange={(event) => setField('title', event.target.value)}
                onInvalid={flagInvalid('title', 'Expense title is required.')}
                required
              />
              {errorFor('title')}
            </div>
            <div>
              <Label htmlFor={fid('vendor_name')}>Vendor</Label>
              <Input
                {...fieldProps('vendor_name')}
                value={form.vendor_name}
                onChange={(event) => setField('vendor_name', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('amount')}>Amount ({baseCurrencyLabel}) *</Label>
              <Input
                {...fieldProps('amount')}
                aria-required="true"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={form.amount}
                onChange={(event) => setField('amount', event.target.value)}
                onInvalid={flagInvalid('amount', 'Enter an amount greater than 0.')}
                placeholder="0.01"
                required
              />
              {errorFor('amount')}
            </div>
            <div>
              <Label htmlFor={fid('expense_date')}>Expense Date</Label>
              <Input
                {...fieldProps('expense_date')}
                type="date"
                value={form.expense_date}
                onChange={(event) => setField('expense_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('category')}>Category</Label>
              <Select value={form.category} onValueChange={(value) => setField('category', value)}>
                <SelectTrigger {...fieldProps('category')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((category) => (
                    <SelectItem key={category.value} value={category.value}>
                      {category.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('payment_status')}>Payment Status</Label>
              <Select value={form.payment_status} onValueChange={(value) => setField('payment_status', value)}>
                <SelectTrigger {...fieldProps('payment_status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="scheduled">Scheduled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={fid('notes')}>Notes</Label>
            <Textarea
              {...fieldProps('notes')}
              rows={3}
              value={form.notes}
              onChange={(event) => setField('notes', event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : expense ? 'Update Expense' : 'Create Expense'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
