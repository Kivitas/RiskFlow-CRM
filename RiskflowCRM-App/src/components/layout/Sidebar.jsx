import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Boxes,
  BriefcaseBusiness,
  ChevronLeft,
  ChevronRight,
  DatabaseZap,
  FileBarChart,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Settings,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBusiness } from '@/lib/BusinessContext';
import CurrencySelector from '@/components/shared/CurrencySelector';
import { useAuth } from '@/lib/AuthContext';
import AppLogo from '@/components/shared/AppLogo';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const navGroups = [
  {
    label: 'Overview',
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', path: '/', permission: 'dashboard.view' },
      { icon: FileBarChart, label: 'Reports', path: '/reports', permission: 'reports.view' },
    ],
  },
  {
    label: 'CRM',
    items: [
      { icon: Users, label: 'Contacts', path: '/contacts', permission: 'contacts.view' },
      { icon: TrendingUp, label: 'Deals', path: '/deals', permission: 'deals.view' },
      { icon: UserPlus, label: 'Onboarding', path: '/onboarding', permission: 'onboarding.view' },
      { icon: ShieldAlert, label: 'Risk Management', path: '/risk', permission: 'reports.view' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { icon: BriefcaseBusiness, label: 'Sales Ops', path: '/sales', permission: 'saleshub.view' },
      { icon: Boxes, label: 'Inventory', path: '/inventory', permission: 'inventory.view' },
      { icon: Truck, label: 'Procurement', path: '/procurement', permission: 'procurement.view' },
      { icon: Landmark, label: 'Accounting', path: '/accounting', permission: 'accounting.view' },
    ],
  },
  {
    label: 'System',
    items: [
      { icon: ShieldCheck, label: 'Workspace', path: '/workspace', permission: 'workspace.view' },
      { icon: DatabaseZap, label: 'Data Center', path: '/data-center', permission: 'workspace.view' },
      { icon: Settings, label: 'Settings', path: '/settings', permission: 'settings.view' },
    ],
  },
];

function getInitials(user) {
  const source = user?.full_name || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'U';
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

const footerButtonClass =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring';

/**
 * Sidebar renders in two variants:
 * - "desktop" (default): fixed rail, shown from the lg breakpoint up. Collapsible.
 * - "drawer": full-height navigation panel used inside the mobile slide-in drawer.
 */
export default function Sidebar({
  collapsed = false,
  setCollapsed,
  variant = 'desktop',
  onNavigate,
  onClose,
  badges = {},
}) {
  const location = useLocation();
  const { profile, requiresPassword, lockApp } = useBusiness();
  const { can, logout, user } = useAuth();

  const isDrawer = variant === 'drawer';
  const isCollapsed = collapsed && !isDrawer;
  const companyName = profile.companyName || 'RiskFlow CRM';
  const displayName = user?.full_name || user?.first_name || user?.email || 'Workspace User';
  const userRole = user?.role ? String(user.role).toUpperCase() : 'MEMBER';

  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.permission || can(item.permission)),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <TooltipProvider delayDuration={120}>
      <aside
        aria-label="Application sidebar"
        className={cn(
          'print-hidden flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
          isDrawer
            ? 'h-full w-[280px] max-w-[85vw]'
            : cn(
                'fixed left-0 top-0 z-40 hidden h-screen transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex',
                collapsed ? 'w-[72px]' : 'w-64'
              )
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-14 flex-shrink-0 items-center border-b border-sidebar-border px-3.5',
            isCollapsed ? 'justify-center' : 'justify-between gap-2.5'
          )}
        >
          {isCollapsed ? (
            <Link
              to="/"
              aria-label={companyName}
              className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <AppLogo src={profile.logoDataUrl} alt={companyName} className="h-8 w-8 rounded-lg ring-white/10" />
            </Link>
          ) : (
            <>
              <Link
                to="/"
                onClick={() => onNavigate?.()}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <AppLogo
                  src={profile.logoDataUrl}
                  alt={companyName}
                  className="h-8 w-8 flex-shrink-0 rounded-lg ring-white/10"
                />
                <div className="min-w-0">
                  <span className="block truncate text-sm font-semibold tracking-tight text-sidebar-accent-foreground">
                    {profile.companyName || 'RiskFlow'}
                  </span>
                  <span className="block text-[10px] font-medium uppercase tracking-[0.14em] text-sidebar-foreground/60">
                    Enterprise CRM
                  </span>
                </div>
              </Link>
              {isDrawer && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close navigation"
                  autoFocus
                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!isCollapsed ? (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/50">
                  {group.label}
                </p>
              ) : (
                <div className="mx-auto mb-1.5 h-px w-6 bg-sidebar-border" aria-hidden="true" />
              )}
              {group.items.map((item) => {
                const isActive =
                  location.pathname === item.path ||
                  (item.path !== '/' && location.pathname.startsWith(item.path));
                const badgeCount = Number(badges[item.path] || 0);
                const hasBadge = badgeCount > 0;

                const link = (
                  <Link
                    to={item.path}
                    aria-label={
                      isCollapsed
                        ? `${item.label}${hasBadge ? ` (${badgeCount} pending)` : ''}`
                        : undefined
                    }
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onNavigate?.()}
                    className={cn(
                      'group relative flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                      isCollapsed ? 'mx-auto h-10 w-10 justify-center' : 'gap-2.5 px-2.5 py-2',
                      isActive
                        ? 'bg-sidebar-primary text-sidebar-primary-foreground shadow-sm'
                        : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                    )}
                  >
                    <item.icon
                      className={cn(
                        'h-[17px] w-[17px] flex-shrink-0',
                        isActive ? 'text-sidebar-primary-foreground' : 'text-sidebar-foreground/80 group-hover:text-sidebar-accent-foreground'
                      )}
                      aria-hidden="true"
                    />
                    {!isCollapsed && (
                      <>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {hasBadge && (
                          <span
                            className={cn(
                              'ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold tabular-nums',
                              isActive
                                ? 'bg-white/20 text-white'
                                : item.path === '/inventory'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-primary/25 text-blue-200'
                            )}
                          >
                            {badgeCount > 99 ? '99+' : badgeCount}
                          </span>
                        )}
                      </>
                    )}
                    {isCollapsed && hasBadge && (
                      <span
                        className={cn(
                          'absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-sidebar',
                          item.path === '/inventory' ? 'bg-amber-400' : 'bg-blue-400'
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </Link>
                );

                if (!isCollapsed) {
                  return <React.Fragment key={item.path}>{link}</React.Fragment>;
                }

                return (
                  <Tooltip key={item.path}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right" className="flex items-center gap-2">
                      <span>{item.label}</span>
                      {hasBadge && (
                        <span className="rounded-full bg-primary-foreground/20 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                          {badgeCount}
                        </span>
                      )}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="flex-shrink-0 border-t border-sidebar-border p-2.5 space-y-2">
          {/* Drawer Currency Selector (on mobile, topbar hides currency) */}
          {isDrawer && (
            <div className="pb-1">
              <CurrencySelector compact />
            </div>
          )}

          {/* Compact User Status */}
          {!isCollapsed && (
            <div className="flex items-center gap-2.5 rounded-lg border border-sidebar-border bg-sidebar-accent/50 px-2.5 py-2">
              <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-sidebar-primary/20 text-[11px] font-semibold text-sidebar-accent-foreground">
                {getInitials(user)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-sidebar-accent-foreground">{displayName}</p>
                <p className="truncate text-[10px] font-medium tracking-wide text-sidebar-foreground/65">
                  {userRole} · Local workspace
                </p>
              </div>
            </div>
          )}

          <div className={cn('flex', isCollapsed ? 'flex-col items-center gap-1' : 'items-center gap-1')}>
            {!isDrawer && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setCollapsed?.(!collapsed)}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    aria-expanded={!collapsed}
                    className={cn(
                      footerButtonClass,
                      isCollapsed ? 'h-9 w-9 justify-center px-0' : 'flex-1'
                    )}
                  >
                    {collapsed ? (
                      <ChevronRight className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronLeft className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    )}
                    {!collapsed && <span>Collapse</span>}
                  </button>
                </TooltipTrigger>
                {isCollapsed && <TooltipContent side="right">Expand sidebar</TooltipContent>}
              </Tooltip>
            )}

            {requiresPassword && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={lockApp}
                    aria-label="Lock workspace"
                    className={cn(
                      'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                      isDrawer && 'w-auto gap-2 px-2.5 text-xs font-medium'
                    )}
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    {isDrawer && <span>Lock</span>}
                  </button>
                </TooltipTrigger>
                {!isDrawer && <TooltipContent side="right">Lock workspace</TooltipContent>}
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Sign out"
                  className={cn(
                    'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                    isDrawer && 'flex-1 gap-2 px-2.5 text-xs font-medium'
                  )}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {isDrawer && <span>Sign out</span>}
                </button>
              </TooltipTrigger>
              {!isDrawer && <TooltipContent side="right">Sign out</TooltipContent>}
            </Tooltip>
          </div>
        </div>
      </aside>
    </TooltipProvider>
  );
}
