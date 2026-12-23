import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import {
  Bot,
  BrainCircuit,
  Check,
  Copy,
  KeyRound,
  Lock,
  MessageSquarePlus,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  WandSparkles,
} from 'lucide-react';
import { useBusiness } from '@/lib/BusinessContext';
import { useAuth } from '@/lib/AuthContext';
import { getAiProviderConfig, sendAiMessage } from '@/lib/aiClient';
import { useCurrency } from '@/lib/CurrencyContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';

const CHAT_HISTORY_STORAGE_KEY = 'riskflow_crm:ai_chat_history';
const MAX_PERSISTED_MESSAGES = 40;

const starterMessages = {
  focus: [
    'Which deals need attention this week?',
    'Summarize low stock and approvals.',
    'Where is cashflow getting blocked?',
  ],
  general: [
    'Draft a professional follow-up email.',
    'Explain gross margin in simple terms.',
    'Help me brainstorm a sales pitch.',
  ],
};

// crypto.randomUUID is only available in secure contexts (https/localhost); fall back for plain-http LAN access.
const newId = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const createWelcomeMessage = (mode) => ({
  id: newId(),
  role: 'assistant',
  content: mode === 'focus'
    ? 'Focus Mode is ready. Ask about contacts, pipeline, risk, inventory, procurement, or finance inside this workspace.'
    : 'General Chat is ready. Ask anything once your provider key is configured.',
});

const sanitizeStoredMessages = (list) => {
  if (!Array.isArray(list)) {
    return null;
  }
  const cleaned = list
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
    .slice(-MAX_PERSISTED_MESSAGES)
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : newId(),
      role: item.role,
      content: item.content,
    }));
  return cleaned.length > 0 ? cleaned : null;
};

const readStoredHistory = () => {
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_STORAGE_KEY);
    if (!raw) {
      return { focus: null, general: null };
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { focus: sanitizeStoredMessages(parsed), general: null };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        focus: sanitizeStoredMessages(parsed.focus),
        general: sanitizeStoredMessages(parsed.general),
      };
    }
  } catch {
    // Ignore storage read or JSON parse errors.
  }
  return { focus: null, general: null };
};

const writeStoredHistory = (historyByMode) => {
  try {
    const payload = {
      focus: Array.isArray(historyByMode.focus) ? historyByMode.focus.slice(-MAX_PERSISTED_MESSAGES) : undefined,
      general: Array.isArray(historyByMode.general) ? historyByMode.general.slice(-MAX_PERSISTED_MESSAGES) : undefined,
    };
    localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
};

const loadMessagesForMode = (mode) => {
  const stored = readStoredHistory();
  return stored[mode] || [createWelcomeMessage(mode)];
};

const providerTone = {
  openai: 'from-emerald-500 to-teal-500',
  anthropic: 'from-orange-500 to-amber-500',
  gemini: 'from-blue-500 to-violet-500',
};

const markdownComponents = {
  h1: ({ children }) => <h1 className="mb-2 mt-3 first:mt-0 text-base font-bold text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-1.5 mt-3 first:mt-0 text-sm font-bold text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1 mt-2.5 first:mt-0 text-sm font-semibold text-foreground">{children}</h3>,
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0 leading-6">{children}</p>,
  ul: ({ children }) => <ul className="my-1.5 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1.5 list-decimal space-y-1 pl-5">{children}</ol>,
  li: ({ children }) => <li className="leading-6">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-primary/50 pl-3 italic text-muted-foreground">
      {children}
    </blockquote>
  ),
  code: ({ className, children, ...props }) => (
    <code
      className={cn(
        'rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground',
        className
      )}
      {...props}
    >
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-lg border border-border bg-muted/80 p-3 font-mono text-xs leading-5 text-foreground [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit">
      {children}
    </pre>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-primary underline underline-offset-2 hover:opacity-85"
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border bg-muted/70 px-2.5 py-1.5 font-semibold text-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-border/60 px-2.5 py-1.5 align-top last:border-b-0">
      {children}
    </td>
  ),
};

const copyTextToClipboard = async (text) => {
  if (navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.opacity = '0';
  document.body.appendChild(helper);
  helper.select();
  document.execCommand('copy');
  document.body.removeChild(helper);
};

function MessageBubble({ message }) {
  const isAssistant = message.role === 'assistant';
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
  }, []);

  const handleCopy = async () => {
    try {
      await copyTextToClipboard(message.content);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Could not copy message to clipboard.',
        variant: 'destructive',
      });
    }
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className={cn('group flex', isAssistant ? 'justify-start' : 'justify-end')}
    >
      <div
        className={cn(
          'relative max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm',
          isAssistant
            ? 'border border-border bg-card text-card-foreground'
            : 'bg-primary text-primary-foreground'
        )}
      >
        {isAssistant ? (
          <>
            <div className="pr-7 break-words text-card-foreground">
              <ReactMarkdown components={markdownComponents}>{message.content}</ReactMarkdown>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              aria-label={copied ? 'Copied message' : 'Copy message'}
              title={copied ? 'Copied' : 'Copy'}
              className={cn(
                'absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-all hover:border-border hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                copied ? 'opacity-100 text-emerald-600 dark:text-emerald-400' : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100'
              )}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </>
        ) : (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        )}
      </div>
    </motion.div>
  );
}

export default function AIAssistantDrawer() {
  const { profile, isAiGeneralUnlocked, unlockGeneralAi, lockGeneralAi } = useBusiness();
  const { user } = useAuth();
  const { currencyInfo, convertAmount } = useCurrency();
  const providerConfig = useMemo(() => getAiProviderConfig(profile), [profile]);
  const initialMode = profile.aiFocusModeDefault ? 'focus' : 'general';

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(initialMode);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState(() => loadMessagesForMode(initialMode));
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [usage, setUsage] = useState({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  const endRef = useRef(null);
  const abortControllerRef = useRef(null);
  const historyRef = useRef(readStoredHistory());

  const persistModeMessages = useCallback((targetMode, nextMessages) => {
    const trimmed = nextMessages.slice(-MAX_PERSISTED_MESSAGES);
    historyRef.current = { ...historyRef.current, [targetMode]: trimmed };
    writeStoredHistory(historyRef.current);
  }, []);

  useEffect(() => {
    persistModeMessages(mode, messages);
  }, [mode, messages, persistModeMessages]);

  useEffect(() => {
    const handleOpenAi = () => setOpen(true);
    window.addEventListener('riskflow:open-ai', handleOpenAi);
    return () => window.removeEventListener('riskflow:open-ai', handleOpenAi);
  }, []);

  useEffect(() => () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, open, isSending]);

  useEffect(() => {
    const nextMode = profile.aiFocusModeDefault ? 'focus' : 'general';
    setMode(nextMode);
    setMessages(loadMessagesForMode(nextMode));
  }, [profile.aiFocusModeDefault]);

  const keyAvailable = Boolean(providerConfig.apiKey);
  const generalLocked = mode === 'general' && Boolean(profile.aiGeneralPassword) && !isAiGeneralUnlocked;
  const aiDisabledForUser = user?.role !== 'admin' && (profile.aiUsageForUsers === false || user?.ai_enabled === false);
  const inputDisabled = !keyAvailable || generalLocked || aiDisabledForUser || isSending;

  const statusMeta = !keyAvailable || aiDisabledForUser
    ? { dotClass: 'bg-muted-foreground/70', pingClass: '', label: !keyAvailable ? 'Not configured' : 'Disabled' }
    : generalLocked
      ? { dotClass: 'bg-amber-400', pingClass: 'bg-amber-400/50', label: 'Locked' }
      : { dotClass: 'bg-emerald-400', pingClass: 'bg-emerald-400/50', label: 'Ready' };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleClearChat = () => {
    if (isSending) {
      handleStop();
    }
    const fresh = [createWelcomeMessage(mode)];
    setMessages(fresh);
    setSendError('');
    setUsage({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    persistModeMessages(mode, fresh);
  };

  const handleUnlock = async (event) => {
    if (event) {
      event.preventDefault();
    }
    let result;
    try {
      result = await unlockGeneralAi(unlockPassword);
    } catch (error) {
      setUnlockError(error?.message || 'Could not unlock general chat. Try again.');
      return;
    }
    if (!result?.ok) {
      setUnlockError(result?.message || 'Incorrect password.');
      return;
    }
    setUnlockPassword('');
    setUnlockError('');
    toast({ title: 'General chat unlocked', description: 'You can now ask broader questions in this session.' });
  };

  const handleModeChange = (nextMode) => {
    if (nextMode === mode) {
      return;
    }
    if (isSending) {
      handleStop();
    }
    setMode(nextMode);
    setSendError('');
    setUsage({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    setMessages(historyRef.current[nextMode] || [createWelcomeMessage(nextMode)]);
  };

  const handleStarter = (text) => {
    setPrompt(text);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextPrompt = prompt.trim();
    if (!nextPrompt || isSending) {
      return;
    }
    if (!keyAvailable) {
      toast({ title: 'AI key required', description: 'Add an API key in Settings before opening chat.', variant: 'destructive' });
      return;
    }
    if (aiDisabledForUser) {
      toast({ title: 'AI disabled', description: 'An admin disabled AI access for this user.', variant: 'destructive' });
      return;
    }
    if (generalLocked) {
      toast({ title: 'General chat locked', description: 'Unlock general chat with the admin-set password first.', variant: 'destructive' });
      return;
    }

    const userMessage = { id: newId(), role: 'user', content: nextPrompt };
    const nextMessages = [...messages, userMessage].slice(-MAX_PERSISTED_MESSAGES);
    setMessages(nextMessages);
    setPrompt('');
    setSendError('');
    setIsSending(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await sendAiMessage({
        profile,
        currencyInfo,
        convertAmount,
        currencyCode: currencyInfo?.code,
        currencySymbol: currencyInfo?.symbol,
        mode,
        messages: nextMessages,
        signal: controller.signal,
      });
      setUsage((current) => ({
        promptTokens: current.promptTokens + (response.usage?.promptTokens || 0),
        completionTokens: current.completionTokens + (response.usage?.completionTokens || 0),
        totalTokens: current.totalTokens + (response.usage?.totalTokens || 0),
      }));
      setMessages((current) => [
        ...current,
        { id: newId(), role: 'assistant', content: response.content },
      ].slice(-MAX_PERSISTED_MESSAGES));
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) {
        setMessages((current) => [
          ...current,
          { id: newId(), role: 'assistant', content: '_Request stopped._' },
        ].slice(-MAX_PERSISTED_MESSAGES));
        return;
      }
      const message = error?.message || 'The provider request could not be completed.';
      setSendError(message);
      setMessages((current) => [
        ...current,
        {
          id: newId(),
          role: 'assistant',
          content: `I could not complete that request.\n\n${message}`,
        },
      ].slice(-MAX_PERSISTED_MESSAGES));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsSending(false);
    }
  };

  return (
    <>
      <motion.button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open AI assistant (${statusMeta.label})`}
        title={`AI Assistant · ${statusMeta.label}`}
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.97 }}
        className="print-hidden print:hidden fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 flex items-center gap-2 rounded-full border border-border/60 bg-sidebar pl-2.5 pr-3.5 py-2 text-sm font-semibold text-white shadow-lg shadow-foreground/15 transition-colors hover:bg-sidebar/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-white/10">
          <Bot className="h-4 w-4" />
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5"
          >
            {statusMeta.pingClass ? (
              <span
                className={cn(
                  'absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping motion-reduce:animate-none',
                  statusMeta.pingClass
                )}
              />
            ) : null}
            <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full ring-2 ring-sidebar', statusMeta.dotClass)} />
          </span>
        </div>
        <span className="text-sm font-semibold tracking-tight text-white">AI</span>
      </motion.button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-full border-l border-border bg-background p-0 sm:max-w-[560px] [&>button]:top-4 [&>button]:right-4 [&>button]:z-30 [&>button]:rounded-lg [&>button]:p-1.5 [&>button]:text-foreground [&>button]:opacity-80 [&>button]:data-[state=open]:bg-transparent [&>button]:hover:bg-muted [&>button]:hover:opacity-100"
        >
          <div className="flex h-full flex-col">
            <div className="border-b border-border bg-card/90 px-5 py-4 sm:px-6 sm:py-5 backdrop-blur-sm">
              <SheetHeader className="relative pr-10 text-left">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-sm',
                        providerTone[providerConfig.provider] || providerTone.openai
                      )}
                    >
                      <WandSparkles className="h-5 w-5" />
                    </div>
                    <div>
                      <SheetTitle className="text-lg sm:text-xl tracking-tight text-foreground">AI Assistant</SheetTitle>
                      <SheetDescription className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                        Powered by {providerConfig.label} · local browser key
                      </SheetDescription>
                    </div>
                  </div>
                  {keyAvailable && !aiDisabledForUser && !generalLocked ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleClearChat}
                      aria-label="Clear chat"
                      title="Clear chat"
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : null}
                </div>
              </SheetHeader>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleModeChange('focus')}
                  aria-pressed={mode === 'focus'}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors',
                    mode === 'focus'
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Shield className="h-3.5 w-3.5" />
                  Focus Mode
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('general')}
                  aria-pressed={mode === 'general'}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors',
                    mode === 'general'
                      ? 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <BrainCircuit className="h-3.5 w-3.5" />
                  General Chat
                </button>
                {mode === 'general' && profile.aiGeneralPassword && isAiGeneralUnlocked && (
                  <button
                    type="button"
                    onClick={lockGeneralAi}
                    aria-label="Lock general chat"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs sm:text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Lock
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-hidden px-4 py-4">
              {!keyAvailable ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-8 text-center">
                  <KeyRound className="h-10 w-10 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-semibold text-foreground">Add a provider key first</h3>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
                    Open Settings, choose an AI provider, and add an API key. Once saved, chat becomes available here.
                  </p>
                </div>
              ) : aiDisabledForUser ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-border bg-card px-8 text-center">
                  <Lock className="h-10 w-10 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-semibold text-foreground">AI is disabled for this user</h3>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
                    An admin disabled AI access for your account or for all non-admin users in this workspace.
                  </p>
                </div>
              ) : generalLocked ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-border bg-card px-8 text-center">
                  <Lock className="h-10 w-10 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-semibold text-foreground">General chat is locked</h3>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
                    The admin set a password for general conversation. Focus Mode remains available without unlocking.
                  </p>
                  <form onSubmit={handleUnlock} className="mt-5 w-full max-w-sm space-y-3">
                    <Input
                      type="password"
                      value={unlockPassword}
                      onChange={(event) => {
                        setUnlockPassword(event.target.value);
                        setUnlockError('');
                      }}
                      placeholder="Enter AI chat password"
                      aria-label="AI chat password"
                      aria-invalid={Boolean(unlockError)}
                      className="h-11 rounded-xl"
                    />
                    {unlockError ? (
                      <p role="alert" className="text-sm text-destructive">{unlockError}</p>
                    ) : null}
                    <Button type="submit" className="w-full rounded-xl">
                      <Unlock className="mr-2 h-4 w-4" />
                      Unlock General Chat
                    </Button>
                  </form>
                </div>
              ) : (
                <div className="flex h-full flex-col">
                  <div className="mb-3 flex flex-wrap gap-2">
                    {starterMessages[mode].map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleStarter(item)}
                        className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-muted hover:text-foreground"
                      >
                        {item}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 overflow-hidden rounded-2xl border border-border bg-card/60 shadow-sm">
                    <ScrollArea className="h-full px-4 py-4">
                      <AnimatePresence initial={false}>
                        <div
                          className="space-y-4"
                          role="log"
                          aria-live="polite"
                          aria-relevant="additions"
                          aria-label="Conversation"
                        >
                          {messages.map((message) => (
                            <MessageBubble key={message.id} message={message} />
                          ))}
                          {isSending ? (
                            <motion.div
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="flex justify-start"
                            >
                              <div className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                                <div className="flex items-center gap-2">
                                  <Sparkles className="h-4 w-4 text-primary animate-pulse motion-reduce:animate-none" />
                                  Thinking...
                                </div>
                              </div>
                            </motion.div>
                          ) : null}
                          <div ref={endRef} />
                        </div>
                      </AnimatePresence>
                    </ScrollArea>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-border bg-card/90 px-4 py-4 backdrop-blur-sm">
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="rounded-2xl border border-border bg-muted/40 p-1.5 focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-ring/30">
                  <Textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder={
                      aiDisabledForUser
                        ? 'AI access is disabled for your account.'
                        : mode === 'focus'
                          ? 'Ask about the workspace, deals, stock, approvals, or reports...'
                          : 'Ask anything...'
                    }
                    className="min-h-[84px] resize-none border-0 bg-transparent px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground shadow-none focus-visible:ring-0"
                    aria-label="Message to AI assistant"
                    onKeyDown={(event) => {
                      // Enter sends; Shift+Enter inserts a newline; ignore Enter while an IME is composing.
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
                        event.preventDefault();
                        handleSubmit(event);
                      }
                    }}
                    disabled={inputDisabled}
                  />
                </div>
                {sendError ? (
                  <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {sendError}
                  </p>
                ) : null}
                <div className="flex items-end justify-between gap-3">
                  <div className="text-xs leading-4 text-muted-foreground">
                    <p>
                      {mode === 'focus'
                        ? `Focus Mode · amounts in ${currencyInfo?.code || 'USD'}`
                        : `General Chat · ${providerConfig.label}`}
                    </p>
                    {usage.totalTokens > 0 ? (
                      <p className="mt-1 tabular-nums">
                        Tokens: {usage.totalTokens.toLocaleString()} total
                        {' '}({usage.promptTokens.toLocaleString()} in / {usage.completionTokens.toLocaleString()} out)
                      </p>
                    ) : null}
                    <p className="mt-1">
                      API key stays in this browser only.
                    </p>
                  </div>
                  {isSending ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleStop}
                      className="shrink-0 rounded-xl px-4 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Square className="mr-2 h-3.5 w-3.5 fill-current" />
                      Stop
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      className="shrink-0 rounded-xl px-5"
                      aria-busy={isSending}
                      disabled={inputDisabled || !prompt.trim()}
                    >
                      <MessageSquarePlus className="mr-2 h-4 w-4" />
                      Send
                    </Button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
