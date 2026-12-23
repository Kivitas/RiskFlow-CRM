import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { crmClient } from '@/api/crmClient';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Mail, Phone, Building2, Calendar,
  Plus, Pencil, Trash2, Globe, TrendingUp, MessageSquare, CheckSquare,
  Users, ShieldAlert, Clock, AlertCircle, RotateCw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui/use-toast';
import EmptyState from '@/components/shared/EmptyState';
import { cn } from '@/lib/utils';
import { safeFormatDate } from '@/lib/dateUtils';
import ContactFormDialog from '@/components/contacts/ContactFormDialog';
import DealFormDialog from '@/components/deals/DealFormDialog';
import { useConfirm } from '@/lib/ConfirmContext';
import { useCurrency } from '@/lib/CurrencyContext';

const statusColors = {
  lead: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
  prospect: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  customer: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  churned: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
};

const activityTypeConfig = {
  call: { icon: Phone, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  email: { icon: Mail, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500/10' },
  meeting: { icon: Users, color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-500/10' },
  note: { icon: MessageSquare, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  task: { icon: CheckSquare, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  deal_update: { icon: TrendingUp, color: 'text-primary', bg: 'bg-primary/10' },
  risk_alert: { icon: ShieldAlert, color: 'text-destructive', bg: 'bg-destructive/10' },
};

export default function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { formatMoney } = useCurrency();
  const confirm = useConfirm();
  const [editOpen, setEditOpen] = useState(false);
  const [dealDialogOpen, setDealDialogOpen] = useState(false);
  const [activityType, setActivityType] = useState('note');
  const [activityTitle, setActivityTitle] = useState('');
  const [activityDesc, setActivityDesc] = useState('');
  const [showActivityForm, setShowActivityForm] = useState(false);

  const { data: contact, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['contact', id],
    queryFn: async () => {
      const all = await crmClient.entities.Contact.list();
      return all.find((c) => c.id === id) || null;
    },
  });

  const { data: deals = [] } = useQuery({
    queryKey: ['deals'],
    queryFn: () => crmClient.entities.Deal.list('-created_date'),
  });

  const { data: activities = [] } = useQuery({
    queryKey: ['activities'],
    queryFn: () => crmClient.entities.Activity.list('-created_date', 500),
  });

  const fullName = `${contact?.first_name || ''} ${contact?.last_name || ''}`.trim();
  const normalizedName = fullName.toLowerCase();

  const contactDeals = deals.filter((d) => {
    if (d.contact_id) return d.contact_id === id;
    return Boolean(normalizedName) && String(d.contact_name || '').trim().toLowerCase() === normalizedName;
  });

  const contactActivities = activities.filter((a) => {
    if (a.related_id) return a.related_id === id;
    return Boolean(normalizedName) && String(a.contact_name || '').trim().toLowerCase() === normalizedName;
  });

  const updateMutation = useMutation({
    mutationFn: (data) => crmClient.entities.Contact.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contact', id] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['deals'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      setEditOpen(false);
      toast({ title: 'Contact updated' });
    },
    onError: (e) => toast({ title: 'Contact save failed', description: e.message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => crmClient.contacts.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['deals'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      toast({ title: 'Contact deleted' });
      navigate('/contacts');
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const createDealMutation = useMutation({
    mutationFn: (data) => crmClient.entities.Deal.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals'] });
      setDealDialogOpen(false);
      toast({ title: 'Deal created', description: `Linked to ${fullName || 'this contact'}.` });
    },
    onError: (e) => toast({ title: 'Deal save failed', description: e.message, variant: 'destructive' }),
  });

  const addActivityMutation = useMutation({
    mutationFn: (data) => crmClient.entities.Activity.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['activities'] });
      setActivityTitle('');
      setActivityDesc('');
      setShowActivityForm(false);
      toast({ title: 'Activity logged' });
    },
    onError: (e) => toast({ title: 'Activity save failed', description: e.message, variant: 'destructive' }),
  });

  const deleteActivityMutation = useMutation({
    mutationFn: (activityId) => crmClient.entities.Activity.delete(activityId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['activities'] });
      toast({ title: 'Activity deleted' });
    },
    onError: (e) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const handleAddActivity = (e) => {
    e?.preventDefault();
    if (!activityTitle.trim() || !contact) return;
    addActivityMutation.mutate({
      type: activityType,
      title: activityTitle.trim(),
      description: activityDesc.trim(),
      related_entity: 'Contact',
      related_id: id,
      contact_name: fullName,
    });
  };

  if (isLoading) return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading contact">
      <Skeleton className="h-4 w-32" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-1 space-y-4">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-2 space-y-4">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );

  if (isError) return (
    <div className="bg-card rounded-xl border border-destructive/30 p-8 text-center">
      <AlertCircle className="w-8 h-8 text-destructive mx-auto mb-3" />
      <h3 className="text-base font-semibold text-foreground mb-1">Could not load contact</h3>
      <p className="text-sm text-muted-foreground mb-4">{error?.message || 'An unexpected error occurred.'}</p>
      <div className="flex items-center justify-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
          <RotateCw className="w-4 h-4 mr-1.5" />Retry
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate('/contacts')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />Back to Contacts
        </Button>
      </div>
    </div>
  );

  if (!contact) return (
    <EmptyState
      icon={Users}
      title="Contact not found"
      description="This contact may have been deleted or the link is no longer valid."
      actionLabel="Back to Contacts"
      onAction={() => navigate('/contacts')}
    />
  );

  const initials = `${contact.first_name?.trim()?.[0] || ''}${contact.last_name?.trim()?.[0] || ''}`.toUpperCase() || contact.email?.[0]?.toUpperCase() || '?';
  const totalDealValue = contactDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const wonDeals = contactDeals.filter((d) => d.stage === 'closed_won');

  return (
    <div>
      <div className="mb-6">
        <Link to="/contacts" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Contacts
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* LEFT - Profile Card */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-card rounded-xl border border-border p-6">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-xl font-bold text-primary flex-shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-card-foreground truncate">{fullName || contact.email || 'Unnamed Contact'}</h1>
                  <p className="text-sm text-muted-foreground truncate">{contact.job_title || 'No title'}</p>
                </div>
              </div>
              <div className="flex gap-1 flex-shrink-0">
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${fullName || 'contact'}`} onClick={() => setEditOpen(true)}>
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  aria-label={`Delete ${fullName || 'contact'}`}
                  onClick={async () => {
                    const confirmed = await confirm({
                      title: 'Delete contact?',
                      description: 'This removes the contact and clears linked deals and activity records.',
                      confirmLabel: 'Delete contact',
                      destructive: true,
                    });
                    if (confirmed) deleteMutation.mutate();
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            <Badge variant="outline" className={cn('text-xs capitalize mb-4', statusColors[contact.status])}>
              {contact.status || 'unknown'}
            </Badge>

            <div className="space-y-3">
              {contact.email && (
                <a href={`mailto:${contact.email}`} className="flex items-center gap-3 text-sm text-muted-foreground hover:text-foreground transition-colors group">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <span className="truncate">{contact.email}</span>
                </a>
              )}
              {contact.phone && (
                <a href={`tel:${contact.phone}`} className="flex items-center gap-3 text-sm text-muted-foreground hover:text-foreground transition-colors group">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                    <Phone className="w-3.5 h-3.5" />
                  </div>
                  <span>{contact.phone}</span>
                </a>
              )}
              {contact.company && (
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Building2 className="w-3.5 h-3.5" />
                  </div>
                  <span>{contact.company}</span>
                </div>
              )}
              {contact.source && (
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                    <Globe className="w-3.5 h-3.5" />
                  </div>
                  <span className="capitalize">{contact.source.replace(/_/g, ' ')}</span>
                </div>
              )}
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                  <Calendar className="w-3.5 h-3.5" />
                </div>
                <span>Added {safeFormatDate(contact.created_date, 'MMM d, yyyy')}</span>
              </div>
            </div>

            {contact.notes && (
              <div className="mt-4 pt-4 border-t border-border">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Notes</p>
                <p className="text-sm text-card-foreground leading-relaxed whitespace-pre-wrap">{contact.notes}</p>
              </div>
            )}
          </div>

          {/* Financial Summary */}
          <div className="bg-card rounded-xl border border-border p-5">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-4">Financial Summary</h3>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Lifetime Value</span>
                <span className="text-sm font-bold text-card-foreground">{formatMoney(contact.lifetime_value || 0)}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Total Deals</span>
                <span className="text-sm font-bold text-card-foreground">{contactDeals.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Deals Won</span>
                <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{wonDeals.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Total Deal Value</span>
                <span className="text-sm font-bold text-card-foreground">{formatMoney(totalDealValue)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT - Deals + Activity */}
        <div className="lg:col-span-2 space-y-4">
          {/* Deals */}
          <div className="bg-card rounded-xl border border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-semibold text-card-foreground">Deals</h3>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" className="text-xs h-7" onClick={() => setDealDialogOpen(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1" />Add Deal
                </Button>
                <Button asChild variant="outline" size="sm" className="text-xs h-7">
                  <Link to="/deals">View All</Link>
                </Button>
              </div>
            </div>
            {contactDeals.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No deals linked to this contact yet.</p>
            ) : (
              <div className="space-y-2">
                {contactDeals.map((deal) => (
                  <Link
                    key={deal.id}
                    to="/deals"
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-sm font-medium text-card-foreground truncate">{deal.title}</p>
                      <p className="text-xs text-muted-foreground capitalize mt-0.5">
                        {deal.stage?.replace(/_/g, ' ') || 'discovery'} | {deal.probability ?? 0}% probability
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-card-foreground">{formatMoney(deal.value || 0)}</p>
                      {deal.expected_close_date && (
                        <p className="text-xs text-muted-foreground">{safeFormatDate(deal.expected_close_date, 'MMM d')}</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Activity Timeline */}
          <div className="bg-card rounded-xl border border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-semibold text-card-foreground">Activity Timeline</h3>
              <Button type="button" size="sm" variant="outline" className="text-xs h-7" onClick={() => setShowActivityForm((v) => !v)}>
                <Plus className="w-3.5 h-3.5 mr-1" />Log Activity
              </Button>
            </div>

            {showActivityForm && (
              <form onSubmit={handleAddActivity} className="mb-4 p-4 bg-muted/30 rounded-lg border border-border space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select value={activityType} onValueChange={setActivityType}>
                    <SelectTrigger className="h-8 text-xs" aria-label="Activity type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="note">Note</SelectItem>
                      <SelectItem value="call">Call</SelectItem>
                      <SelectItem value="email">Email</SelectItem>
                      <SelectItem value="meeting">Meeting</SelectItem>
                      <SelectItem value="task">Task</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    aria-label="Activity title"
                    className="h-8 text-xs"
                    placeholder="Title *"
                    value={activityTitle}
                    onChange={(e) => setActivityTitle(e.target.value)}
                    required
                  />
                </div>
                <Textarea
                  aria-label="Activity description"
                  className="text-xs min-h-[60px]"
                  placeholder="Description (optional)"
                  value={activityDesc}
                  onChange={(e) => setActivityDesc(e.target.value)}
                />
                <div className="flex gap-2 justify-end">
                  <Button type="button" size="sm" variant="outline" className="text-xs h-7" onClick={() => setShowActivityForm(false)}>Cancel</Button>
                  <Button type="submit" size="sm" className="text-xs h-7" disabled={!activityTitle.trim() || addActivityMutation.isPending}>
                    {addActivityMutation.isPending ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              </form>
            )}

            {contactActivities.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No activity logged yet. Log a call, email, or note above.</p>
            ) : (
              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {contactActivities.map((activity) => {
                  const cfg = activityTypeConfig[activity.type] || activityTypeConfig.note;
                  const Icon = cfg.icon;
                  return (
                    <div key={activity.id} className="flex gap-3 group">
                      <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5', cfg.bg)}>
                        <Icon className={cn('w-3.5 h-3.5', cfg.color)} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-card-foreground">{activity.title}</p>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {safeFormatDate(activity.created_date, 'MMM d, h:mm a')}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete activity ${activity.title}`}
                              className="h-6 w-6 text-muted-foreground hover:text-destructive opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity"
                              onClick={async () => {
                                const confirmed = await confirm({
                                  title: 'Delete activity?',
                                  description: `Remove "${activity.title}" from the activity timeline.`,
                                  confirmLabel: 'Delete activity',
                                  destructive: true,
                                });
                                if (confirmed) deleteActivityMutation.mutate(activity.id);
                              }}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>
                        {activity.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed whitespace-pre-wrap">{activity.description}</p>
                        )}
                        <span className="text-[10px] text-muted-foreground capitalize mt-0.5 inline-block">
                          {activity.type?.replace(/_/g, ' ')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ContactFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        contact={contact}
        isSaving={updateMutation.isPending}
        onSave={(data) => updateMutation.mutate(data)}
      />

      <DealFormDialog
        open={dealDialogOpen}
        onOpenChange={setDealDialogOpen}
        deal={null}
        defaultContact={{ id, name: fullName }}
        isSaving={createDealMutation.isPending}
        onSave={(data) => createDealMutation.mutate(data)}
      />
    </div>
  );
}
