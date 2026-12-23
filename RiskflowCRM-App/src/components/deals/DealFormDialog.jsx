import React, { useId, useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCurrency } from '@/lib/CurrencyContext';

export const STAGE_DEFAULT_PROBABILITY = {
  discovery: 20,
  proposal: 55,
  negotiation: 80,
  closed_won: 100,
  closed_lost: 0,
};

const NO_CONTACT_VALUE = '__none__';

const initial = {
  title: '',
  value: 0,
  stage: 'discovery',
  probability: STAGE_DEFAULT_PROBABILITY.discovery,
  expected_close_date: '',
  notes: '',
  priority: 'medium',
  contact_id: '',
  contact_name: '',
};

const getContactDisplayName = (contact) =>
  `${contact?.first_name || ''} ${contact?.last_name || ''}`.trim() || contact?.email || 'Unnamed Contact';

export default function DealFormDialog({ open, onOpenChange, deal, defaultContact = null, onSave, isSaving = false }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;
  const { currencyInfo } = useCurrency();

  const { data: contacts = [] } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => crmClient.entities.Contact.list('first_name'),
    enabled: open,
  });

  const currencyLabel =
    currencyInfo.symbol === currencyInfo.code
      ? currencyInfo.code
      : `${currencyInfo.symbol} ${currencyInfo.code}`;

  useEffect(() => {
    if (deal) {
      setForm({
        ...initial,
        ...deal,
        contact_id: deal.contact_id || '',
        contact_name: deal.contact_name || '',
      });
    } else if (defaultContact) {
      setForm({
        ...initial,
        contact_id: defaultContact.id || '',
        contact_name: defaultContact.name || '',
      });
    } else {
      setForm(initial);
    }
    setErrors({});
  }, [deal, defaultContact, open]);

  const setField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const handleStageChange = (stage) => {
    setForm((prev) => ({
      ...prev,
      stage,
      probability: STAGE_DEFAULT_PROBABILITY[stage] ?? prev.probability,
    }));
    setErrors((prev) => {
      if (!prev.stage && !prev.probability) return prev;
      const next = { ...prev };
      delete next.stage;
      delete next.probability;
      return next;
    });
  };

  const handleContactChange = (selectedId) => {
    if (selectedId === NO_CONTACT_VALUE) {
      setForm((prev) => ({ ...prev, contact_id: '', contact_name: '' }));
      return;
    }
    const matched = contacts.find((c) => c.id === selectedId);
    if (matched) {
      setForm((prev) => ({
        ...prev,
        contact_id: matched.id,
        contact_name: getContactDisplayName(matched),
      }));
    }
  };

  const selectedContactValue = useMemo(() => {
    if (form.contact_id && contacts.some((c) => c.id === form.contact_id)) {
      return form.contact_id;
    }
    if (form.contact_id && defaultContact?.id === form.contact_id) {
      return form.contact_id;
    }
    return NO_CONTACT_VALUE;
  }, [form.contact_id, contacts, defaultContact]);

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

  const handleSubmit = (e) => {
    e.preventDefault();
    const nextErrors = {};
    const title = String(form.title || '').trim();
    const rawValue = String(form.value ?? '').trim();
    const valueNum = Number(rawValue);
    const probNum = Number(form.probability ?? 0);

    if (!title) nextErrors.title = 'Deal title is required.';
    if (rawValue === '' || !Number.isFinite(valueNum) || valueNum < 0) {
      nextErrors.value = 'Enter a valid non-negative deal value.';
    }
    if (!Number.isFinite(probNum) || probNum < 0 || probNum > 100) {
      nextErrors.probability = 'Probability must be between 0 and 100.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      ...form,
      title,
      value: valueNum,
      probability: Math.round(probNum),
      contact_id: form.contact_id || '',
      contact_name: String(form.contact_name || '').trim(),
      notes: String(form.notes || '').trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{deal ? 'Edit Deal' : 'New Deal'}</DialogTitle>
          <DialogDescription>Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor={fid('title')}>Deal Title *</Label>
            <Input
              {...fieldProps('title')}
              aria-required="true"
              value={form.title}
              onChange={(e) => setField('title', e.target.value)}
              onInvalid={flagInvalid('title', 'Deal title is required.')}
              required
            />
            {errorFor('title')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('value')}>Value ({currencyLabel}) *</Label>
              <Input
                {...fieldProps('value')}
                aria-required="true"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={form.value}
                onChange={(e) => setField('value', e.target.value)}
                onInvalid={flagInvalid('value', 'Deal value is required.')}
                required
              />
              {errorFor('value')}
            </div>
            <div>
              <Label htmlFor={fid('probability')}>Probability (%)</Label>
              <Input
                {...fieldProps('probability')}
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                value={form.probability}
                onChange={(e) => setField('probability', e.target.value)}
              />
              {errorFor('probability')}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('stage')}>Stage</Label>
              <Select value={form.stage} onValueChange={handleStageChange}>
                <SelectTrigger {...fieldProps('stage')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="discovery">Discovery</SelectItem>
                  <SelectItem value="proposal">Proposal</SelectItem>
                  <SelectItem value="negotiation">Negotiation</SelectItem>
                  <SelectItem value="closed_won">Closed Won</SelectItem>
                  <SelectItem value="closed_lost">Closed Lost</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('priority')}>Priority</Label>
              <Select value={form.priority} onValueChange={(v) => setField('priority', v)}>
                <SelectTrigger {...fieldProps('priority')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('contact_id')}>Linked Contact</Label>
              <Select value={selectedContactValue} onValueChange={handleContactChange}>
                <SelectTrigger {...fieldProps('contact_id')}>
                  <SelectValue placeholder="No linked contact" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CONTACT_VALUE}>No linked contact</SelectItem>
                  {defaultContact?.id && !contacts.some((c) => c.id === defaultContact.id) && (
                    <SelectItem value={defaultContact.id}>{defaultContact.name || 'Linked Contact'}</SelectItem>
                  )}
                  {contacts.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {getContactDisplayName(c)}
                      {c.company ? ` (${c.company})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!form.contact_id && form.contact_name && (
                <p className="text-[11px] text-muted-foreground mt-1">Legacy name: {form.contact_name}</p>
              )}
            </div>
            <div>
              <Label htmlFor={fid('expected_close_date')}>Expected Close</Label>
              <Input
                {...fieldProps('expected_close_date')}
                type="date"
                value={form.expected_close_date}
                onChange={(e) => setField('expected_close_date', e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label htmlFor={fid('notes')}>Notes</Label>
            <Textarea
              {...fieldProps('notes')}
              value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              rows={2}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : deal ? 'Update' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
