import React, { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Eye, EyeOff, LockKeyhole, Mail, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBusiness } from '@/lib/BusinessContext';
import { useAuth } from '@/lib/AuthContext';
import { crmClient } from '@/api/crmClient';
import AppLogo from '@/components/shared/AppLogo';

const RESET_CONFIRM_WORD = 'RESET';

const getOriginHost = () => (typeof window !== 'undefined' && window.location?.host ? window.location.host : '');

const ThemeToggle = () => {
  const themeContext = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || typeof themeContext?.setTheme !== 'function') {
    return null;
  }

  const isDark = (themeContext.resolvedTheme ?? themeContext.theme) === 'dark';

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={() => themeContext.setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="fixed right-4 top-4 z-20 h-9 w-9 rounded-full border-border bg-card/80 text-muted-foreground shadow-sm backdrop-blur-sm hover:bg-card hover:text-foreground"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </Button>
  );
};

export default function LoginScreen() {
  const { profile, requiresPassword, verifyAppLockPassword } = useBusiness();
  const { login, authError, isLoadingAuth, clearAuthError } = useAuth();
  const [email, setEmail] = useState(profile.adminEmail || profile.companyEmail || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const [resetError, setResetError] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  const originHost = getOriginHost();

  const handleSubmit = async (event) => {
    event.preventDefault();
    await login(email, password);
    setPassword('');
  };

  const openResetPanel = () => {
    setIsResetOpen((open) => !open);
    setResetInput('');
    setResetError('');
  };

  // Erasing the workspace needs the typed word RESET, or the app lock password when one is set.
  // RESET is always accepted so a forgotten lock password cannot block the reset path (LockScreen
  // offers the same RESET-only reset).
  const handleResetWorkspace = async (event) => {
    event.preventDefault();
    setResetError('');

    const typedReset = resetInput.trim() === RESET_CONFIRM_WORD;
    if (!typedReset) {
      if (!requiresPassword) {
        setResetError(`Type ${RESET_CONFIRM_WORD} to confirm.`);
        return;
      }
      const allowed = await verifyAppLockPassword(resetInput);
      if (!allowed) {
        setResetError(`Incorrect app lock password. Type ${RESET_CONFIRM_WORD} to erase without it.`);
        return;
      }
    }

    setIsResetting(true);
    try {
      await crmClient.backups.secureErase({ passes: 1 });
      window.location.reload();
    } catch (error) {
      setResetError(error.message || 'Could not erase the workspace.');
      setIsResetting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.08),transparent_55%)]"
      />
      <ThemeToggle />

      <div className="relative z-10 w-full max-w-4xl grid lg:grid-cols-[1.05fr_0.95fr] overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-foreground/5">
        <div className="relative flex flex-col justify-between overflow-hidden bg-sidebar p-8 lg:p-10 text-sidebar-foreground">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,hsl(var(--primary)/0.28),transparent_55%)]"
          />
          <div className="relative">
            <AppLogo src={profile.logoDataUrl} alt={profile.companyName || 'RiskFlow CRM'} className="mb-7 h-16 w-16 rounded-xl" />
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sidebar-primary mb-2">
              RiskFlow CRM
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white mb-3">
              {profile.companyName || 'RiskFlow CRM'}
            </h1>
            <p className="text-sm leading-6 text-sidebar-foreground/85 max-w-md">
              Sign in with your team account to access CRM, sales, inventory, procurement, and finance records.
            </p>
          </div>
          <p className="relative mt-8 text-xs text-sidebar-foreground/65">
            Local-first workspace · Data encrypted & stored in your browser
          </p>
        </div>

        <div className="p-7 sm:p-8 lg:p-10 space-y-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">Welcome back</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Enter your credentials to continue.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="login-email">Email</Label>
              <div className="relative mt-1.5">
                <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  className="pl-9"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearAuthError();
                  }}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="login-password">Password</Label>
              <div className="relative mt-1.5">
                <LockKeyhole className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  className="pl-9 pr-10"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    clearAuthError();
                  }}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {authError?.message && authError.type !== 'auth_required' && (
              <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {authError.message}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={isLoadingAuth}>
              {isLoadingAuth ? 'Signing In...' : 'Sign In'}
            </Button>
          </form>

          <div className="border-t border-border pt-4">
            <button
              type="button"
              onClick={openResetPanel}
              className="text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
              aria-expanded={isResetOpen}
            >
              Create a new workspace instead
            </button>

            {isResetOpen && (
              <form onSubmit={handleResetWorkspace} className="mt-3 space-y-3 rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs leading-5 text-muted-foreground">
                  This permanently erases all data stored in this browser, then opens the sign-up screen.
                </p>
                <Label htmlFor="reset-confirm" className="text-xs text-foreground">
                  {requiresPassword
                    ? `Enter your app lock password, or type ${RESET_CONFIRM_WORD}, to continue`
                    : `Type ${RESET_CONFIRM_WORD} to continue`}
                </Label>
                <Input
                  id="reset-confirm"
                  type={requiresPassword ? 'password' : 'text'}
                  autoComplete="off"
                  value={resetInput}
                  onChange={(event) => {
                    setResetInput(event.target.value);
                    setResetError('');
                  }}
                />
                {resetError && <p role="alert" className="text-xs text-destructive">{resetError}</p>}
                <div className="flex items-center gap-3">
                  <Button type="submit" variant="destructive" size="sm" disabled={isResetting || !resetInput}>
                    {isResetting ? 'Erasing...' : 'Erase and start over'}
                  </Button>
                  <button
                    type="button"
                    onClick={openResetPanel}
                    className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>

          <p className="text-xs leading-5 text-muted-foreground">
            Use the same URL every time
            {originHost ? (
              <>
                {' '}(<span className="font-mono text-foreground/80">{originHost}</span>)
              </>
            ) : null}{' '}
            so local browser data stays on one origin.
          </p>
        </div>
      </div>
    </div>
  );
}
