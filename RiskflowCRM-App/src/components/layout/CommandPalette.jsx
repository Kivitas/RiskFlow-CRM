import React, { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import {
  Boxes,
  BriefcaseBusiness,
  Building2,
  DatabaseZap,
  FileBarChart,
  FilePlus2,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { crmClient } from '@/api/crmClient';
import { useAuth } from '@/lib/AuthContext';
import { useBusiness } from '@/lib/BusinessContext';

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/', icon: LayoutDashboard, permission: 'dashboard.view', keywords: 'home overview kpi' },
  { label: 'Contacts', path: '/contacts', icon: Users, permission: 'contacts.view', keywords: 'people leads customers' },
  { label: 'Deals', path: '/deals', icon: TrendingUp, permission: 'deals.view', keywords: 'pipeline opportunities sales' },
  { label: 'Onboarding', path: '/onboarding', icon: UserPlus, permission: 'onboarding.view', keywords: 'kyc clients intake' },
  { label: 'Risk Management', path: '/risk', icon: ShieldAlert, permission: 'reports.view', keywords: 'compliance assessments threats' },
  { label: 'Sales Ops', path: '/sales', icon: BriefcaseBusiness, permission: 'saleshub.view', keywords: 'quotes orders invoices' },
  { label: 'Inventory', path: '/inventory', icon: Boxes, permission: 'inventory.view', keywords: 'products stock warehouse sku' },
  { label: 'Procurement', path: '/procurement', icon: Truck, permission: 'procurement.view', keywords: 'suppliers purchase orders po' },
  { label: 'Accounting', path: '/accounting', icon: Landmark, permission: 'accounting.view', keywords: 'expenses ledger finance cashflow' },
  { label: 'Reports', path: '/reports', icon: FileBarChart, permission: 'reports.view', keywords: 'analytics export print' },
  { label: 'Workspace', path: '/workspace', icon: ShieldCheck, permission: 'workspace.view', keywords: 'approvals audit tasks' },
  { label: 'Data Center', path: '/data-center', icon: DatabaseZap, permission: 'workspace.view', keywords: 'backup restore import export' },
  { label: 'Settings', path: '/settings', icon: Settings, permission: 'settings.view', keywords: 'preferences users theme currency ai' },
];

const CREATE_ITEMS = [
  { label: 'New Contact', path: '/contacts?new=1', icon: Users, permission: 'contacts.manage' },
  { label: 'New Deal', path: '/deals?new=1', icon: TrendingUp, permission: 'deals.manage' },
  { label: 'New Quote', path: '/sales?tab=quotes&new=1', icon: FilePlus2, permission: 'saleshub.view' },
  { label: 'New Onboarding Client', path: '/onboarding?new=1', icon: UserPlus, permission: 'onboarding.manage' },
  { label: 'New Risk Assessment', path: '/risk?new=1', icon: ShieldAlert, permission: 'reports.view' },
  { label: 'New Product', path: '/inventory?new=1', icon: Boxes, permission: 'inventory.manage' },
  { label: 'New Purchase Order', path: '/procurement?new=1', icon: Truck, permission: 'procurement.manage' },
  { label: 'New Expense / Entry', path: '/accounting?new=1', icon: Landmark, permission: 'accounting.view' },
];

const contactLabel = (contact) =>
  [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim() ||
  contact.full_name ||
  contact.email ||
  'Unnamed Contact';

export default function CommandPalette({ open, onOpenChange, onOpenAI }) {
  const navigate = useNavigate();
  const { can, logout } = useAuth();
  const { requiresPassword, lockApp } = useBusiness();
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange?.(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const canContacts = can('contacts.view');
  const canDeals = can('deals.view');
  const canProducts = can('inventory.view');
  const canOnboarding = can('onboarding.view');
  const canRisks = can('reports.view');
  const canSuppliers = can('procurement.view');

  const { data: contacts = [] } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => crmClient.contacts.list(),
    enabled: open && canContacts,
    staleTime: 15_000,
  });

  const { data: deals = [] } = useQuery({
    queryKey: ['deals'],
    queryFn: () => crmClient.entities.Deal.list(),
    enabled: open && canDeals,
    staleTime: 15_000,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => crmClient.products.list(),
    enabled: open && canProducts,
    staleTime: 15_000,
  });

  const { data: onboardingClients = [] } = useQuery({
    queryKey: ['onboarding'],
    queryFn: () => crmClient.entities.OnboardingClient.list(),
    enabled: open && canOnboarding,
    staleTime: 15_000,
  });

  const { data: risks = [] } = useQuery({
    queryKey: ['risks'],
    queryFn: () => crmClient.entities.RiskAssessment.list(),
    enabled: open && canRisks,
    staleTime: 15_000,
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => crmClient.suppliers.list(),
    enabled: open && canSuppliers,
    staleTime: 15_000,
  });

  const runAction = useCallback(
    (fn) => {
      onOpenChange?.(false);
      fn();
    },
    [onOpenChange]
  );

  const visibleNav = NAV_ITEMS.filter((item) => !item.permission || can(item.permission));
  const visibleCreate = CREATE_ITEMS.filter((item) => !item.permission || can(item.permission));

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <DialogTitle className="sr-only">Command Palette</DialogTitle>
      <DialogDescription className="sr-only">
        Search pages, records, quick create actions, and workspace commands.
      </DialogDescription>
      <CommandInput placeholder="Search pages, contacts, deals, products, risks..." />
      <CommandList className="max-h-[380px]">
        <CommandEmpty>No matching commands or records found.</CommandEmpty>

        <CommandGroup heading="Navigation">
          {visibleNav.map((item) => (
            <CommandItem
              key={item.path}
              value={`nav ${item.label} ${item.keywords}`}
              onSelect={() => runAction(() => navigate(item.path))}
            >
              <item.icon className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{item.label}</span>
              <CommandShortcut>Go</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Quick Create">
          {visibleCreate.map((item) => (
            <CommandItem
              key={item.path}
              value={`create add ${item.label}`}
              onSelect={() => runAction(() => navigate(item.path))}
            >
              <Plus className="mr-2 h-4 w-4 text-primary" aria-hidden="true" />
              <span>{item.label}</span>
              <CommandShortcut>New</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>

        {contacts.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Contacts">
              {contacts.slice(0, 8).map((contact) => {
                const name = contactLabel(contact);
                return (
                  <CommandItem
                    key={`contact-${contact.id}`}
                    value={`contact ${name} ${contact.company || ''} ${contact.email || ''}`}
                    onSelect={() => runAction(() => navigate(`/contacts/${contact.id}`))}
                  >
                    <Users className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{name}</span>
                      {(contact.company || contact.email) && (
                        <span className="truncate text-xs text-muted-foreground">
                          {[contact.company, contact.email].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                    {contact.status && (
                      <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                        {contact.status}
                      </span>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}

        {deals.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Deals">
              {deals.slice(0, 8).map((deal) => (
                <CommandItem
                  key={`deal-${deal.id}`}
                  value={`deal ${deal.title || ''} ${deal.contact_name || ''} ${deal.stage || ''}`}
                  onSelect={() => runAction(() => navigate('/deals'))}
                >
                  <TrendingUp className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{deal.title || 'Untitled Deal'}</span>
                    {deal.contact_name && (
                      <span className="truncate text-xs text-muted-foreground">{deal.contact_name}</span>
                    )}
                  </div>
                  {deal.stage && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                      {String(deal.stage).replaceAll('_', ' ')}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {onboardingClients.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Onboarding Clients">
              {onboardingClients.slice(0, 6).map((client) => (
                <CommandItem
                  key={`onboarding-${client.id}`}
                  value={`onboarding kyc ${client.client_name || ''} ${client.company || ''} ${client.email || ''}`}
                  onSelect={() => runAction(() => navigate(`/onboarding/${client.id}`))}
                >
                  <UserPlus className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{client.client_name || 'Unnamed Client'}</span>
                    {client.company && (
                      <span className="truncate text-xs text-muted-foreground">{client.company}</span>
                    )}
                  </div>
                  {client.kyc_status && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                      {String(client.kyc_status).replaceAll('_', ' ')}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {products.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Products">
              {products.slice(0, 8).map((product) => (
                <CommandItem
                  key={`product-${product.id}`}
                  value={`product inventory sku ${product.name || ''} ${product.sku || ''} ${product.category || ''}`}
                  onSelect={() => runAction(() => navigate('/inventory'))}
                >
                  <Boxes className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{product.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[product.sku, product.warehouse_name].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <span className="ml-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                    Qty {product.stock_quantity ?? 0}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {risks.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Risks">
              {risks.slice(0, 6).map((risk) => (
                <CommandItem
                  key={`risk-${risk.id}`}
                  value={`risk compliance ${risk.title || ''} ${risk.category || ''} ${risk.severity || ''} ${risk.owner || ''}`}
                  onSelect={() => runAction(() => navigate('/risk'))}
                >
                  <ShieldAlert className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{risk.title}</span>
                    {(risk.category || risk.owner) && (
                      <span className="truncate text-xs capitalize text-muted-foreground">
                        {[risk.category, risk.owner].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                  {risk.severity && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                      {risk.severity}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {suppliers.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Suppliers">
              {suppliers.slice(0, 6).map((supplier) => (
                <CommandItem
                  key={`supplier-${supplier.id}`}
                  value={`supplier vendor procurement ${supplier.name || ''} ${supplier.contact_name || ''} ${supplier.category || ''}`}
                  onSelect={() => runAction(() => navigate('/procurement'))}
                >
                  <Building2 className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{supplier.name}</span>
                    {(supplier.contact_name || supplier.email) && (
                      <span className="truncate text-xs text-muted-foreground">
                        {[supplier.contact_name, supplier.email].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                  {supplier.category && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                      {supplier.category}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />

        <CommandGroup heading="Actions">
          <CommandItem
            value="open ai assistant copilot chat"
            onSelect={() =>
              runAction(() => {
                onOpenAI?.();
                window.dispatchEvent(new CustomEvent('riskflow:open-ai'));
              })
            }
          >
            <Sparkles className="mr-2 h-4 w-4 text-primary" aria-hidden="true" />
            <span>Open AI Assistant</span>
          </CommandItem>
          <CommandItem
            value="theme light mode appearance"
            onSelect={() => runAction(() => setTheme('light'))}
          >
            <Sun className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>Switch Theme: Light</span>
            {theme === 'light' && <CommandShortcut>Active</CommandShortcut>}
          </CommandItem>
          <CommandItem
            value="theme dark mode appearance"
            onSelect={() => runAction(() => setTheme('dark'))}
          >
            <Moon className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>Switch Theme: Dark</span>
            {theme === 'dark' && <CommandShortcut>Active</CommandShortcut>}
          </CommandItem>
          <CommandItem
            value="theme system mode appearance"
            onSelect={() => runAction(() => setTheme('system'))}
          >
            <Monitor className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>Switch Theme: System</span>
            {theme === 'system' && <CommandShortcut>Active</CommandShortcut>}
          </CommandItem>
          {requiresPassword && (
            <CommandItem value="lock workspace screen password" onSelect={() => runAction(() => lockApp())}>
              <Lock className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>Lock Workspace</span>
            </CommandItem>
          )}
          <CommandItem value="sign out log out exit" onSelect={() => runAction(() => logout())}>
            <LogOut className="mr-2 h-4 w-4 text-destructive" aria-hidden="true" />
            <span>Sign Out</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
