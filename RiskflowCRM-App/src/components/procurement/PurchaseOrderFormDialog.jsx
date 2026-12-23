import React, { useEffect, useId, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCurrency } from '@/lib/CurrencyContext';

const createInitialForm = () => {
  const todayStr = new Date().toISOString().slice(0, 10);
  return {
    supplier_id: '',
    product_id: '',
    quantity: 1,
    unit_cost: 0,
    order_date: todayStr,
    expected_date: todayStr,
    status: 'ordered',
    payment_status: 'pending',
    amount_paid: '',
    notes: '',
  };
};

export default function PurchaseOrderFormDialog({
  open,
  onOpenChange,
  order,
  suppliers = [],
  products = [],
  initialProductId = '',
  initialStatus = '',
  onSave,
  isSaving = false,
}) {
  const { currencyInfo, formatMoney } = useCurrency();
  const [form, setForm] = useState(createInitialForm);
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const [errors, setErrors] = useState({});

  const baseCurrencyLabel = 'USD';
  const showDisplayConversionHint = currencyInfo.code !== baseCurrencyLabel;

  useEffect(() => {
    if (!open) return;
    if (order) {
      setForm({
        ...createInitialForm(),
        ...order,
        amount_paid: order.amount_paid ?? '',
      });
    } else {
      const defaults = createInitialForm();
      if (initialStatus) {
        defaults.status = initialStatus;
      }
      if (initialProductId) {
        const preselected = products.find((item) => item.id === initialProductId);
        if (preselected) {
          defaults.product_id = preselected.id;
          defaults.unit_cost = preselected.cost_price ?? 0;
          const deficit = Math.max(1, Number(preselected.reorder_level || 0) * 2 - Number(preselected.stock_quantity || 0));
          defaults.quantity = deficit;
        }
      }
      setForm(defaults);
    }
    setErrors({});
  }, [order, open, initialProductId, initialStatus, products]);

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

  const selectedSupplier = suppliers.find((supplier) => supplier.id === form.supplier_id);
  const selectedProduct = products.find((product) => product.id === form.product_id);

  const estimatedTotal = useMemo(() => {
    const qty = Number(form.quantity || 0);
    const cost = Number(form.unit_cost || 0);
    return Number.isFinite(qty * cost) ? Math.max(0, qty * cost) : 0;
  }, [form.quantity, form.unit_cost]);

  const handleSubmit = (event) => {
    event.preventDefault();
    const nextErrors = {};
    const quantity = Number(form.quantity);
    const unitCost = Number(form.unit_cost);
    const total = Math.max(0, quantity * unitCost);

    if (!form.supplier_id) nextErrors.supplier_id = 'Select a supplier.';
    if (!form.product_id) nextErrors.product_id = 'Select a product.';
    if (!Number.isFinite(quantity) || quantity <= 0) nextErrors.quantity = 'Quantity must be at least 1.';
    if (!Number.isFinite(unitCost) || unitCost < 0) nextErrors.unit_cost = 'Unit cost cannot be negative.';

    let amountPaid;
    if (form.payment_status === 'partially_paid') {
      const parsedPaid = Number(form.amount_paid);
      if (form.amount_paid === '' || !Number.isFinite(parsedPaid) || parsedPaid <= 0) {
        nextErrors.amount_paid = 'Enter an amount paid greater than 0.';
      } else if (parsedPaid >= total) {
        nextErrors.amount_paid = 'Partial payment must be less than total order amount (or mark Paid).';
      } else {
        amountPaid = parsedPaid;
      }
    } else if (form.payment_status === 'paid') {
      amountPaid = total;
    } else {
      amountPaid = 0;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      ...form,
      quantity,
      unit_cost: unitCost,
      amount_paid: amountPaid,
      balance_due: Math.max(0, total - amountPaid),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{order ? 'Edit Purchase Order' : 'Create Purchase Order'}</DialogTitle>
          <DialogDescription>
            Fields marked * are required.{showDisplayConversionHint ? ` Amounts are stored in ${baseCurrencyLabel}; preview displays in ${currencyInfo.code}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor={fid('supplier_id')}>Supplier *</Label>
              <Select value={form.supplier_id} onValueChange={(value) => setField('supplier_id', value)}>
                <SelectTrigger {...fieldProps('supplier_id')} aria-required="true"><SelectValue placeholder="Select supplier" /></SelectTrigger>
                <SelectContent>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id} disabled={!order && supplier.status !== 'active'}>
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorFor('supplier_id')}
              {!order && selectedSupplier?.status !== 'active' && selectedSupplier && (
                <p className="mt-1 text-xs text-destructive" role="alert">This supplier is inactive and cannot receive new purchase orders.</p>
              )}
            </div>
            <div>
              <Label htmlFor={fid('product_id')}>Product *</Label>
              <Select
                value={form.product_id}
                onValueChange={(value) => {
                  const product = products.find((item) => item.id === value);
                  setForm((current) => ({
                    ...current,
                    product_id: value,
                    ...(!order && product ? { unit_cost: product.cost_price || 0 } : {}),
                  }));
                  clearError('product_id');
                }}
              >
                <SelectTrigger {...fieldProps('product_id')} aria-required="true"><SelectValue placeholder="Select product" /></SelectTrigger>
                <SelectContent>
                  {products.map((product) => (
                    <SelectItem key={product.id} value={product.id} disabled={!order && product.status === 'discontinued'}>
                      {product.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorFor('product_id')}
              {!order && selectedProduct?.status === 'discontinued' && (
                <p className="mt-1 text-xs text-destructive" role="alert">Discontinued products cannot be used for new purchase orders.</p>
              )}
            </div>
            <div>
              <Label htmlFor={fid('quantity')}>Quantity *</Label>
              <Input
                {...fieldProps('quantity')}
                aria-required="true"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={form.quantity}
                onChange={(event) => setField('quantity', event.target.value)}
                onInvalid={flagInvalid('quantity', 'Quantity is required.')}
                required
              />
              {errorFor('quantity')}
            </div>
            <div>
              <Label htmlFor={fid('unit_cost')}>Unit Cost ({baseCurrencyLabel}) *</Label>
              <Input
                {...fieldProps('unit_cost')}
                aria-required="true"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={form.unit_cost}
                onChange={(event) => setField('unit_cost', event.target.value)}
                onInvalid={flagInvalid('unit_cost', 'Unit cost is required.')}
                required
              />
              {errorFor('unit_cost')}
            </div>
            <div>
              <Label htmlFor={fid('order_date')}>Order Date</Label>
              <Input
                {...fieldProps('order_date')}
                type="date"
                value={form.order_date}
                onChange={(event) => setField('order_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('expected_date')}>Expected Date</Label>
              <Input
                {...fieldProps('expected_date')}
                type="date"
                value={form.expected_date}
                onChange={(event) => setField('expected_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('status')}>Status</Label>
              <Select value={form.status} onValueChange={(value) => setField('status', value)}>
                <SelectTrigger {...fieldProps('status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="ordered">Ordered</SelectItem>
                  <SelectItem value="received">Received</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('payment_status')}>Payment Status</Label>
              <Select
                value={form.payment_status}
                onValueChange={(value) => {
                  setForm((current) => ({
                    ...current,
                    payment_status: value,
                    amount_paid: value === 'partially_paid' ? current.amount_paid : '',
                  }));
                  clearError('payment_status');
                  clearError('amount_paid');
                }}
              >
                <SelectTrigger {...fieldProps('payment_status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="partially_paid">Partially Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.payment_status === 'partially_paid' && (
              <div className="md:col-span-2">
                <Label htmlFor={fid('amount_paid')}>Amount Paid ({baseCurrencyLabel}) *</Label>
                <Input
                  {...fieldProps('amount_paid')}
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={form.amount_paid}
                  onChange={(event) => setField('amount_paid', event.target.value)}
                  placeholder="Enter partial payment amount"
                />
                {errorFor('amount_paid')}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Estimated Order Total</span>
            <span className="font-semibold text-card-foreground">{formatMoney(estimatedTotal)}</span>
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
            <Button
              type="submit"
              disabled={
                isSaving ||
                !form.supplier_id ||
                !form.product_id ||
                (!order && selectedSupplier?.status !== 'active') ||
                (!order && selectedProduct?.status === 'discontinued')
              }
            >
              {isSaving ? 'Saving…' : order ? 'Update Order' : 'Create Order'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
