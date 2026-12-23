import React, { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Eye, EyeOff, LockKeyhole, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBusiness } from '@/lib/BusinessContext';
import { crmClient } from '@/api/crmClient';
import AppLogo from '@/components/shared/AppLogo';

const RESET_CONFIRM_WORD = 'RESET';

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

export default function LockScreen() {
  const { profile, unlockApp } = useBusiness();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  // Forgotten lock password: the only way forward is to erase the workspace. The lock cannot be
  // bypassed here, so this path requires typing RESET to confirm.
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const [resetError, setResetError] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  const openResetPanel = () => {
    setIsResetOpen((open) => !open);
    setResetInput('');
    setResetError('');
  };

  const handleResetWorkspace = async (event) => {
    event.preventDefault();
    if (resetInput.trim() !== RESET_CONFIRM_WORD) {
      setResetError(`Type ${RESET_CONFIRM_WORD} to confirm.`);
      return;
    }

    setIsResetting(true);
    try {
      await crmClient.backups.secureErase({ passes: 1 });
      window.location.reload();
    } catch (resetFailure) {
      setResetError(resetFailure.message || 'Could not erase the workspace.');
      setIsResetting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setIsChecking(true);
    try {
      const result = await unlockApp(password);
      if (!result.ok) {
        setError(result.message);
        return;
      }

      setError('');
      setPassword('');
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.08),transparent_55%)]"
      />
      <ThemeToggle />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-border bg-card shadow-xl shadow-foreground/5 p-8 text-center">
        <AppLogo src={profile.logoDataUrl} alt={profile.companyName || 'RiskFlow CRM'} className="mx-auto mb-5 h-16 w-16 rounded-xl" />
        <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
          <LockKeyhole className="h-3.5 w-3.5" />
          Workspace locked
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{profile.companyName || 'Workspace Locked'}</h1>
        <p className="text-sm text-muted-foreground mt-2 mb-6">Enter the workspace lock password to continue.</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Label htmlFor="lock-password" className="sr-only">Workspace lock password</Label>
          <div className="relative">
            <LockKeyhole className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="lock-password"
              type={showPassword ? 'text' : 'password'}
              className="pl-9 pr-10"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError('');
              }}
              placeholder="Workspace lock password"
              autoFocus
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
          {error ? (
            <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={isChecking}>
            {isChecking ? 'Checking...' : 'Unlock App'}
          </Button>
        </form>

        <div className="mt-6 border-t border-border pt-4 text-left">
          <button
            type="button"
            onClick={openResetPanel}
            className="text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
            aria-expanded={isResetOpen}
          >
            Forgot the lock password?
          </button>

          {isResetOpen && (
            <form onSubmit={handleResetWorkspace} className="mt-3 space-y-3 rounded-xl border border-border bg-muted/40 p-3.5">
              <p className="text-xs leading-5 text-muted-foreground">
                This permanently erases all data stored in this browser, then opens the sign-up screen.
              </p>
              <Label htmlFor="lock-reset-confirm" className="text-xs text-foreground">
                Type {RESET_CONFIRM_WORD} to continue
              </Label>
              <Input
                id="lock-reset-confirm"
                type="text"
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
      </div>
    </div>
  );
}
