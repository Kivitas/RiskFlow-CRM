import React, { useEffect, useId, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const createInitialForm = () => ({
  product_id: '',
  quantity: '',
  reason: 'count_correction',
  notes: '',
  adjustment_date: new Date().toISOString().slice(0, 10),
});

export default function StockAdjustmentDialog({ open, onOpenChange, products = [], onSave, isSaving = false }) {
  const [form, setForm] = useState(createInitialForm);
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (open) {
      setForm(createInitialForm());
      setErrors({});
    }
  }, [open]);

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

  const selectedProduct = products.find((item) => item.id === form.product_id);
  const parsedQty = Number(form.quantity);
  const hasValidQty = form.quantity !== '' && Number.isFinite(parsedQty) && Number.isInteger(parsedQty) && parsedQty !== 0;
  const projectedStock = selectedProduct && Number.isFinite(parsedQty)
    ? Number(selectedProduct.stock_quantity || 0) + parsedQty
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Stock Adjustment</DialogTitle>
          <DialogDescription>Fields marked * are required. Use negative values to deduct stock.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const nextErrors = {};
            if (!form.product_id) {
              nextErrors.product_id = 'Select a product to adjust.';
            }
            if (!hasValidQty) {
              nextErrors.quantity = 'Enter a non-zero whole number change.';
            } else if (projectedStock !== null && projectedStock < 0) {
              nextErrors.quantity = `Adjustment cannot reduce stock below 0 (current: ${selectedProduct.stock_quantity}).`;
            }
            if (Object.keys(nextErrors).length > 0) {
              setErrors(nextErrors);
              return;
            }
            onSave({
              ...form,
              quantity: parsedQty,
              notes: String(form.notes || '').trim(),
            });
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor={fid('product_id')}>Product *</Label>
            <Select value={form.product_id} onValueChange={(value) => setField('product_id', value)}>
              <SelectTrigger {...fieldProps('product_id')} aria-required="true"><SelectValue placeholder="Select product" /></SelectTrigger>
              <SelectContent>
                {products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name} ({product.stock_quantity} in stock)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorFor('product_id')}
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor={fid('quantity')}>Quantity Change *</Label>
              <Input
                {...fieldProps('quantity')}
                aria-required="true"
                type="number"
                step="1"
                inputMode="numeric"
                value={form.quantity}
                onChange={(event) => setField('quantity', event.target.value)}
                onInvalid={flagInvalid('quantity', 'Quantity change is required.')}
                placeholder="e.g. +10 or -3"
                required
              />
              {errorFor('quantity')}
            </div>
            <div>
              <Label htmlFor={fid('adjustment_date')}>Date</Label>
              <Input
                {...fieldProps('adjustment_date')}
                type="date"
                value={form.adjustment_date}
                onChange={(event) => setField('adjustment_date', event.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <Label htmlFor={fid('reason')}>Reason</Label>
              <Select value={form.reason} onValueChange={(value) => setField('reason', value)}>
                <SelectTrigger {...fieldProps('reason')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="count_correction">Count Correction</SelectItem>
                  <SelectItem value="damage">Damage / Loss</SelectItem>
                  <SelectItem value="return">Customer Return</SelectItem>
                  <SelectItem value="manual_restock">Manual Restock</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {selectedProduct && projectedStock !== null && form.quantity !== '' && (
            <div className={cn(
              'rounded-xl border px-4 py-3 text-sm flex items-center justify-between',
              projectedStock < 0
                ? 'border-destructive/30 bg-destructive/10 text-destructive'
                : 'border-border bg-muted/30 text-card-foreground'
            )}>
              <span>Projected Stock ({selectedProduct.name})</span>
              <span className="font-semibold">
                {selectedProduct.stock_quantity} → {projectedStock}
              </span>
            </div>
          )}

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
            <Button type="submit" disabled={isSaving || !form.product_id}>{isSaving ? 'Saving…' : 'Apply Adjustment'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
