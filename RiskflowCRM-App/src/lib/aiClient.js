import { crmClient } from '@/api/crmClient';

const REQUEST_TIMEOUT_MS = 60000;

const PROVIDER_CONFIG = {
  openai: {
    keyField: 'openaiApiKey',
    modelField: 'openaiModel',
    defaultModel: 'gpt-4.1-mini',
    label: 'OpenAI',
  },
  anthropic: {
    keyField: 'anthropicApiKey',
    modelField: 'anthropicModel',
    defaultModel: 'claude-3-5-sonnet-latest',
    label: 'Anthropic',
  },
  gemini: {
    keyField: 'geminiApiKey',
    modelField: 'geminiModel',
    defaultModel: 'gemini-2.0-flash',
    label: 'Google Gemini',
  },
};

const toTrimmed = (value) => String(value || '').trim();
const toLower = (value) => String(value || '').trim().toLowerCase();

const isKnownProvider = (provider) => Object.prototype.hasOwnProperty.call(PROVIDER_CONFIG, provider);

const unsupportedProviderError = (provider) =>
  new Error(`Unsupported AI provider "${provider}". Choose OpenAI, Anthropic or Gemini in Settings.`);

export const getAiProviderConfig = (profile) => {
  const provider = profile.aiProvider || 'openai';
  if (!isKnownProvider(provider)) {
    // Unknown provider: never borrow another vendor's key or model.
    return { provider, label: String(provider), apiKey: '', model: '' };
  }
  const meta = PROVIDER_CONFIG[provider];
  return {
    provider,
    label: meta.label,
    apiKey: toTrimmed(profile[meta.keyField]),
    model: toTrimmed(profile[meta.modelField]) || meta.defaultModel,
  };
};

const summariseRecords = (records, mapper, limit = 15) => records.slice(0, limit).map(mapper);

export async function buildWorkspaceSnapshot(profile, currencyInfo, options = {}) {
  const hasConverter = typeof options?.convertAmount === 'function';
  const targetCurrency = options?.currencyCode || currencyInfo?.code || 'USD';
  const currencySymbol = options?.currencySymbol || currencyInfo?.symbol || '';
  const convert = hasConverter
    ? (value) => Number(options.convertAmount(value))
    : (value) => Number(value || 0);
  const amountsCurrency = hasConverter ? targetCurrency : 'USD';

  const [
    contacts,
    deals,
    risks,
    onboarding,
    products,
    sales,
    purchaseOrders,
    expenses,
    quotes,
    salesOrders,
    payments,
    approvals,
  ] = await Promise.all([
    crmClient.entities.Contact.list(),
    crmClient.entities.Deal.list(),
    crmClient.entities.RiskAssessment.list(),
    crmClient.entities.OnboardingClient.list(),
    crmClient.products.list(),
    crmClient.sales.list('-sale_date'),
    crmClient.purchases.list('-order_date'),
    crmClient.expenses.list('-expense_date'),
    crmClient.quotes.list('-quote_date'),
    crmClient.salesOrders.list('-order_date'),
    crmClient.payments.list('-payment_date'),
    crmClient.approvals.list('-created_date'),
  ]);

  const activeDeals = deals.filter((deal) => !['closed_won', 'closed_lost'].includes(deal.stage));
  const lowStock = products.filter((product) => product.status === 'active' && Number(product.stock_quantity || 0) <= Number(product.reorder_level || 0));
  const openApprovals = approvals.filter((approval) => approval.status === 'pending');

  const company = {
    name: profile.companyName || 'Workspace',
    industry: profile.industry || '',
    size: profile.companySize || '',
    website: profile.companyWebsite || '',
    currency: targetCurrency,
  };
  if (hasConverter || targetCurrency !== 'USD') {
    company.amountsCurrency = amountsCurrency;
  }
  if (currencySymbol) {
    company.currencySymbol = currencySymbol;
  }

  return {
    company,
    counts: {
      contacts: contacts.length,
      customers: contacts.filter((contact) => contact.status === 'customer').length,
      deals: deals.length,
      activeDeals: activeDeals.length,
      risks: risks.length,
      highRisks: risks.filter((risk) => ['critical', 'high'].includes(risk.severity)).length,
      onboarding: onboarding.length,
      products: products.length,
      lowStock: lowStock.length,
      sales: sales.length,
      purchaseOrders: purchaseOrders.length,
      expenses: expenses.length,
      quotes: quotes.length,
      orders: salesOrders.length,
      payments: payments.length,
      openApprovals: openApprovals.length,
    },
    highlights: {
      activeDeals: summariseRecords(activeDeals, (deal) => ({
        name: deal.title || deal.name || 'Untitled deal',
        stage: deal.stage || '',
        value: convert(Number(deal.value || 0)),
      })),
      lowStockProducts: summariseRecords(lowStock, (product) => ({
        name: product.name || '',
        stock: Number(product.stock_quantity || 0),
        reorderLevel: Number(product.reorder_level || 0),
      })),
      recentSales: summariseRecords(sales, (sale) => ({
        product: sale.product_name || '',
        customer: sale.customer_name || '',
        amount: convert(Number(sale.total_amount || 0)),
        status: sale.payment_status || '',
      })),
      openApprovals: summariseRecords(openApprovals, (approval) => ({
        type: approval.entity_type || approval.request_type || '',
        title: approval.title || '',
        amount: convert(Number(approval.amount || 0)),
        status: approval.status || '',
      })),
    },
  };
}

const buildFocusSystemPrompt = (snapshot) => {
  const amountsCurrency = snapshot.company.amountsCurrency || 'USD';
  const symbolHint = snapshot.company.currencySymbol ? ` (${snapshot.company.currencySymbol})` : '';
  return `
You are RiskFlow Workspace AI running in Focus Mode.
You may only answer using the workspace data and business operations context provided below.
If the user asks for unrelated general knowledge, news, entertainment, or anything outside this workspace, refuse briefly and say Focus Mode only supports the in-app workspace.
Monetary amounts in the snapshot are expressed in ${amountsCurrency}${symbolHint}.
Keep answers concise, operational, and actionable.

Workspace snapshot:
${JSON.stringify(snapshot, null, 2)}
`.trim();
};

const buildGeneralSystemPrompt = (profile) => `
You are a helpful AI assistant available inside the RiskFlow workspace.
You can answer general questions, writing tasks, brainstorming, and business help.
Be concise and practical.
Business name: ${profile.companyName || 'Workspace'}.
`.trim();

const normalizeMessages = (messages) =>
  messages
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content || '').trim(),
    }))
    .filter((message) => message.content);

// Anthropic requires conversations to start with a user turn and alternate roles.
const sanitizeAnthropicMessages = (messages) => {
  const nonEmpty = normalizeMessages(messages);
  let startIndex = 0;
  while (startIndex < nonEmpty.length && nonEmpty[startIndex].role !== 'user') {
    startIndex += 1;
  }

  const sanitized = [];
  for (const message of nonEmpty.slice(startIndex)) {
    const previous = sanitized[sanitized.length - 1];
    if (previous && previous.role === message.role) {
      previous.content = `${previous.content}\n\n${message.content}`;
    } else {
      sanitized.push({ ...message });
    }
  }
  return sanitized;
};

const extractUsage = (provider, data, fallback) => {
  const raw = provider === 'gemini' ? data?.usageMetadata : data?.usage;
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }

  let promptTokens;
  let completionTokens;
  let totalTokens;
  if (provider === 'openai') {
    promptTokens = Number(raw.prompt_tokens);
    completionTokens = Number(raw.completion_tokens);
    totalTokens = raw.total_tokens !== undefined ? Number(raw.total_tokens) : promptTokens + completionTokens;
  } else if (provider === 'anthropic') {
    promptTokens = Number(raw.input_tokens);
    completionTokens = Number(raw.output_tokens);
    totalTokens = promptTokens + completionTokens;
  } else if (provider === 'gemini') {
    promptTokens = Number(raw.promptTokenCount);
    completionTokens = Number(raw.candidatesTokenCount);
    totalTokens = raw.totalTokenCount !== undefined ? Number(raw.totalTokenCount) : promptTokens + completionTokens;
  }

  if (Number.isFinite(promptTokens) && Number.isFinite(completionTokens) && Number.isFinite(totalTokens)) {
    return { promptTokens, completionTokens, totalTokens };
  }
  return fallback;
};

// Removes every occurrence of the API key from text that may be shown to the user.
const redactKey = (text, apiKey) => {
  const value = String(text ?? '');
  return apiKey ? value.split(apiKey).join('[redacted]') : value;
};

const friendlyProviderError = ({ label, status, providerMessage, apiKey }) => {
  if (status === 401 || status === 403) {
    return 'Invalid API key';
  }
  if (status === 429) {
    return 'Rate limited, try again shortly';
  }
  const detail = redactKey(providerMessage, apiKey).trim();
  if (detail) {
    return `${label} error (${status}): ${detail.slice(0, 300)}`;
  }
  return `${label} request failed with status ${status}.`;
};

const createCancelledError = () => {
  const error = new Error('Request cancelled.');
  error.name = 'AbortError';
  return error;
};

// Shared request helper: enforces a timeout, supports caller cancellation,
// tolerates non-JSON bodies and never includes the API key in any thrown message.
async function requestProvider({ label, url, init, apiKey, signal: externalSignal }) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw createCancelledError();
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    // Only the fetch() call is mapped to network-level errors; anything thrown
    // elsewhere (programming errors, body parsing) is passed through unchanged.
    let response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error?.name === 'AbortError') {
        if (externalSignal?.aborted && !timedOut) {
          throw createCancelledError();
        }
        throw new Error(`${label} did not respond within 60 seconds. Try again.`);
      }
      if (error instanceof TypeError) {
        throw new Error(`Could not reach ${label}. Check your connection and try again.`);
      }
      throw error;
    }

    const text = await response.text();

    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null; // Non-JSON body (e.g. an HTML gateway page); handled below.
    }

    if (!response.ok) {
      const providerMessage = typeof data?.error === 'string' ? data.error : data?.error?.message;
      throw new Error(friendlyProviderError({ label, status: response.status, providerMessage, apiKey }));
    }

    if (!data || typeof data !== 'object') {
      throw new Error(`${label} returned an unreadable response. Try again.`);
    }

    return data;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function callOpenAI({ apiKey, model, systemPrompt, messages, signal }) {
  const data = await requestProvider({
    label: 'OpenAI',
    apiKey,
    signal,
    url: 'https://api.openai.com/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: 1200,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages,
        ],
      }),
    },
  });

  return {
    content: data?.choices?.[0]?.message?.content?.trim() || 'No response returned.',
    data,
  };
}

async function callAnthropic({ apiKey, model, systemPrompt, messages, signal }) {
  const sanitizedMessages = sanitizeAnthropicMessages(messages);
  if (!sanitizedMessages.length) {
    throw new Error('Anthropic requires at least one user message.');
  }

  const data = await requestProvider({
    label: 'Anthropic',
    apiKey,
    signal,
    url: 'https://api.anthropic.com/v1/messages',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        // Required for direct calls from a browser; the key is user-supplied and stored locally.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        system: systemPrompt,
        messages: sanitizedMessages.map((message) => ({
          role: message.role,
          content: [{ type: 'text', text: message.content }],
        })),
      }),
    },
  });

  return {
    content: (data?.content || [])
      .map((part) => part?.text || '')
      .join('\n')
      .trim() || 'No response returned.',
    data,
  };
}

async function callGemini({ apiKey, model, systemPrompt, messages, signal }) {
  const data = await requestProvider({
    label: 'Google Gemini',
    apiKey,
    signal,
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: messages.map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        })),
        generationConfig: {
          temperature: 0.7,
        },
      }),
    },
  });

  return {
    content: (data?.candidates?.[0]?.content?.parts || [])
      .map((part) => part?.text || '')
      .join('\n')
      .trim() || 'No response returned.',
    data,
  };
}

export async function sendAiMessage({
  profile,
  currencyInfo,
  convertAmount,
  currencyCode,
  currencySymbol,
  mode,
  messages,
  signal,
}) {
  const providerConfig = getAiProviderConfig(profile);
  const { provider } = providerConfig;
  if (!isKnownProvider(provider)) {
    throw unsupportedProviderError(provider);
  }
  if (!providerConfig.apiKey) {
    throw new Error(`Add a ${providerConfig.label} API key in Settings before using chat.`);
  }

  const normalizedMessages = normalizeMessages(messages).slice(-12);
  const systemPrompt = mode === 'focus'
    ? buildFocusSystemPrompt(await buildWorkspaceSnapshot(profile, currencyInfo, {
      convertAmount,
      currencyCode,
      currencySymbol,
    }))
    : buildGeneralSystemPrompt(profile);

  const request = {
    apiKey: providerConfig.apiKey,
    model: providerConfig.model,
    systemPrompt,
    messages: normalizedMessages,
    signal,
  };

  let response;
  switch (provider) {
    case 'openai':
      response = await callOpenAI(request);
      break;
    case 'anthropic':
      response = await callAnthropic(request);
      break;
    case 'gemini':
      response = await callGemini(request);
      break;
    default:
      throw unsupportedProviderError(provider);
  }

  const promptChars = systemPrompt.length + normalizedMessages.reduce((sum, message) => sum + message.content.length, 0);
  const completionChars = response.content.length;
  const estimatedUsage = {
    promptTokens: Math.ceil(promptChars / 4),
    completionTokens: Math.ceil(completionChars / 4),
    totalTokens: Math.ceil((promptChars + completionChars) / 4),
  };

  return {
    content: response.content,
    usage: extractUsage(provider, response.data, estimatedUsage),
  };
}

export const hasAnyAiKey = (profile) =>
  Boolean(
    toLower(profile.openaiApiKey) ||
    toLower(profile.anthropicApiKey) ||
    toLower(profile.geminiApiKey)
  );
