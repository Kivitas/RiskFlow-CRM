import React, { useId, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldError } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const initial = {
  title: '',
  category: 'credit',
  severity: 'medium',
  likelihood: 'possible',
  impact_score: 5,
  status: 'identified',
  description: '',
  mitigation_plan: '',
  owner: '',
  review_date: '',
};

export default function RiskFormDialog({ open, onOpenChange, risk, onSave, isSaving = false }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const baseId = useId();
  const fid = (name) => `${baseId}-${name}`;

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => crmClient.users.list('full_name'),
    enabled: open,
  });

  useEffect(() => {
    setForm(risk ? { ...initial, ...risk } : initial);
    setErrors({});
  }, [risk, open]);

  const setField = (name, value) => {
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

  const handleSubmit = (e) => {
    e.preventDefault();
    const nextErrors = {};
    const title = String(form.title || '').trim();
    const impactNum = Number(form.impact_score);

    if (!title) nextErrors.title = 'Risk title is required.';
    if (!Number.isFinite(impactNum) || impactNum < 1 || impactNum > 10) {
      nextErrors.impact_score = 'Impact score must be between 1 and 10.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      ...form,
      title,
      impact_score: Math.round(impactNum),
      owner: String(form.owner || '').trim(),
      description: String(form.description || '').trim(),
      mitigation_plan: String(form.mitigation_plan || '').trim(),
    });
  };

  const userSuggestions = users
    .map((u) => u.full_name || u.email)
    .filter(Boolean);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{risk ? 'Edit Risk' : 'New Risk Assessment'}</DialogTitle>
          <DialogDescription>Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor={fid('title')}>Risk Title *</Label>
            <Input
              {...fieldProps('title')}
              aria-required="true"
              value={form.title}
              onChange={(e) => setField('title', e.target.value)}
              onInvalid={flagInvalid('title', 'Risk title is required.')}
              required
            />
            {errorFor('title')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('category')}>Category *</Label>
              <Select value={form.category} onValueChange={(v) => setField('category', v)}>
                <SelectTrigger {...fieldProps('category')} aria-required="true"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit</SelectItem>
                  <SelectItem value="market">Market</SelectItem>
                  <SelectItem value="operational">Operational</SelectItem>
                  <SelectItem value="liquidity">Liquidity</SelectItem>
                  <SelectItem value="compliance">Compliance</SelectItem>
                  <SelectItem value="strategic">Strategic</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('severity')}>Severity *</Label>
              <Select value={form.severity} onValueChange={(v) => setField('severity', v)}>
                <SelectTrigger {...fieldProps('severity')} aria-required="true"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('likelihood')}>Likelihood</Label>
              <Select value={form.likelihood} onValueChange={(v) => setField('likelihood', v)}>
                <SelectTrigger {...fieldProps('likelihood')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="rare">Rare</SelectItem>
                  <SelectItem value="unlikely">Unlikely</SelectItem>
                  <SelectItem value="possible">Possible</SelectItem>
                  <SelectItem value="likely">Likely</SelectItem>
                  <SelectItem value="almost_certain">Almost Certain</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('impact_score')}>Impact Score (1-10)</Label>
              <Input
                {...fieldProps('impact_score')}
                type="number"
                min={1}
                max={10}
                step={1}
                inputMode="numeric"
                value={form.impact_score}
                onChange={(e) => setField('impact_score', e.target.value === '' ? '' : Number(e.target.value))}
              />
              {errorFor('impact_score')}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fid('status')}>Status</Label>
              <Select value={form.status} onValueChange={(v) => setField('status', v)}>
                <SelectTrigger {...fieldProps('status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="identified">Identified</SelectItem>
                  <SelectItem value="analyzing">Analyzing</SelectItem>
                  <SelectItem value="mitigating">Mitigating</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="accepted">Accepted</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={fid('owner')}>Owner</Label>
              <Input
                {...fieldProps('owner')}
                list={fid('owner-options')}
                value={form.owner}
                onChange={(e) => setField('owner', e.target.value)}
                placeholder="Assign owner or type name"
              />
              <datalist id={fid('owner-options')}>
                {userSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>
          {userSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 -mt-2">
              <span className="text-[11px] text-muted-foreground mr-0.5">Quick assign:</span>
              {userSuggestions.slice(0, 6).map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setField('owner', name)}
                  className={cn(
                    'text-[11px] px-2 py-0.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                    form.owner === name
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-muted text-muted-foreground border-border hover:text-foreground'
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <div>
            <Label htmlFor={fid('review_date')}>Review Date</Label>
            <Input
              {...fieldProps('review_date')}
              type="date"
              value={form.review_date}
              onChange={(e) => setField('review_date', e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={fid('description')}>Description</Label>
            <Textarea
              {...fieldProps('description')}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              rows={2}
            />
          </div>
          <div>
            <Label htmlFor={fid('mitigation_plan')}>Mitigation Plan</Label>
            <Textarea
              {...fieldProps('mitigation_plan')}
              value={form.mitigation_plan}
              onChange={(e) => setField('mitigation_plan', e.target.value)}
              rows={2}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : risk ? 'Update' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
