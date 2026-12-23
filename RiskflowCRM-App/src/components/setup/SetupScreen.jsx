import React, { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, MapPin, Moon, Phone, Sun, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useBusiness } from '@/lib/BusinessContext';
import { useAuth } from '@/lib/AuthContext';
import { crmClient } from '@/api/crmClient';
import AppLogo from '@/components/shared/AppLogo';
import { toast } from '@/components/ui/use-toast';

const MIN_ADMIN_PASSWORD_LENGTH = 8;
const MAX_LOGO_BYTES = 250 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const getOriginUrl = () => (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');

const getPasswordStrength = (password) => {
  if (!password) {
    return null;
  }
  let score = 0;
  if (password.length >= MIN_ADMIN_PASSWORD_LENGTH) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 1 || password.length < 6) {
    return { level: 1, label: 'Weak', barClass: 'bg-destructive', textClass: 'text-destructive' };
  }
  if (score === 2) {
    return { level: 2, label: 'Fair', barClass: 'bg-amber-500', textClass: 'text-amber-600 dark:text-amber-400' };
  }
  if (score === 3) {
    return { level: 3, label: 'Good', barClass: 'bg-primary', textClass: 'text-primary' };
  }
  return { level: 4, label: 'Strong', barClass: 'bg-emerald-500', textClass: 'text-emerald-600 dark:text-emerald-400' };
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the logo file. Try a different image.'));
    reader.readAsDataURL(file);
  });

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

const PasswordToggle = ({ shown, onToggle, label }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={shown ? `Hide ${label}` : `Show ${label}`}
    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
  </button>
);

export default function SetupScreen() {
  const { saveProfile } = useBusiness();
  const { checkAppState } = useAuth();
  const [form, setForm] = useState({
    companyName: '',
    companyEmail: '',
    companyPhone: '',
    companyAddress: '',
    appPassword: '',
    adminName: 'Admin',
    adminEmail: '',
    adminPassword: '',
    confirmAdminPassword: '',
  });
  const [logoPreview, setLogoPreview] = useState('');
  const [logoError, setLogoError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showAppPassword, setShowAppPassword] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [showConfirmAdminPassword, setShowConfirmAdminPassword] = useState(false);
  const [loadDemoData, setLoadDemoData] = useState(false);

  const originUrl = getOriginUrl();
  const passwordStrength = getPasswordStrength(form.adminPassword);
  const passwordsEntered = Boolean(form.confirmAdminPassword);
  const passwordsMismatch = passwordsEntered && form.adminPassword !== form.confirmAdminPassword;
  const passwordsMatch = passwordsEntered && form.adminPassword === form.confirmAdminPassword;

  const updateField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
    setFormError('');
  };

  const handleLogoChange = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    setLogoError('');
    if (!file) {
      return;
    }

    if (!file.type || !file.type.startsWith('image/')) {
      setLogoError('Please select a valid image file (PNG, JPG, WebP, or SVG).');
      input.value = '';
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo must be 250 KB or smaller. Choose a smaller image.');
      input.value = '';
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setLogoPreview(dataUrl);
    } catch (error) {
      setLogoError(error.message || 'Could not read the logo file.');
      input.value = '';
    }
  };

  const validate = () => {
    const companyEmail = form.companyEmail.trim();
    if (companyEmail && !EMAIL_PATTERN.test(companyEmail)) {
      return 'Enter a valid company email address, or leave it blank.';
    }
    if (!EMAIL_PATTERN.test(form.adminEmail.trim())) {
      return 'Enter a valid admin login email address.';
    }
    if (form.adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
      return `Admin login password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`;
    }
    if (form.adminPassword !== form.confirmAdminPassword) {
      return 'Admin login passwords do not match.';
    }
    if (logoError) {
      return logoError;
    }
    return '';
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }

    setIsSaving(true);
    setFormError('');
    try {
      // saveProfile hashes the lock password and writes the profile before resolving,
      // so checkAppState sees the new profile in storage.
      await saveProfile({
        companyName: form.companyName.trim(),
        companyEmail: form.companyEmail.trim(),
        companyPhone: form.companyPhone,
        companyAddress: form.companyAddress,
        appPassword: form.appPassword,
        adminName: form.adminName.trim(),
        adminEmail: form.adminEmail.trim().toLowerCase(),
        adminPassword: form.adminPassword,
        logoDataUrl: logoPreview,
      });

      if (loadDemoData) {
        try {
          await crmClient.seedDemoData();
        } catch (seedError) {
          toast({
            title: 'Sample data skipped',
            description: seedError?.message || 'Workspace was created, but sample demo records could not be loaded.',
            variant: 'destructive',
          });
        }
      }

      await checkAppState();
    } catch (error) {
      setFormError(error.message || 'Could not save the workspace. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,hsl(var(--primary)/0.08),transparent_55%)]"
      />
      <ThemeToggle />

      <div className="relative z-10 w-full max-w-5xl grid lg:grid-cols-[0.9fr_1.1fr] overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-foreground/5">
        <div className="relative flex flex-col justify-between overflow-hidden bg-sidebar p-8 lg:p-10 text-sidebar-foreground">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,hsl(var(--primary)/0.28),transparent_55%)]"
          />
          <div className="relative">
            <AppLogo className="mb-7 h-16 w-16 rounded-xl" />
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sidebar-primary mb-2">
              RiskFlow CRM
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white mb-3">
              Set up your workspace
            </h1>
            <p className="text-sm leading-6 text-sidebar-foreground/85 max-w-md">
              Create the first admin account and business profile. All records stay stored locally on this browser origin.
            </p>
            <div className="mt-8 space-y-3 text-sm text-sidebar-foreground/90">
              {[
                'Company branding on invoices and exports',
                'Local admin login and optional workspace lock',
                'Data stays in this browser unless exported',
              ].map((item) => (
                <div key={item} className="flex items-center gap-3">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sidebar-primary" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="relative mt-8 text-xs text-sidebar-foreground/65">
            Privacy-first local workspace · Zero external database required
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 lg:p-9 space-y-4">
          <div className="mb-1">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">Workspace details</h2>
            <p className="text-xs text-muted-foreground">Fields marked with * are required.</p>
          </div>

          <div>
            <Label htmlFor="setup-company-name">Company Name *</Label>
            <Input id="setup-company-name" className="mt-1.5" autoComplete="organization" value={form.companyName} onChange={updateField('companyName')} required />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="setup-company-email">Company Email</Label>
              <div className="relative mt-1.5">
                <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input id="setup-company-email" type="email" className="pl-9" autoComplete="email" value={form.companyEmail} onChange={updateField('companyEmail')} />
              </div>
            </div>
            <div>
              <Label htmlFor="setup-company-phone">Phone</Label>
              <div className="relative mt-1.5">
                <Phone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input id="setup-company-phone" type="tel" className="pl-9" autoComplete="tel" value={form.companyPhone} onChange={updateField('companyPhone')} />
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="setup-admin-name">Admin Name *</Label>
              <Input id="setup-admin-name" className="mt-1.5" autoComplete="name" value={form.adminName} onChange={updateField('adminName')} required />
            </div>
            <div>
              <Label htmlFor="setup-admin-email">Admin Login Email *</Label>
              <Input id="setup-admin-email" type="email" className="mt-1.5" autoComplete="username" value={form.adminEmail} onChange={updateField('adminEmail')} required />
            </div>
          </div>

          <div>
            <Label htmlFor="setup-address">Address</Label>
            <div className="relative mt-1.5">
              <MapPin className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
              <Textarea id="setup-address" className="pl-9 min-h-[76px]" autoComplete="street-address" value={form.companyAddress} onChange={updateField('companyAddress')} />
            </div>
          </div>

          <div>
            <span className="text-sm font-medium leading-none text-foreground">Logo</span>
            <label
              htmlFor="setup-logo"
              className="mt-1.5 flex items-center gap-4 rounded-xl border border-dashed border-border bg-muted/40 p-3.5 cursor-pointer transition-colors hover:bg-muted/70 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-card"
            >
              <div className="w-12 h-12 shrink-0 rounded-xl bg-primary/10 flex items-center justify-center overflow-hidden ring-1 ring-border">
                {logoPreview ? (
                  <img src={logoPreview} alt="Logo preview" className="w-full h-full object-cover" />
                ) : (
                  <img
                    src="/riskflow-logo.png"
                    alt="RiskFlow CRM"
                    className="w-full h-full object-cover"
                    onError={(event) => {
                      event.currentTarget.src = '/riskflow-logo.svg';
                    }}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <Upload className="h-3.5 w-3.5 text-muted-foreground" />
                  {logoPreview ? 'Replace logo' : 'Upload logo'}
                </p>
                <p className="text-xs text-muted-foreground">PNG, JPG, WebP, or SVG, up to 250 KB</p>
              </div>
              <input
                id="setup-logo"
                type="file"
                className="sr-only"
                accept="image/*"
                onChange={handleLogoChange}
              />
            </label>
            {logoError && (
              <p role="alert" className="mt-1.5 text-xs text-destructive">
                {logoError}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="setup-app-password">Workspace Lock Password (optional)</Label>
            <div className="relative mt-1.5">
              <LockKeyhole className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="setup-app-password"
                type={showAppPassword ? 'text' : 'password'}
                className="pl-9 pr-10"
                autoComplete="new-password"
                value={form.appPassword}
                onChange={updateField('appPassword')}
                placeholder="Leave blank to skip screen lock"
              />
              <PasswordToggle shown={showAppPassword} onToggle={() => setShowAppPassword((shown) => !shown)} label="lock password" />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="setup-admin-password">Admin Login Password *</Label>
              <div className="relative mt-1.5">
                <Input
                  id="setup-admin-password"
                  type={showAdminPassword ? 'text' : 'password'}
                  className="pr-10"
                  autoComplete="new-password"
                  minLength={MIN_ADMIN_PASSWORD_LENGTH}
                  value={form.adminPassword}
                  onChange={updateField('adminPassword')}
                  placeholder={`At least ${MIN_ADMIN_PASSWORD_LENGTH} characters`}
                  required
                />
                <PasswordToggle shown={showAdminPassword} onToggle={() => setShowAdminPassword((shown) => !shown)} label="admin password" />
              </div>
              {passwordStrength && (
                <div className="mt-2 space-y-1" aria-live="polite">
                  <div className="flex gap-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((segment) => (
                      <div
                        key={segment}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          segment <= passwordStrength.level ? passwordStrength.barClass : 'bg-muted'
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-medium ${passwordStrength.textClass}`}>
                    Strength: {passwordStrength.label}
                  </p>
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="setup-confirm-admin-password">Confirm Admin Password *</Label>
              <div className="relative mt-1.5">
                <Input
                  id="setup-confirm-admin-password"
                  type={showConfirmAdminPassword ? 'text' : 'password'}
                  className="pr-10"
                  autoComplete="new-password"
                  value={form.confirmAdminPassword}
                  onChange={updateField('confirmAdminPassword')}
                  aria-invalid={passwordsMismatch}
                  required
                />
                <PasswordToggle
                  shown={showConfirmAdminPassword}
                  onToggle={() => setShowConfirmAdminPassword((shown) => !shown)}
                  label="confirm admin password"
                />
              </div>
              {passwordsMismatch && (
                <p role="alert" className="mt-2 text-[11px] font-medium text-destructive">
                  Passwords do not match.
                </p>
              )}
              {passwordsMatch && (
                <p className="mt-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  Passwords match.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-primary/5 p-3.5">
            <Checkbox
              id="setup-load-demo"
              checked={loadDemoData}
              onCheckedChange={(checked) => setLoadDemoData(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor="setup-load-demo" className="cursor-pointer text-sm font-medium text-foreground">
                Load sample demo workspace
              </Label>
              <p className="text-xs text-muted-foreground">
                Pre-populate realistic contacts, deals, inventory, orders, and risk records to explore right away.
              </p>
            </div>
          </div>

          {formError && (
            <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={isSaving}>
            {isSaving ? 'Creating workspace...' : 'Save and Open Workspace'}
          </Button>

          <p className="text-xs leading-5 text-muted-foreground">
            After setup, reopen the app at the same URL
            {originUrl ? (
              <>
                {' '}(<span className="font-mono text-foreground/80">{originUrl}</span>)
              </>
            ) : null}{' '}
            so the browser uses the same local storage origin.
          </p>
        </form>
      </div>
    </div>
  );
}
