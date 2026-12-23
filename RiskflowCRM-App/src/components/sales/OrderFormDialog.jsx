import React, { useEffect, useId, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCurrency } from '@/lib/CurrencyContext';
import { safeFormatDate } from '@/lib/dateUtils';
import { roundMoney } from '@/lib/money';

const buildInitialForm = (defaultTaxRate = 0) => {
  const todayStr = safeFormatDate(new Date(), 'yyyy-MM-dd', '');
  return {
    title: '',
    contact_id: '',
    contact_name: '',
    customer_name: '',
    subtotal: 0,
    discount_amount: 0,
    tax_rate: defaultTaxRate,
    order_date: todayStr,
    due_date: todayStr,
    status: 'draft',
    fulfillment_status: 'pending',
    notes: '',
  };
};

export default function OrderFormDialog({ open, onOpenChange, order, contacts = [], defaultTaxRate = 0, onSave, isSaving = false }) {
  const { currencyInfo } = useCurrency();
  const [form, setForm] = useState(() => buildInitialForm(defaultTaxRate));
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setForm(
      order
        ? {
            ...buildInitialForm(defaultTaxRate),
            ...order,
            order_date: order.order_date ? safeFormatDate(order.order_date, 'yyyy-MM-dd', '') : buildInitialForm(defaultTaxRate).order_date,
            due_date: order.due_date ? safeFormatDate(order.due_date, 'yyyy-MM-dd', '') : buildInitialForm(defaultTaxRate).due_date,
          }
        : buildInitialForm(defaultTaxRate)
    );
    setErrors({});
  }, [order, open, defaultTaxRate]);

  const selectedContact = useMemo(
    () => contacts.find((contact) => contact.id === form.contact_id),
    [contacts, form.contact_id]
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

  const handleContactChange = (value) => {
    const contactId = value === 'none' ? '' : value;
    const contact = contacts.find((item) => item.id === contactId);
    const fullName = contact
      ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.email || ''
      : '';
    setForm((prev) => ({
      ...prev,
      contact_id: contactId,
      contact_name: fullName,
      customer_name: !order && fullName ? fullName : prev.customer_name || fullName,
    }));
    setErrors((prev) => {
      if (!prev.customer_name) return prev;
      const next = { ...prev };
      delete next.customer_name;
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

  const subtotal = Math.max(0, Number(form.subtotal || 0));
  const taxRate = Math.max(0, Number(form.tax_rate || 0));
  const discountAmount = Math.max(0, Number(form.discount_amount || 0));
  const taxAmount = roundMoney((subtotal * taxRate) / 100);
  const total = Math.max(0, roundMoney(subtotal + taxAmount - discountAmount));
  const currencyLabel = currencyInfo?.code ? `(${currencyInfo.symbol} ${currencyInfo.code})` : '';

  const validate = () => {
    const nextErrors = {};
    if (!String(form.title || '').trim()) {
      nextErrors.title = 'Order title is required.';
    }
    if (!String(form.customer_name || '').trim()) {
      nextErrors.customer_name = 'Customer name is required.';
    }
    if (!Number.isFinite(Number(form.subtotal)) || Number(form.subtotal) < 0) {
      nextErrors.subtotal = 'Subtotal must be 0 or greater.';
    }
    if (!Number.isFinite(Number(form.discount_amount)) || Number(form.discount_amount) < 0) {
      nextErrors.discount_amount = 'Discount must be 0 or greater.';
    }
    if (!Number.isFinite(Number(form.tax_rate)) || Number(form.tax_rate) < 0) {
      nextErrors.tax_rate = 'Tax rate must be 0 or greater.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{order ? 'Edit Sales Order' : 'Create Sales Order'}</DialogTitle>
          <DialogDescription>Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!validate()) return;
            const resolvedContactName = selectedContact
              ? `${selectedContact.first_name || ''} ${selectedContact.last_name || ''}`.trim() || selectedContact.email || ''
              : form.contact_name || '';
            onSave({
              ...form,
              title: String(form.title).trim(),
              contact_id: form.contact_id || '',
              contact_name: resolvedContactName,
              customer_name: String(form.customer_name).trim(),
              subtotal: roundMoney(subtotal),
              discount_amount: roundMoney(discountAmount),
              tax_rate: taxRate,
              tax_amount: taxAmount,
              total_amount: total,
            });
          }}
          className="space-y-4"
        >
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor={fid('title')}>Order Title *</Label>
              <Input
                {...fieldProps('title')}
                aria-required="true"
                value={form.title}
                onChange={(event) => updateField('title', event.target.value)}
                onInvalid={flagInvalid('title', 'Order title is required.')}
                required
              />
              {errorFor('title')}
            </div>
            <div>
              <Label htmlFor={fid('contact_id')}>Contact (Optional)</Label>
              <Select value={form.contact_id || 'none'} onValueChange={handleContactChange}>
                <SelectTrigger {...fieldProps('contact_id')}><SelectValue placeholder="Select contact" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Manual customer</SelectItem>
                  {contacts.map((contact) => (
                    <SelectItem key={contact.id} value={contact.id}>
                      {`${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.email || 'Unnamed'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
              <Label htmlFor={fid('status')}>Order Status</Label>
              <Select value={form.status} onValueChange={(value) => updateField('status', value)}>
                <SelectTrigger {...fieldProps('status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="confirmed">Confirmed</SelectItem>
                  <SelectItem value="invoiced">Invoiced</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('order_date')}>Order Date</Label>
              <Input
                {...fieldProps('order_date')}
                type="date"
                value={form.order_date}
                onChange={(event) => updateField('order_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('due_date')}>Due Date</Label>
              <Input
                {...fieldProps('due_date')}
                type="date"
                value={form.due_date}
                onChange={(event) => updateField('due_date', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={fid('fulfillment_status')}>Fulfillment</Label>
              <Select
                value={form.fulfillment_status || 'pending'}
                onValueChange={(value) => updateField('fulfillment_status', value)}
              >
                <SelectTrigger {...fieldProps('fulfillment_status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="shipped">Shipped</SelectItem>
                  <SelectItem value="delivered">Delivered</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('subtotal')}>Subtotal {currencyLabel}</Label>
              <Input
                {...fieldProps('subtotal')}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                className="tabular-nums"
                value={form.subtotal}
                onChange={(event) => updateField('subtotal', event.target.value)}
              />
              {errorFor('subtotal')}
            </div>
            <div>
              <Label htmlFor={fid('discount_amount')}>Discount {currencyLabel}</Label>
              <Input
                {...fieldProps('discount_amount')}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                className="tabular-nums"
                value={form.discount_amount}
                onChange={(event) => updateField('discount_amount', event.target.value)}
              />
              {errorFor('discount_amount')}
            </div>
            <div>
              <Label htmlFor={fid('tax_rate')}>Tax Rate %</Label>
              <Input
                {...fieldProps('tax_rate')}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                className="tabular-nums"
                value={form.tax_rate}
                onChange={(event) => updateField('tax_rate', event.target.value)}
              />
              {errorFor('tax_rate')}
            </div>
            <div>
              <Label htmlFor={fid('total')}>Total {currencyLabel}</Label>
              <Input
                id={fid('total')}
                className="tabular-nums font-semibold"
                value={total.toFixed(2)}
                disabled
              />
            </div>
          </div>
          <div>
            <Label htmlFor={fid('notes')}>Notes</Label>
            <Textarea
              {...fieldProps('notes')}
              rows={3}
              value={form.notes}
              onChange={(event) => updateField('notes', event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : order ? 'Save Order' : 'Create Order'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
