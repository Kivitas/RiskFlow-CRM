import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { formatDistanceToNow } from 'date-fns';
import {
  Bell,
  Boxes,
  CheckCheck,
  FilePlus2,
  Landmark,
  Lock,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sun,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import Sidebar from './Sidebar';
import CommandPalette from './CommandPalette';
import AIAssistantDrawer from '@/components/ai/AIAssistantDrawer';
import AppLogo from '@/components/shared/AppLogo';
import CurrencySelector from '@/components/shared/CurrencySelector';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { crmClient } from '@/api/crmClient';
import { useAuth } from '@/lib/AuthContext';
import { useBusiness } from '@/lib/BusinessContext';
import { cn } from '@/lib/utils';

const SIDEBAR_STORAGE_KEY = 'riskflow_crm_ui:sidebar_collapsed';
const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';

const PAGE_LABELS = {
  '/': 'Dashboard',
  '/contacts': 'Contacts',
  '/deals': 'Deals',
  '/onboarding': 'Onboarding',
  '/risk': 'Risk Management',
  '/sales': 'Sales Ops',
  '/inventory': 'Inventory',
  '/procurement': 'Procurement',
  '/accounting': 'Accounting',
  '/reports': 'Reports',
  '/workspace': 'Workspace',
  '/data-center': 'Data Center',
  '/settings': 'Settings',
};

const QUICK_CREATE_ITEMS = [
  { label: 'Contact', path: '/contacts?new=1', icon: Users, permission: 'contacts.manage' },
  { label: 'Deal', path: '/deals?new=1', icon: TrendingUp, permission: 'deals.manage' },
  { label: 'Quote', path: '/sales?tab=quotes&new=1', icon: FilePlus2, permission: 'saleshub.view' },
  { label: 'Sale', path: '/sales?new=1', icon: ShoppingCart, permission: 'saleshub.view' },
  { label: 'Expense', path: '/accounting?new=1', icon: Landmark, permission: 'accounting.view' },
  { label: 'Risk', path: '/risk?new=1', icon: ShieldAlert, permission: 'reports.view' },
  { label: 'Onboarding Client', path: '/onboarding?new=1', icon: UserPlus, permission: 'onboarding.manage' },
];

function readStoredCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function storeCollapsed(value) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, value ? 'true' : 'false');
  } catch {
    // Storage may be unavailable (private mode, blocked site data); ignore.
  }
}

function getInitials(user) {
  const source = user?.full_name || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'U';
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

function getNotificationRoute(notification) {
  const text = `${notification.title || ''} ${notification.message || ''}`.toLowerCase();
  if (text.includes('approval') || text.includes('request')) return '/workspace';
  if (text.includes('stock') || text.includes('inventory') || text.includes('product')) return '/inventory';
  if (text.includes('risk') || text.includes('compliance')) return '/risk';
  if (text.includes('deal') || text.includes('pipeline')) return '/deals';
  if (text.includes('onboard') || text.includes('kyc')) return '/onboarding';
  if (text.includes('purchase') || text.includes('supplier')) return '/procurement';
  if (text.includes('expense') || text.includes('payment') || text.includes('invoice')) return '/accounting';
  return null;
}

const notificationTone = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  error: 'bg-rose-500',
  info: 'bg-sky-500',
};

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reduceMotion = useReducedMotion();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { profile, requiresPassword, lockApp } = useBusiness();
  const { can, logout, user } = useAuth();

  const [collapsed, setCollapsed] = useState(readStoredCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const menuButtonRef = useRef(null);
  const drawerRef = useRef(null);

  const companyName = profile.companyName || 'RiskFlow';
  const displayName = user?.full_name || user?.first_name || user?.email || 'User';
  const segment = `/${location.pathname.split('/')[1] ?? ''}`;
  const currentPageLabel = PAGE_LABELS[segment] || 'Workspace';

  const canWorkspace = can('workspace.view');
  const canInventory = can('inventory.view');

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => crmClient.notifications.list('-created_date', 20),
    staleTime: 10_000,
  });

  const { data: approvals = [] } = useQuery({
    queryKey: ['approvals'],
    queryFn: () => crmClient.approvals.list(),
    enabled: canWorkspace,
    staleTime: 15_000,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => crmClient.products.list(),
    enabled: canInventory,
    staleTime: 15_000,
  });

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );

  const sidebarBadges = useMemo(() => {
    const pendingApprovals = canWorkspace
      ? approvals.filter((item) => item.status === 'pending').length
      : 0;
    const lowStockCount = canInventory
      ? products.filter((item) => Number(item.stock_quantity || 0) <= Number(item.reorder_level ?? 0)).length
      : 0;
    return {
      '/workspace': pendingApprovals,
      '/inventory': lowStockCount,
    };
  }, [approvals, canInventory, canWorkspace, products]);

  const markAllReadMutation = useMutation({
    mutationFn: () => crmClient.notifications.markAllRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markOneReadMutation = useMutation({
    mutationFn: (id) => crmClient.notifications.markRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    storeCollapsed(collapsed);
  }, [collapsed]);

  // Close the drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Close the drawer if the viewport grows to the desktop layout.
  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const onChange = (event) => {
      if (event.matches) setMobileOpen(false);
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // While the drawer is open (aria-modal): Escape closes it, Tab stays inside it, and body scroll is locked.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusables = drawerRef.current.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const insideDrawer = drawerRef.current.contains(active);
      if (event.shiftKey && (active === first || !insideDrawer)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !insideDrawer)) {
        event.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const closeDrawer = useCallback(() => {
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  const handleOpenAI = useCallback(() => {
    window.dispatchEvent(new CustomEvent('riskflow:open-ai'));
  }, []);

  const visibleQuickCreate = QUICK_CREATE_ITEMS.filter(
    (item) => !item.permission || can(item.permission)
  );

  const drawerSlide = reduceMotion ? { x: 0 } : { x: '-100%' };
  const ThemeIcon = resolvedTheme === 'dark' ? Moon : Sun;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="print-hidden sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar (lg and up) */}
      <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} badges={sidebarBadges} />

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <React.Fragment key="mobile-nav">
            <motion.div
              key="backdrop"
              aria-hidden="true"
              onClick={closeDrawer}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
              className="print-hidden fixed inset-0 z-40 bg-background/70 backdrop-blur-sm lg:hidden"
            />
            <motion.div
              key="drawer"
              ref={drawerRef}
              id="app-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              initial={drawerSlide}
              animate={{ x: 0 }}
              exit={drawerSlide}
              transition={{ duration: reduceMotion ? 0 : 0.22, ease: 'easeOut' }}
              className="print-hidden fixed inset-y-0 left-0 z-50 lg:hidden"
            >
              <Sidebar
                variant="drawer"
                onClose={closeDrawer}
                onNavigate={closeDrawer}
                badges={sidebarBadges}
              />
            </motion.div>
          </React.Fragment>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div
        className={cn(
          'flex min-h-screen min-w-0 flex-col transition-[margin] duration-200 ease-out motion-reduce:transition-none',
          collapsed ? 'lg:ml-[72px]' : 'lg:ml-64'
        )}
      >
        {/* Unified Sticky Topbar (Mobile + Desktop) */}
        <header className="print-hidden sticky top-0 z-30 flex h-14 flex-shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md lg:px-6">
          {/* Left: Hamburger / Breadcrumb / Search Trigger */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              aria-controls="app-drawer"
              onClick={() => setMobileOpen(true)}
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <AppLogo src={profile.logoDataUrl} alt="" className="h-7 w-7 flex-shrink-0 rounded-md" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                {companyName}
              </span>
            </div>

            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <span className="truncate text-sm font-medium text-foreground">{currentPageLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open command palette"
              className="ml-auto hidden h-8 w-full max-w-[260px] items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-2 sm:flex"
            >
              <Search className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate text-left">Search anything...</span>
              <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground md:inline-block">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Right: Actions */}
          <div className="flex flex-shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Mobile search trigger */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Search workspace"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Quick Create Dropdown */}
            {visibleQuickCreate.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Quick create"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">New</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Quick Create
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {visibleQuickCreate.map((item) => (
                    <DropdownMenuItem
                      key={item.path}
                      onSelect={() => navigate(item.path)}
                      className="cursor-pointer"
                    >
                      <item.icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <span>{item.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* Currency Selector (desktop/tablet topbar) */}
            <CurrencySelector variant="topbar" className="hidden md:block" />

            {/* Notifications Bell */}
            <Popover open={notifOpen} onOpenChange={setNotifOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground tabular-nums ring-2 ring-background">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 overflow-hidden p-0 sm:w-96">
                <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Notifications</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                    </p>
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllReadMutation.mutate()}
                      disabled={markAllReadMutation.isPending}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark all read</span>
                    </button>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-border/70">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <Bell className="mx-auto mb-2 h-6 w-6 text-muted-foreground/50" aria-hidden="true" />
                      <p className="text-sm font-medium text-foreground">No notifications yet</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Alerts for approvals, stock levels, and risks appear here.
                      </p>
                    </div>
                  ) : (
                    notifications.slice(0, 12).map((notification) => {
                      const route = getNotificationRoute(notification);
                      const dotColor = notificationTone[notification.type] || notificationTone.info;
                      let timeLabel = '';
                      if (notification.created_date) {
                        try {
                          timeLabel = formatDistanceToNow(new Date(notification.created_date), { addSuffix: true });
                        } catch {
                          timeLabel = '';
                        }
                      }
                      return (
                        <button
                          key={notification.id}
                          type="button"
                          onClick={() => {
                            if (!notification.read) {
                              markOneReadMutation.mutate(notification.id);
                            }
                            if (route) {
                              setNotifOpen(false);
                              navigate(route);
                            }
                          }}
                          className={cn(
                            'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50',
                            !notification.read && 'bg-primary/[0.04]'
                          )}
                        >
                          <span
                            className={cn('mt-1.5 h-2 w-2 flex-shrink-0 rounded-full', dotColor, notification.read && 'opacity-40')}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p
                                className={cn(
                                  'truncate text-xs text-foreground',
                                  notification.read ? 'font-medium' : 'font-semibold'
                                )}
                              >
                                {notification.title}
                              </p>
                              {timeLabel && (
                                <span className="flex-shrink-0 text-[10px] text-muted-foreground">
                                  {timeLabel}
                                </span>
                              )}
                            </div>
                            {notification.message && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                                {notification.message}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3 py-2 text-[11px] font-medium">
                  {canWorkspace && (
                    <Link
                      to="/workspace"
                      onClick={() => setNotifOpen(false)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      <span>Workspace</span>
                    </Link>
                  )}
                  {canInventory && (
                    <Link
                      to="/inventory"
                      onClick={() => setNotifOpen(false)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <Boxes className="h-3 w-3" aria-hidden="true" />
                      <span>Inventory</span>
                    </Link>
                  )}
                  <Link
                    to="/risk"
                    onClick={() => setNotifOpen(false)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    <span>Risks</span>
                  </Link>
                </div>
              </PopoverContent>
            </Popover>

            {/* Theme Toggle */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Toggle color theme"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ThemeIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem onSelect={() => setTheme('light')} className="cursor-pointer justify-between">
                  <span className="flex items-center gap-2">
                    <Sun className="h-4 w-4" aria-hidden="true" />
                    Light
                  </span>
                  {theme === 'light' && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setTheme('dark')} className="cursor-pointer justify-between">
                  <span className="flex items-center gap-2">
                    <Moon className="h-4 w-4" aria-hidden="true" />
                    Dark
                  </span>
                  {theme === 'dark' && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setTheme('system')} className="cursor-pointer justify-between">
                  <span className="flex items-center gap-2">
                    <Monitor className="h-4 w-4" aria-hidden="true" />
                    System
                  </span>
                  {theme === 'system' && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* User Profile Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Account menu"
                  className="flex h-8 items-center gap-2 rounded-lg border border-border bg-background pl-1 pr-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-[10px] font-semibold text-primary">
                    {getInitials(user)}
                  </span>
                  <span className="hidden max-w-[110px] truncate sm:inline">{displayName}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
                      <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {user?.role || 'user'}
                      </span>
                    </div>
                    {user?.email && (
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    )}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {can('settings.view') && (
                  <DropdownMenuItem onSelect={() => navigate('/settings')} className="cursor-pointer">
                    <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span>Settings</span>
                  </DropdownMenuItem>
                )}
                {canWorkspace && (
                  <DropdownMenuItem onSelect={() => navigate('/workspace')} className="cursor-pointer">
                    <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span>Workspace</span>
                  </DropdownMenuItem>
                )}
                {requiresPassword && (
                  <DropdownMenuItem onSelect={() => lockApp()} className="cursor-pointer">
                    <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span>Lock Workspace</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => logout()}
                  className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          <motion.div
            key={location.pathname}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="mx-auto max-w-[1600px] px-4 pt-4 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8"
          >
            <Outlet />
          </motion.div>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} onOpenAI={handleOpenAI} />
      <div className="print-hidden">
        <AIAssistantDrawer />
      </div>
    </div>
  );
}
