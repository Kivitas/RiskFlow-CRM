import CryptoJS from "crypto-js";
import { roundMoney } from "../lib/money.js";

const STORAGE_PREFIX = "riskflow_crm";
const BUSINESS_PROFILE_KEY = `${STORAGE_PREFIX}:business_profile:v1`;
const SESSION_UNLOCK_KEY = `${STORAGE_PREFIX}:session_unlocked`;
const AI_GENERAL_UNLOCK_KEY = `${STORAGE_PREFIX}:ai_general_unlocked`;
const CURRENT_USER_KEY = `${STORAGE_PREFIX}:current_user_id`;
const MIGRATION_FLAG_KEY = `${STORAGE_PREFIX}:migration:v4`;
// Latest raw copies of stored values, written before any rewrite or import.
const BACKUP_PREFIX = `${STORAGE_PREFIX}_backup`;
const BACKUP_PROFILE_NAME = "business_profile";
// Dispatched on window whenever the business profile is written, so React state can re-read it.
export const PROFILE_CHANGED_EVENT = "riskflow-crm:profile-changed";
// Only used to read/write records before a profile-specific key exists (legacy data).
const LEGACY_LOCAL_KEY = "legacy-local-key";

const ENTITY_NAMES = [
  "Contact",
  "Deal",
  "RiskAssessment",
  "OnboardingClient",
  "Activity",
  "Product",
  "Sale",
  "Supplier",
  "PurchaseOrder",
  "Expense",
  "AppUser",
  "Warehouse",
  "StockAdjustment",
  "Quote",
  "SalesOrder",
  "Payment",
  "ApprovalRequest",
  "AuditLog",
  "Notification",
  "Task",
];

const defaultBusinessProfile = {
  companyName: "",
  companyEmail: "",
  companyPhone: "",
  companyAddress: "",
  companyWebsite: "",
  industry: "",
  companySize: "",
  fiscalYearStart: "01",
  logoDataUrl: "",
  appPassword: "",
  appPasswordHash: "",
  adminName: "",
  adminEmail: "",
  adminPassword: "",
  taxRate: 0,
  quotePrefix: "QT",
  orderPrefix: "SO",
  invoicePrefix: "INV",
  paymentPrefix: "PAY",
  quoteApprovalThreshold: 25000,
  purchaseApprovalThreshold: 15000,
  expenseApprovalThreshold: 5000,
  aiProvider: "openai",
  openaiApiKey: "",
  openaiModel: "gpt-4.1-mini",
  anthropicApiKey: "",
  anthropicModel: "claude-3-5-sonnet-latest",
  geminiApiKey: "",
  geminiModel: "gemini-2.0-flash",
  aiGeneralPassword: "",
  aiGeneralPasswordHash: "",
  aiFocusModeDefault: true,
  aiUsageForUsers: true,
  gstNumber: "",
  vatNumber: "",
  panNumber: "",
  registrationNumber: "",
  invoiceFooterNote: "",
  bankName: "",
  bankAccountName: "",
  bankAccountNumber: "",
  bankIfsc: "",
  bankSwift: "",
  enableLocalEncryption: true,
  encryptionKey: "",
  notifyApprovals: true,
  notifyConversions: true,
  notifyLowStock: true,
  notifyNewUsers: true,
  notifyRiskChanges: true,
};

const initialData = Object.fromEntries(ENTITY_NAMES.map((name) => [name, []]));

const legacyDemoIds = {
  Contact: new Set(["contact-1", "contact-2", "contact-3"]),
  Deal: new Set(["deal-1", "deal-2", "deal-3"]),
  RiskAssessment: new Set(["risk-1", "risk-2"]),
  OnboardingClient: new Set(["onboarding-1"]),
  Activity: new Set(["activity-1", "activity-2", "activity-3"]),
  Product: new Set(),
  Sale: new Set(),
  Supplier: new Set(),
  PurchaseOrder: new Set(),
  Expense: new Set(),
  AppUser: new Set(),
  Warehouse: new Set(),
  StockAdjustment: new Set(),
  Quote: new Set(),
  SalesOrder: new Set(),
  Payment: new Set(),
  ApprovalRequest: new Set(),
  AuditLog: new Set(),
  Notification: new Set(),
  Task: new Set(),
};

const ROLE_PERMISSIONS = {
  admin: ["*"],
  user: [
    "dashboard.view",
    "reports.view",
    "contacts.view",
    "contacts.manage",
    "deals.view",
    "deals.manage",
    "inventory.view",
    "inventory.manage",
    "procurement.view",
    "procurement.manage",
    "accounting.view",
    "saleshub.view",
    "onboarding.view",
    "onboarding.manage",
  ],
};

const isBrowser = typeof window !== "undefined";

const clone = (value) => JSON.parse(JSON.stringify(value));
const storageKey = (entityName) => `${STORAGE_PREFIX}:${entityName}`;
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

const randomString = (length = 24) => {
  if (isBrowser && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(length);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, length);
  }
  return Math.random().toString(36).slice(2).padEnd(length, "x").slice(0, length);
};

const newId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `${Date.now().toString(16)}-${randomString(12)}`;
};

const timingSafeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
};

export const sanitizeUser = (user) => {
  if (!user || typeof user !== "object") {
    return user;
  }
  const copy = clone(user);
  delete copy.password;
  delete copy.password_hash;
  return copy;
};

// Per-entity in-memory state for this page session.
// corruptEntities: entities whose stored value failed to decode. Reads return [] for them,
// and writes are refused (unless explicitly allowed) so the undecodable data is never overwritten.
// verifiedRaw: last raw value known to decode, so unchanged data is not re-decrypted on every write.
// decodedCache: cached decoded arrays keyed by entity name, validated against verifiedRaw.
const corruptEntities = new Set();
const verifiedRaw = new Map();
const decodedCache = new Map();
let seedInitialized = false;

const invalidateAllCaches = () => {
  decodedCache.clear();
  verifiedRaw.clear();
  corruptEntities.clear();
  seedInitialized = false;
};

if (isBrowser) {
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === BUSINESS_PROFILE_KEY) {
      invalidateAllCaches();
    } else if (event.key.startsWith(`${STORAGE_PREFIX}:`)) {
      const entityName = event.key.slice(STORAGE_PREFIX.length + 1);
      if (ENTITY_NAMES.includes(entityName)) {
        decodedCache.delete(entityName);
        verifiedRaw.delete(entityName);
        corruptEntities.delete(entityName);
      }
    }
  });
}

const ensureSeedData = () => {
  if (!isBrowser || seedInitialized) {
    return;
  }

  ENTITY_NAMES.forEach((entityName) => {
    const key = storageKey(entityName);
    if (!window.localStorage.getItem(key)) {
      window.localStorage.setItem(key, JSON.stringify(initialData[entityName]));
    }
  });
  seedInitialized = true;
};

const markVerified = (entityName, raw, records = undefined) => {
  verifiedRaw.set(entityName, raw);
  corruptEntities.delete(entityName);
  if (records !== undefined) {
    decodedCache.set(entityName, clone(records));
  }
};

const markCorrupt = (entityName, error) => {
  corruptEntities.add(entityName);
  verifiedRaw.delete(entityName);
  decodedCache.delete(entityName);
  console.error(
    `[crmClient] Stored ${entityName} data could not be decoded. Reads show no records and writes are blocked until the data is restored or erased.`,
    error
  );
};

const assertWritable = (entityName, raw) => {
  if (!raw || verifiedRaw.get(entityName) === raw) {
    return;
  }
  try {
    const records = parseStoredValue(raw);
    markVerified(entityName, raw, records);
  } catch (error) {
    markCorrupt(entityName, error);
    throw new Error(
      `Refusing to overwrite ${entityName} data because the stored copy could not be decoded. Restore a backup or erase the workspace before saving again.`
    );
  }
};

const readRecords = (entityName) => {
  if (!isBrowser) {
    return clone(initialData[entityName] || []);
  }

  ensureSeedData();
  const raw = window.localStorage.getItem(storageKey(entityName));
  if (!raw) {
    decodedCache.delete(entityName);
    verifiedRaw.delete(entityName);
    return [];
  }
  if (decodedCache.has(entityName) && verifiedRaw.get(entityName) === raw) {
    return clone(decodedCache.get(entityName));
  }
  try {
    const records = parseStoredValue(raw);
    markVerified(entityName, raw, records);
    return records;
  } catch (error) {
    markCorrupt(entityName, error);
    return [];
  }
};

// Pass { overwriteCorrupt: true } only for explicit user actions that replace the data
// (import, clear operational data). Normal writes never overwrite undecodable data.
const writeRecords = (entityName, records, { overwriteCorrupt = false } = {}) => {
  if (!isBrowser) {
    return;
  }
  const key = storageKey(entityName);
  if (!overwriteCorrupt) {
    assertWritable(entityName, window.localStorage.getItem(key));
  }
  const serialized = serializeStoredValue(records);
  window.localStorage.setItem(key, serialized);
  markVerified(entityName, serialized, records);
};

export const readBusinessProfile = () => {
  if (!isBrowser) {
    return clone(defaultBusinessProfile);
  }

  const raw = window.localStorage.getItem(BUSINESS_PROFILE_KEY);
  if (!raw) {
    return clone(defaultBusinessProfile);
  }

  try {
    const parsed = JSON.parse(raw);
    // No fallback here: an empty key means "legacy profile", which migrateLegacyProfileSecrets fixes.
    const encryptionKey = parsed.encryptionKey || parsed.workspaceEncryptionKey || "";
    return {
      ...defaultBusinessProfile,
      ...parsed,
      encryptionKey,
      adminName: parsed.adminName || parsed.ownerName || "",
      adminEmail: parsed.adminEmail || parsed.ownerEmail || "",
      adminPassword: parsed.adminPassword || parsed.ownerPassword || "",
    };
  } catch {
    return clone(defaultBusinessProfile);
  }
};

export const writeBusinessProfile = (profile) => {
  if (!isBrowser) {
    return;
  }
  window.localStorage.setItem(BUSINESS_PROFILE_KEY, JSON.stringify(profile));
  window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT));
};

// Local encryption is OBFUSCATION, not security. The AES key is stored in the same
// origin's localStorage as the records it protects, so anyone who can read that storage
// can decrypt them. It only stops casual reading of raw values; protect the device and
// browser profile for real confidentiality.
const getEncryptionSecret = (profile = readBusinessProfile()) =>
  profile.encryptionKey || LEGACY_LOCAL_KEY;

const decodeStoredValue = (raw, secret) => {
  const text = String(raw);
  if (!text.startsWith("enc::")) {
    return JSON.parse(text);
  }
  const decrypted = CryptoJS.AES.decrypt(text.slice(5), secret).toString(CryptoJS.enc.Utf8);
  if (!decrypted) {
    throw new Error("decryption produced no data");
  }
  return JSON.parse(decrypted);
};

// Throws when the stored value cannot be decoded. Never substitute an empty list here:
// a later write would then overwrite the real data.
const parseStoredValue = (raw, secret = getEncryptionSecret()) => {
  let value;
  try {
    value = decodeStoredValue(raw, secret);
  } catch (error) {
    throw new Error(`Stored workspace data could not be decoded: ${error.message}`);
  }
  if (!Array.isArray(value)) {
    throw new Error("Stored workspace data is not a list of records.");
  }
  return value;
};

const serializeStoredValue = (value, profile = readBusinessProfile()) => {
  const json = JSON.stringify(value);
  if (!profile.enableLocalEncryption) {
    return json;
  }
  const encrypted = CryptoJS.AES.encrypt(json, getEncryptionSecret(profile)).toString();
  return `enc::${encrypted}`;
};

// Copies the latest raw values (encrypted or plain, exactly as stored) to riskflow_crm_backup:<name>.
// Only the most recent copy is kept. The profile is included because encrypted records
// cannot be read back without the key that lives in the profile.
const backupRawValues = () => {
  if (!isBrowser) {
    return;
  }
  ENTITY_NAMES.forEach((entityName) => {
    const raw = window.localStorage.getItem(storageKey(entityName));
    if (raw !== null) {
      window.localStorage.setItem(`${BACKUP_PREFIX}:${entityName}`, raw);
    }
  });
  const rawProfile = window.localStorage.getItem(BUSINESS_PROFILE_KEY);
  if (rawProfile !== null) {
    window.localStorage.setItem(`${BACKUP_PREFIX}:${BACKUP_PROFILE_NAME}`, rawProfile);
  }
};

// Re-encrypts every entity from the previous profile's secret to the next one atomically.
// Entities that cannot be decoded with the previous secret are left byte-for-byte untouched.
// A mid-loop write error (e.g. QuotaExceededError) rolls back every modified key so entities
// are never left encrypted under mixed keys.
const migrateStorageEncryption = (previousProfile, nextProfile) => {
  if (!isBrowser) {
    return;
  }

  const previousRawByEntity = new Map();
  const preparedByEntity = new Map();
  const corruptDuringMigration = [];

  ENTITY_NAMES.forEach((entityName) => {
    const key = storageKey(entityName);
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return;
    }
    previousRawByEntity.set(entityName, raw);

    let records;
    try {
      records = parseStoredValue(raw, getEncryptionSecret(previousProfile));
    } catch (error) {
      corruptDuringMigration.push([entityName, error]);
      return;
    }

    const nextRaw = serializeStoredValue(records, nextProfile);
    preparedByEntity.set(entityName, { raw: nextRaw, records });
  });

  const writtenEntities = [];
  try {
    preparedByEntity.forEach(({ raw: nextRaw }, entityName) => {
      window.localStorage.setItem(storageKey(entityName), nextRaw);
      writtenEntities.push(entityName);
    });
  } catch (error) {
    writtenEntities.forEach((entityName) => {
      const originalRaw = previousRawByEntity.get(entityName);
      if (originalRaw !== undefined) {
        try {
          window.localStorage.setItem(storageKey(entityName), originalRaw);
        } catch {
          // Best-effort rollback
        }
      }
    });
    ENTITY_NAMES.forEach((entityName) => {
      try {
        window.localStorage.removeItem(`${BACKUP_PREFIX}:mig_${entityName}`);
      } catch {
        // ignore
      }
    });
    throw error;
  }

  corruptDuringMigration.forEach(([entityName, error]) => {
    markCorrupt(entityName, error);
  });
  preparedByEntity.forEach(({ raw: nextRaw, records }, entityName) => {
    markVerified(entityName, nextRaw, records);
  });
  ENTITY_NAMES.forEach((entityName) => {
    try {
      window.localStorage.removeItem(`${BACKUP_PREFIX}:mig_${entityName}`);
    } catch {
      // ignore
    }
  });
};

export const generateEncryptionKey = () => {
  if (isBrowser && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

// Upgrades profiles written by older builds:
// - plaintext appPassword / aiGeneralPassword become PBKDF2 hashes;
// - a profile without its own encryption key gets a random one, and its records are re-encrypted.
// Concurrent callers share one run so the key is never generated twice.
let legacySecretMigration = null;

const migrateLegacyProfileSecretsNow = async () => {
  if (!isBrowser || !window.localStorage.getItem(BUSINESS_PROFILE_KEY)) {
    return;
  }

  const previous = readBusinessProfile();
  const next = { ...previous };
  let changed = false;

  if (previous.appPassword && !previous.appPasswordHash) {
    next.appPasswordHash = await hashSecretForStorage(previous.appPassword);
    next.appPassword = "";
    changed = true;
  }

  if (previous.aiGeneralPassword && !previous.aiGeneralPasswordHash) {
    next.aiGeneralPasswordHash = await hashSecretForStorage(previous.aiGeneralPassword);
    next.aiGeneralPassword = "";
    changed = true;
  }

  if (!previous.encryptionKey && previous.companyName) {
    // The records were encrypted with the shared legacy key. Move them to a per-workspace key.
    next.encryptionKey = generateEncryptionKey();
    migrateStorageEncryption(previous, next);
    changed = true;
  }

  if (changed) {
    writeBusinessProfile(next);
  }
};

export const migrateLegacyProfileSecrets = () => {
  if (!legacySecretMigration) {
    legacySecretMigration = migrateLegacyProfileSecretsNow().finally(() => {
      legacySecretMigration = null;
    });
  }
  return legacySecretMigration;
};

const getCurrentUserId = () => (isBrowser ? window.sessionStorage.getItem(CURRENT_USER_KEY) : null);

const setCurrentUserId = (id) => {
  if (!isBrowser) {
    return;
  }

  if (id) {
    window.sessionStorage.setItem(CURRENT_USER_KEY, id);
    window.sessionStorage.setItem(SESSION_UNLOCK_KEY, "true");
  } else {
    window.sessionStorage.removeItem(CURRENT_USER_KEY);
  }
};

const createTimestampedRecord = (data) => ({
  ...data,
  id: newId(),
  created_date: nowIso(),
  updated_date: nowIso(),
});

const updateTimestampedRecord = (record, patch) => ({
  ...record,
  ...patch,
  updated_date: nowIso(),
});

const requireRecord = (records, id, entityName) => {
  const record = records.find((item) => item.id === id);
  if (!record) {
    throw new Error(`${entityName} record not found`);
  }
  return record;
};

const isLegacyDemoRecord = (entityName, record) => Boolean(legacyDemoIds[entityName]?.has(record?.id));

const sortRecords = (records, sortBy) => {
  if (!sortBy) {
    return records;
  }

  const descending = sortBy.startsWith("-");
  const field = descending ? sortBy.slice(1) : sortBy;
  return [...records].sort((left, right) => {
    const a = left?.[field];
    const b = right?.[field];
    if (a === b) {
      return 0;
    }
    if (a == null) {
      return 1;
    }
    if (b == null) {
      return -1;
    }
    if (typeof a === "number" && typeof b === "number") {
      return descending ? b - a : a - b;
    }
    return descending ? String(b).localeCompare(String(a)) : String(a).localeCompare(String(b));
  });
};

const listEntityRecords = (entityName, sortBy, limit) => {
  const records = sortRecords(readRecords(entityName), sortBy);
  return typeof limit === "number" ? records.slice(0, limit) : records;
};

const can = (user, permission) => {
  const permissions = ROLE_PERMISSIONS[user?.role] || [];
  return permissions.includes("*") || permissions.includes(permission);
};

const countActiveAdmins = (users) =>
  users.filter((user) => user.role === "admin" && user.status !== "inactive").length;

const getCurrentUser = () => {
  const userId = getCurrentUserId();
  if (!userId) {
    return null;
  }
  return readRecords("AppUser").find((user) => user.id === userId) || null;
};

const recordAudit = ({ action, entityType, entityId, entityLabel, details }) => {
  const actor = getCurrentUser();
  const auditLogs = readRecords("AuditLog");
  auditLogs.unshift(
    createTimestampedRecord({
      action,
      entity_type: entityType,
      entity_id: entityId,
      entity_label: entityLabel || "",
      actor_id: actor?.id || "system",
      actor_name: actor?.full_name || "System",
      details: details || "",
    })
  );
  writeRecords("AuditLog", auditLogs.slice(0, 500));
};

// Sign-in and sign-out must not fail because the audit log cannot be written (for example when
// it is undecodable). The session change still goes through, so the failure is only logged.
const recordAuditBestEffort = (entry) => {
  try {
    recordAudit(entry);
  } catch (error) {
    console.error("Audit log entry could not be written", error);
  }
};

const createNotification = ({ title, message, type = "info", targetRole = "all", targetUserId = "", prefKey = null }) => {
  if (prefKey) {
    const profile = readBusinessProfile();
    if (profile[prefKey] === false) {
      return null;
    }
  }
  const notifications = readRecords("Notification");
  const record = createTimestampedRecord({
    title,
    message,
    type,
    target_role: targetRole,
    target_user_id: targetUserId,
    read: false,
  });
  notifications.unshift(record);
  writeRecords("Notification", notifications.slice(0, 200));
  return record;
};

const maybeNotifyLowStock = (previousProduct, nextProduct) => {
  if (!nextProduct) {
    return;
  }
  const prevQty = Number(previousProduct?.stock_quantity ?? Number.POSITIVE_INFINITY);
  const nextQty = Number(nextProduct.stock_quantity || 0);
  const reorderLevel = Number(nextProduct.reorder_level || 0);
  if (nextQty <= reorderLevel && prevQty > reorderLevel) {
    createNotification({
      title: nextQty <= 0 ? "Out of stock alert" : "Low stock alert",
      message: `${nextProduct.name || "Product"} stock is at ${nextQty} (reorder level ${reorderLevel}).`,
      type: nextQty <= 0 ? "error" : "warning",
      prefKey: "notifyLowStock",
    });
  }
};

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Highest number ever issued for an entity. Kept in plain localStorage (not encrypted) so that
// numbers are never reused after a record is deleted.
const docCounterKey = (entityName) => `${STORAGE_PREFIX}:doc_counter:${entityName}`;

const readDocCounter = (entityName) => {
  if (!isBrowser) {
    return 0;
  }
  const value = Number(window.localStorage.getItem(docCounterKey(entityName)));
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
};

const nextDocumentNumber = (prefix, entityName) => {
  // Only exact "PREFIX-<digits>" values count. Malformed document numbers are ignored.
  const pattern = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`);
  const existingMax = readRecords(entityName).reduce((max, record) => {
    const match = pattern.exec(String(record.document_number || ""));
    const value = match ? Number(match[1]) : 0;
    return Number.isSafeInteger(value) && value > max ? value : max;
  }, 0);
  const next = Math.max(readDocCounter(entityName), existingMax) + 1;
  if (isBrowser) {
    window.localStorage.setItem(docCounterKey(entityName), String(next));
  }
  return `${prefix}-${String(next).padStart(4, "0")}`;
};

// The admin password is only needed to create or update the AppUser record.
// Once that has been done, remove the plaintext copy from the stored profile.
const scrubPlaintextAdminPassword = () => {
  const profile = readBusinessProfile();
  if (!profile.adminPassword) {
    return;
  }
  writeBusinessProfile({ ...profile, adminPassword: "", ownerPassword: "" });
};

const ensureOwnerUser = async () => {
  const users = readRecords("AppUser");
  const profile = readBusinessProfile();
  const ownerEmail = profile.adminEmail || profile.companyEmail || "";
  const ownerPassword = profile.adminPassword || "";
  const fullName = profile.adminName || "Admin";

  if (!profile.companyName || !ownerEmail || !ownerPassword) {
    // Only drop the plaintext copy when a real owner account already exists. A lone bootstrap
    // placeholder still needs the password to be replaced once setup completes.
    const isBootstrapPlaceholder =
      users.length === 1 && users[0].email === "admin@riskflowcrm.local";
    if (users.length > 0 && !isBootstrapPlaceholder) {
      scrubPlaintextAdminPassword();
    }
    return users[0] || null;
  }

  if (users.length > 0) {
    if (
      users.length === 1 &&
      users[0].email === "admin@riskflowcrm.local" &&
      ownerEmail &&
      ownerPassword
    ) {
      const [firstName, ...rest] = fullName.split(" ");
      const updatedBootstrapUser = updateTimestampedRecord(users[0], {
        email: ownerEmail.toLowerCase(),
        full_name: fullName,
        first_name: firstName || "Admin",
        last_name: rest.join(" ") || "",
        password_hash: await hashPassword(ownerPassword),
        role: "admin",
        ai_enabled: true,
        status: "active",
      });
      writeRecords("AppUser", [updatedBootstrapUser]);
      scrubPlaintextAdminPassword();
      return updatedBootstrapUser;
    }

    scrubPlaintextAdminPassword();
    return users[0];
  }

  const [firstName, ...rest] = fullName.split(" ");
  const owner = createTimestampedRecord({
    email: ownerEmail.toLowerCase(),
    full_name: fullName,
    first_name: firstName || "Workspace",
    last_name: rest.join(" ") || "Admin",
    role: "admin",
    ai_enabled: true,
    password_hash: await hashPassword(ownerPassword),
    status: "active",
  });

  writeRecords("AppUser", [owner]);
  recordAudit({
    action: "bootstrap_admin",
    entityType: "AppUser",
    entityId: owner.id,
    entityLabel: owner.full_name,
    details: "Created initial admin account from workspace settings.",
  });
  scrubPlaintextAdminPassword();
  return owner;
};

const ensureDefaultWarehouse = () => {
  const warehouses = readRecords("Warehouse");
  if (warehouses.length > 0) {
    return warehouses[0];
  }
  if (corruptEntities.has("Warehouse")) {
    // Undecodable stored warehouses: return an unsaved placeholder instead of overwriting them.
    return { id: "", name: "Main Warehouse", code: "MAIN", location: "", manager_name: "", status: "active" };
  }

  const defaultWarehouse = createTimestampedRecord({
    name: "Main Warehouse",
    code: "MAIN",
    location: "Primary stock room",
    manager_name: "",
    status: "active",
  });
  writeRecords("Warehouse", [defaultWarehouse]);
  return defaultWarehouse;
};

const migrateLegacyDemoData = async () => {
  if (!isBrowser || window.localStorage.getItem(MIGRATION_FLAG_KEY) === "done") {
    return;
  }

  ENTITY_NAMES.forEach((entityName) => {
    const records = readRecords(entityName);
    if (corruptEntities.has(entityName)) {
      return; // Never overwrite data that could not be decoded.
    }
    writeRecords(entityName, records.filter((record) => !isLegacyDemoRecord(entityName, record)));
  });

  ensureDefaultWarehouse();
  await ensureOwnerUser();

  window.localStorage.setItem(MIGRATION_FLAG_KEY, "done");
};

export async function hashPassword(password) {
  const input = String(password || "");
  if (!isBrowser || !window.crypto?.subtle) {
    // Never fall back to storing the password in clear text.
    throw new Error("Secure password hashing is not available in this browser");
  }
  const salt = randomString(24);
  const iterations = 150000;
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    encoder.encode(input),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  const hash = Array.from(new Uint8Array(bits))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `pbkdf2$${iterations}$${salt}$${hash}`;
}

// Hash for a workspace secret (app lock, AI chat password). Refuses to store the
// "plain:" fallback that hashPassword returns when Web Crypto is unavailable.
export const hashSecretForStorage = async (value) => {
  const hash = await hashPassword(value);
  if (hash.startsWith("plain:")) {
    throw new Error("Secure password hashing is not available in this browser context.");
  }
  return hash;
};

export async function verifyPassword(password, storedHash) {
  if (!storedHash) {
    return false;
  }
  // Plaintext hashes are never accepted, whatever the browser supports.
  if (String(storedHash).startsWith("plain:")) {
    return false;
  }

  if (String(storedHash).startsWith("pbkdf2$")) {
    if (!isBrowser || !window.crypto?.subtle) {
      return false;
    }
    const [, iterationText, salt, expected] = String(storedHash).split("$");
    const iterations = Number(iterationText || 150000);
    const encoder = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      encoder.encode(String(password || "")),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await window.crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: encoder.encode(salt || ""),
        iterations,
        hash: "SHA-256",
      },
      keyMaterial,
      256
    );
    const hash = Array.from(new Uint8Array(bits))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return timingSafeEqual(hash, expected);
  }

  const legacyHash = await (async () => {
    const input = String(password || "");
    if (!isBrowser || !window.crypto?.subtle) {
      return null;
    }
    const data = new TextEncoder().encode(input);
    const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  })();
  return legacyHash !== null && timingSafeEqual(legacyHash, storedHash);
}

const normalizeProduct = (data) => {
  const warehouse = readRecords("Warehouse").find((item) => item.id === data.warehouse_id) || ensureDefaultWarehouse();
  const stock = Number(data.stock_quantity || 0);
  const reorderLevel = Number(data.reorder_level || 0);
  const unitPrice = roundMoney(data.unit_price || 0);
  const costPrice = roundMoney(data.cost_price || 0);
  return {
    ...data,
    name: String(data.name || "").trim(),
    sku: String(data.sku || "").trim().toUpperCase(),
    stock_quantity: stock,
    reorder_level: reorderLevel,
    unit_price: unitPrice,
    cost_price: costPrice,
    status: data.status || "active",
    warehouse_id: data.warehouse_id || warehouse.id,
    warehouse_name: data.warehouse_name || warehouse.name,
    inventory_value: roundMoney(stock * costPrice),
  };
};

const updateProductInventoryValue = (product) => ({
  ...product,
  inventory_value: roundMoney(Number(product.stock_quantity || 0) * Number(product.cost_price || 0)),
});

const ensureUniqueProductSku = (products, sku, excludeId = null) => {
  const normalizedSku = String(sku || "").trim().toUpperCase();
  if (!normalizedSku) {
    throw new Error("SKU is required");
  }
  const duplicate = products.find(
    (product) => product.sku === normalizedSku && product.id !== excludeId
  );
  if (duplicate) {
    throw new Error(`A product with SKU "${normalizedSku}" already exists`);
  }
};

const normalizeSupplier = (data) => ({
  ...data,
  status: data.status || "active",
  payment_terms: data.payment_terms || "Net 30",
});

const normalizeExpense = (data) => ({
  ...data,
  amount: Number(data.amount || 0),
  category: data.category || "operations",
  expense_date: data.expense_date || today(),
  payment_status: data.payment_status || "paid",
});

const normalizeWarehouse = (data) => ({
  ...data,
  code: (data.code || "").toUpperCase(),
  status: data.status || "active",
});

// Merges a patch into a quote or sales order. When the amounts that drive the totals change, any
// stored tax_amount / total_amount that the patch does not supply is dropped, so it is derived again.
const withRecomputedTotals = (existing, patch) => {
  const merged = { ...existing, ...patch };
  const touchesTotals = ["subtotal", "tax_rate", "discount_amount"].some((key) => patch[key] !== undefined);
  if (touchesTotals) {
    if (patch.tax_amount === undefined) {
      delete merged.tax_amount;
    }
    if (patch.total_amount === undefined) {
      delete merged.total_amount;
    }
  }
  return merged;
};

// Shared totals rule for quotes and sales orders: tax and total are derived from
// subtotal, tax_rate and discount unless the caller supplies them explicitly.
const computeDocumentTotals = (data, profile) => {
  const subtotal = roundMoney(data.subtotal || 0);
  const taxRate = Number(data.tax_rate ?? profile.taxRate ?? 0);
  const taxAmount = roundMoney(data.tax_amount ?? (subtotal * taxRate) / 100);
  const discountAmount = roundMoney(data.discount_amount || 0);
  const totalAmount = roundMoney(data.total_amount ?? subtotal + taxAmount - discountAmount);
  return { subtotal, taxRate, taxAmount, discountAmount, totalAmount };
};

const normalizeQuote = (data) => {
  const profile = readBusinessProfile();
  const { subtotal, taxRate, taxAmount, discountAmount, totalAmount } = computeDocumentTotals(data, profile);
  return {
    ...data,
    document_number: data.document_number || nextDocumentNumber(profile.quotePrefix || "QT", "Quote"),
    quote_date: data.quote_date || today(),
    valid_until: data.valid_until || today(),
    status: data.status || "draft",
    subtotal,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    discount_amount: discountAmount,
    total_amount: totalAmount,
    approval_status: data.approval_status || "not_required",
  };
};

const normalizeSalesOrder = (data) => {
  const profile = readBusinessProfile();
  const { subtotal, taxRate, taxAmount, discountAmount, totalAmount } = computeDocumentTotals(data, profile);
  return {
    ...data,
    document_number: data.document_number || nextDocumentNumber(profile.orderPrefix || "SO", "SalesOrder"),
    order_date: data.order_date || today(),
    due_date: data.due_date || today(),
    status: data.status || "draft",
    subtotal,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    discount_amount: discountAmount,
    total_amount: totalAmount,
  };
};

const normalizePayment = (data) => {
  const profile = readBusinessProfile();
  const amount = roundMoney(data.amount || 0);
  if (amount <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }
  const referenceType = data.reference_type || "manual";
  return {
    ...data,
    document_number: data.document_number || nextDocumentNumber(profile.paymentPrefix || "PAY", "Payment"),
    amount,
    payment_date: data.payment_date || today(),
    method: data.method || "bank_transfer",
    status: data.status || "received",
    reference_type: referenceType,
    // Sale payments must keep their sale id, otherwise syncSalePayments cannot find them again.
    reference_id: referenceType === "sales_order" || referenceType === "sale" ? data.reference_id || "" : "",
  };
};

const createSalePayload = (data, product) => {
  const quantity = Number(data.quantity || 0);
  const unitPrice = roundMoney(data.unit_price ?? product.unit_price ?? 0);
  const saleDate = data.sale_date || today();
  if (product.status !== "active") {
    throw new Error("Only active products can be sold");
  }
  if (quantity <= 0) {
    throw new Error("Sale quantity must be greater than zero");
  }
  if (Number(product.stock_quantity || 0) < quantity) {
    throw new Error("Not enough stock available for this sale");
  }
  return {
    ...data,
    product_id: product.id,
    product_name: product.name,
    warehouse_id: product.warehouse_id || "",
    warehouse_name: product.warehouse_name || "",
    quantity,
    unit_price: unitPrice,
    total_amount: roundMoney(quantity * unitPrice),
    sale_date: saleDate,
    payment_status: data.payment_status || "paid",
    channel: data.channel || "direct",
  };
};

const createPurchasePayload = (data, supplier, product) => {
  const quantity = Number(data.quantity || 0);
  const unitCost = roundMoney(data.unit_cost ?? product.cost_price ?? 0);
  const orderDate = data.order_date || today();
  if (supplier.status !== "active") {
    throw new Error("Only active suppliers can be used for purchase orders");
  }
  if (product.status === "discontinued") {
    throw new Error("Discontinued products cannot be added to purchase orders");
  }
  if (quantity <= 0) {
    throw new Error("Purchase quantity must be greater than zero");
  }
  if (unitCost < 0) {
    throw new Error("Unit cost cannot be negative");
  }
  return {
    ...data,
    supplier_id: supplier.id,
    supplier_name: supplier.name,
    product_id: product.id,
    product_name: product.name,
    warehouse_id: product.warehouse_id || "",
    warehouse_name: product.warehouse_name || "",
    quantity,
    unit_cost: unitCost,
    total_amount: roundMoney(quantity * unitCost),
    order_date: orderDate,
    expected_date: data.expected_date || orderDate,
    status: data.status || "ordered",
    payment_status: data.payment_status || "pending",
  };
};

// Pure threshold check. Returns the approval_status a new record should start with.
const initialApprovalStatus = (amount, threshold) =>
  roundMoney(amount) <= Number(threshold || 0) ? "approved" : "pending";

const isApprovedStatus = (status) => status === "approved" || status === "not_required";

// A purchase order holds stock only when it is received and approved. Records written before
// stock_applied existed fall back to their status, which is how stock was applied back then.
const purchaseStockApplied = (order) =>
  typeof order.stock_applied === "boolean"
    ? order.stock_applied
    : order.status === "received";

// Creates the approval request for an entity that already exists (so entityId is its real id).
const createApprovalRequest = ({ entityType, entityId, title, amount, threshold, requestedRole = "admin" }) => {
  const numericAmount = roundMoney(amount);
  const requests = readRecords("ApprovalRequest");
  requests.unshift(
    createTimestampedRecord({
      entity_type: entityType,
      entity_id: entityId,
      title,
      amount: numericAmount,
      threshold: Number(threshold || 0),
      requested_role: requestedRole,
      status: "pending",
      decision_note: "",
    })
  );
  writeRecords("ApprovalRequest", requests);
  createNotification({
    title: "Approval required",
    message: `${title} requires approval before completion.`,
    type: "warning",
    targetRole: requestedRole,
    prefKey: "notifyApprovals",
  });
};

const removeOrphanedApprovals = (entityType, entityId) => {
  const requests = readRecords("ApprovalRequest");
  const kept = requests.filter(
    (req) => !(req.entity_type === entityType && req.entity_id === entityId && req.status === "pending")
  );
  if (kept.length !== requests.length) {
    writeRecords("ApprovalRequest", kept);
  }
};

const syncPendingApprovalRequest = ({ entityType, entityId, title, amount, threshold, requestedRole = "admin" }) => {
  const requests = readRecords("ApprovalRequest");
  const numericAmount = roundMoney(amount);
  const existingIndex = requests.findIndex(
    (req) => req.entity_type === entityType && req.entity_id === entityId && req.status === "pending"
  );
  if (existingIndex >= 0) {
    requests[existingIndex] = updateTimestampedRecord(requests[existingIndex], {
      title,
      amount: numericAmount,
      threshold: Number(threshold || 0),
    });
    writeRecords("ApprovalRequest", requests);
  } else {
    createApprovalRequest({ entityType, entityId, title, amount: numericAmount, threshold, requestedRole });
  }
};

const syncSalesOrderPayments = (orderId) => {
  if (!orderId) {
    return null;
  }

  const orders = readRecords("SalesOrder");
  const orderIndex = orders.findIndex((order) => order.id === orderId);
  if (orderIndex === -1) {
    return null;
  }

  const relatedPayments = readRecords("Payment").filter(
    (payment) => payment.reference_type === "sales_order" && payment.reference_id === orderId
  );
  const collectedAmount = roundMoney(relatedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0));
  const totalAmount = roundMoney(orders[orderIndex].total_amount || 0);
  const balanceDue = roundMoney(Math.max(0, totalAmount - collectedAmount));
  const paymentStatus = collectedAmount <= 0 ? "unpaid" : balanceDue <= 0 ? "paid" : "partial";
  const nextStatus =
    orders[orderIndex].status === "cancelled"
      ? "cancelled"
      : paymentStatus === "paid"
        ? "completed"
        : orders[orderIndex].status === "draft"
          ? "draft"
          : "confirmed";

  orders[orderIndex] = updateTimestampedRecord(orders[orderIndex], {
    collected_amount: collectedAmount,
    balance_due: balanceDue,
    payment_status: paymentStatus,
    status: nextStatus,
  });
  writeRecords("SalesOrder", orders);
  return orders[orderIndex];
};

const syncSalePayments = (saleRecord) => {
  if (!saleRecord?.id) {
    return null;
  }

  const payments = readRecords("Payment");
  const relatedPayments = payments.filter(
    (payment) => payment.reference_type === "sale" && payment.reference_id === saleRecord.id
  );

  if (saleRecord.payment_status !== "paid") {
    if (relatedPayments.length > 0) {
      writeRecords(
        "Payment",
        payments.filter((payment) => !(payment.reference_type === "sale" && payment.reference_id === saleRecord.id))
      );
    }
    return null;
  }

  // Passing the existing document number stops an update from consuming a new number.
  const paymentPayload = normalizePayment({
    reference_type: "sale",
    reference_id: saleRecord.id,
    customer_name: saleRecord.customer_name,
    amount: saleRecord.total_amount,
    payment_date: saleRecord.sale_date || today(),
    method: relatedPayments[0]?.method || "cash",
    status: "received",
    document_number: relatedPayments[0]?.document_number,
  });

  let nextPayments;
  if (relatedPayments.length === 0) {
    nextPayments = [createTimestampedRecord(paymentPayload), ...payments];
  } else {
    const primaryPayment = relatedPayments[0];
    const updatedPayment = updateTimestampedRecord(primaryPayment, {
      ...paymentPayload,
      document_number: primaryPayment.document_number,
    });
    nextPayments = payments
      .filter((payment) => !(payment.reference_type === "sale" && payment.reference_id === saleRecord.id))
      .concat(updatedPayment);
  }

  writeRecords("Payment", nextPayments);
  return paymentPayload;
};

const adjustProductStock = (products, productId, delta) => {
  const index = products.findIndex((item) => item.id === productId);
  if (index === -1) {
    throw new Error("Product record not found");
  }
  const nextQuantity = Number(products[index].stock_quantity || 0) + Number(delta || 0);
  if (nextQuantity < 0) {
    throw new Error("Stock quantity cannot go below zero");
  }
  products[index] = updateProductInventoryValue(
    updateTimestampedRecord(products[index], {
      stock_quantity: nextQuantity,
    })
  );
  return products[index];
};

// Only links by id are removed. Matching on names would also delete records that belong to
// a different contact who happens to share the same name.
const removeContactRelations = (contact) => {
  const unlinked = (entityName, field) => {
    const records = readRecords(entityName);
    const kept = records.filter((record) => record[field] !== contact.id);
    if (kept.length !== records.length) {
      writeRecords(entityName, kept);
    }
  };
  unlinked("Deal", "contact_id");
  unlinked("Activity", "related_id");
  unlinked("Quote", "contact_id");
  unlinked("SalesOrder", "contact_id");
};

const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });

const createEntityStore = (entityName) => ({
  async list(sortBy, limit) {
    return listEntityRecords(entityName, sortBy, limit);
  },
  async create(data) {
    const records = readRecords(entityName);
    const record = createTimestampedRecord(data);
    records.push(record);
    writeRecords(entityName, records);
    recordAudit({ action: "create", entityType: entityName, entityId: record.id, entityLabel: record.name || record.title || record.id });
    return clone(record);
  },
  async update(id, data) {
    const records = readRecords(entityName);
    const index = records.findIndex((record) => record.id === id);
    if (index === -1) {
      throw new Error(`${entityName} record not found`);
    }
    records[index] = updateTimestampedRecord(records[index], data);
    writeRecords(entityName, records);
    recordAudit({ action: "update", entityType: entityName, entityId: id, entityLabel: records[index].name || records[index].title || id });
    return clone(records[index]);
  },
  async delete(id) {
    writeRecords(
      entityName,
      readRecords(entityName).filter((record) => record.id !== id)
    );
    recordAudit({ action: "delete", entityType: entityName, entityId: id, entityLabel: id });
    return { success: true };
  },
});

const isHighRiskSeverity = (severity) => severity === "high" || severity === "critical";

const baseRiskAssessmentStore = createEntityStore("RiskAssessment");

const entities = {
  Contact: createEntityStore("Contact"),
  Deal: createEntityStore("Deal"),
  RiskAssessment: {
    ...baseRiskAssessmentStore,
    async create(data) {
      const record = await baseRiskAssessmentStore.create(data);
      if (isHighRiskSeverity(record.severity)) {
        createNotification({
          title: `Risk flagged (${record.severity})`,
          message: `${record.title || "Risk assessment"} was logged as ${record.severity} severity.`,
          type: record.severity === "critical" ? "error" : "warning",
          prefKey: "notifyRiskChanges",
        });
      }
      return record;
    },
    async update(id, data) {
      const existing = readRecords("RiskAssessment").find((item) => item.id === id);
      const updated = await baseRiskAssessmentStore.update(id, data);
      if (
        existing &&
        updated.severity !== existing.severity &&
        isHighRiskSeverity(updated.severity)
      ) {
        createNotification({
          title: `Risk escalated (${updated.severity})`,
          message: `${updated.title || "Risk assessment"} changed from ${existing.severity || "unknown"} to ${updated.severity}.`,
          type: updated.severity === "critical" ? "error" : "warning",
          prefKey: "notifyRiskChanges",
        });
      }
      return updated;
    },
  },
  OnboardingClient: createEntityStore("OnboardingClient"),
  Activity: createEntityStore("Activity"),
  Product: createEntityStore("Product"),
  Sale: createEntityStore("Sale"),
  Supplier: createEntityStore("Supplier"),
  PurchaseOrder: createEntityStore("PurchaseOrder"),
  Expense: createEntityStore("Expense"),
  AppUser: createEntityStore("AppUser"),
  Warehouse: createEntityStore("Warehouse"),
  StockAdjustment: createEntityStore("StockAdjustment"),
  Quote: createEntityStore("Quote"),
  SalesOrder: createEntityStore("SalesOrder"),
  Payment: createEntityStore("Payment"),
  ApprovalRequest: createEntityStore("ApprovalRequest"),
  AuditLog: createEntityStore("AuditLog"),
  Notification: createEntityStore("Notification"),
  Task: createEntityStore("Task"),
};

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Validates a backup snapshot and returns the records for every known entity.
// Unknown entity keys are ignored. Missing entities import as an empty list.
const parseBackupPayload = (snapshot) => {
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.payload)) {
    throw new Error('Invalid backup file: expected an object with a "payload" section.');
  }

  const result = {};
  ENTITY_NAMES.forEach((entityName) => {
    const value = snapshot.payload[entityName];
    if (value === undefined) {
      result[entityName] = [];
      return;
    }
    if (!Array.isArray(value)) {
      throw new Error(`Invalid backup file: "${entityName}" must be a list of records.`);
    }
    value.forEach((record, index) => {
      if (!isPlainObject(record) || typeof record.id !== "string" || !record.id) {
        throw new Error(`Invalid backup file: ${entityName} record #${index + 1} has no string "id".`);
      }
    });
    result[entityName] = clone(value);
  });

  const hasActiveAdmin = result.AppUser.some((user) => user.role === "admin" && user.status !== "inactive");
  if (!hasActiveAdmin) {
    throw new Error("Invalid backup file: it must include at least one active admin user.");
  }

  return result;
};

const offsetLocalDate = (daysOffset) => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Populates the workspace with realistic B2B CRM sample data.
 * Idempotent by default: skips any entity collection that already has records unless `{ force: true }`.
 * Returns an object with the count of created items per collection and `total`.
 */
const seedDemoDataInternal = async ({ force = false } = {}) => {
  const counts = {
    warehouses: 0,
    suppliers: 0,
    contacts: 0,
    deals: 0,
    onboardingClients: 0,
    riskAssessments: 0,
    products: 0,
    sales: 0,
    quotes: 0,
    salesOrders: 0,
    payments: 0,
    purchaseOrders: 0,
    expenses: 0,
    activities: 0,
    total: 0,
  };

  const shouldSeed = (entityName) => force || readRecords(entityName).length === 0;
  const profile = readBusinessProfile();

  // 1. Warehouses (3)
  let warehouses = readRecords("Warehouse");
  if (shouldSeed("Warehouse")) {
    const newWarehouses = [
      { name: "North American Hub", code: "NA-HUB", location: "Chicago, IL", manager_name: "Elena Rostova", status: "active" },
      { name: "EMEA Distribution Center", code: "EMEA-DC", location: "Rotterdam, NL", manager_name: "Henrik Lindqvist", status: "active" },
      { name: "APAC Fulfillment Depot", code: "APAC-FD", location: "Singapore", manager_name: "Kenji Takahashi", status: "active" },
    ].map(createTimestampedRecord);
    warehouses = force ? [...warehouses, ...newWarehouses] : newWarehouses;
    writeRecords("Warehouse", warehouses);
    counts.warehouses = newWarehouses.length;
  }

  // 2. Suppliers (3)
  let suppliers = readRecords("Supplier");
  if (shouldSeed("Supplier")) {
    const newSuppliers = [
      { name: "Apex Silicon Systems", contact_name: "David Mercer", email: "orders@apexsilicon.example", phone: "+1 312 555 0148", category: "hardware", payment_terms: "Net 30", status: "active" },
      { name: "Nordic Cloud Logistics", contact_name: "Sofia Berg", email: "billing@nordiccloud.example", phone: "+31 10 555 0192", category: "logistics", payment_terms: "Net 45", status: "active" },
      { name: "Meridian Compliance Partners", contact_name: "Priya Nair", email: "accounts@meridiancomp.example", phone: "+65 6555 0134", category: "compliance", payment_terms: "Net 15", status: "active" },
    ].map((item) => createTimestampedRecord(normalizeSupplier(item)));
    suppliers = force ? [...suppliers, ...newSuppliers] : newSuppliers;
    writeRecords("Supplier", suppliers);
    counts.suppliers = newSuppliers.length;
  }

  // 3. Contacts (8)
  let contacts = readRecords("Contact");
  if (shouldSeed("Contact")) {
    const newContacts = [
      { first_name: "Rachel", last_name: "Lin", email: "rachel.lin@vanguardfin.example", phone: "+1 415 555 0101", company: "Vanguard Financial Group", job_title: "VP of Risk Operations", status: "customer", source: "referral", lifetime_value: 145000, notes: "Key enterprise sponsor for Q4 compliance rollout." },
      { first_name: "Marcus", last_name: "Vance", email: "m.vance@heliosenergy.example", phone: "+1 713 555 0114", company: "Helios Energy Corp", job_title: "Chief Procurement Officer", status: "customer", source: "event", lifetime_value: 98500, notes: "Prefers consolidated quarterly invoicing." },
      { first_name: "Claire", last_name: "Dupont", email: "claire.dupont@atelierbank.example", phone: "+33 1 55 50 01 23", company: "Atelier Private Bank", job_title: "Head of KYC", status: "prospect", source: "website", lifetime_value: 0, notes: "Evaluating automated onboarding workflow." },
      { first_name: "Arjun", last_name: "Mehta", email: "arjun@kestrelhealth.example", phone: "+91 80 5550 0189", company: "Kestrel Health Systems", job_title: "Director of Security", status: "prospect", source: "cold_call", lifetime_value: 0, notes: "Technical review scheduled next week." },
      { first_name: "Hannah", last_name: "Kowalski", email: "h.kowalski@balticfreight.example", phone: "+48 22 555 0166", company: "Baltic Freight SA", job_title: "Operations Manager", status: "lead", source: "social_media", lifetime_value: 0, notes: "Downloaded supply-chain risk checklist." },
      { first_name: "Tomas", last_name: "Herrera", email: "therrera@andestrade.example", phone: "+56 2 5550 0177", company: "Andes Trade Holdings", job_title: "Finance Controller", status: "customer", source: "referral", lifetime_value: 64200, notes: "Expanding into two additional warehouses." },
      { first_name: "Mei", last_name: "Zhou", email: "mei.zhou@pacificsemi.example", phone: "+65 6555 0155", company: "Pacific Semiconductors", job_title: "Supply Chain Lead", status: "lead", source: "event", lifetime_value: 0, notes: "Met at APAC Risk & Ops Summit." },
      { first_name: "Liam", last_name: "O'Connor", email: "liam@emeraldfund.example", phone: "+353 1 555 0199", company: "Emerald Capital Fund", job_title: "Managing Partner", status: "churned", source: "other", lifetime_value: 28000, notes: "Paused subscription pending fund restructuring." },
    ].map(createTimestampedRecord);
    contacts = force ? [...contacts, ...newContacts] : newContacts;
    writeRecords("Contact", contacts);
    counts.contacts = newContacts.length;
  }

  // 4. Deals (6 across all 5 stages)
  let deals = readRecords("Deal");
  if (shouldSeed("Deal")) {
    const c = (idx) => contacts[idx] || {};
    const cName = (idx) => `${c(idx).first_name || ""} ${c(idx).last_name || ""}`.trim();
    const newDeals = [
      { title: "Atelier Bank KYC Automation", value: 84000, probability: 25, stage: "discovery", priority: "high", contact_id: c(2).id || "", contact_name: cName(2), expected_close_date: offsetLocalDate(45), notes: "Scoping multi-jurisdiction verification rules." },
      { title: "Kestrel Health Compliance Suite", value: 52000, probability: 35, stage: "discovery", priority: "medium", contact_id: c(3).id || "", contact_name: cName(3), expected_close_date: offsetLocalDate(52), notes: "Initial architecture walkthrough complete." },
      { title: "Baltic Freight Fleet Telemetry", value: 41500, probability: 55, stage: "proposal", priority: "medium", contact_id: c(4).id || "", contact_name: cName(4), expected_close_date: offsetLocalDate(28), notes: "Formal pricing proposal delivered." },
      { title: "Vanguard Enterprise Renewal", value: 120000, probability: 80, stage: "negotiation", priority: "high", contact_id: c(0).id || "", contact_name: cName(0), expected_close_date: offsetLocalDate(12), notes: "Legal redlines nearly finalized." },
      { title: "Helios Global Risk Rollout", value: 96000, probability: 100, stage: "closed_won", priority: "high", contact_id: c(1).id || "", contact_name: cName(1), expected_close_date: offsetLocalDate(-10), notes: "Signed 24-month master services agreement." },
      { title: "Emerald Fund Legacy Migration", value: 33000, probability: 0, stage: "closed_lost", priority: "low", contact_id: c(7).id || "", contact_name: cName(7), expected_close_date: offsetLocalDate(-18), notes: "Budget deferred to next fiscal year." },
    ].map(createTimestampedRecord);
    deals = force ? [...deals, ...newDeals] : newDeals;
    writeRecords("Deal", deals);
    counts.deals = newDeals.length;
  }

  // 5. Onboarding Clients (4 at different KYC stages)
  if (shouldSeed("OnboardingClient")) {
    const newClients = [
      { client_name: "Nadia Al-Mansoor", company: "Crescent Treasury Partners", email: "nadia@crescenttreasury.example", phone: "+971 4 555 0141", nationality: "Emirati", date_of_birth: "1986-04-12", id_number: "AE-8841209", investment_amount: 450000, risk_profile: "moderate", source_of_funds: "Institutional equity", onboarding_stage: "intake", priority: "high", kyc_status: "pending", assigned_to: "Elena Rostova", documents_required: 5, target_completion_date: offsetLocalDate(21), notes: "Awaiting corporate charter upload." },
      { client_name: "Soren Bakke", company: "Fjord Maritime Ventures", email: "soren@fjordmaritime.example", phone: "+47 21 555 0133", nationality: "Norwegian", date_of_birth: "1979-11-03", id_number: "NO-5520194", investment_amount: 780000, risk_profile: "conservative", source_of_funds: "Operating revenue", onboarding_stage: "kyc_verification", priority: "medium", kyc_status: "in_review", assigned_to: "Henrik Lindqvist", documents_required: 6, target_completion_date: offsetLocalDate(10), notes: "Beneficial ownership checks underway." },
      { client_name: "Gabriela Silva", company: "Solstice Capital Brasil", email: "gsilva@solsticecap.example", phone: "+55 11 5550 0162", nationality: "Brazilian", date_of_birth: "1988-08-27", id_number: "BR-3310948", investment_amount: 320000, risk_profile: "aggressive", source_of_funds: "Private capital pool", onboarding_stage: "document_collection", priority: "high", kyc_status: "rejected", assigned_to: "Priya Nair", documents_required: 4, target_completion_date: offsetLocalDate(-3), notes: "Tax residency certificate expired; resubmission requested." },
      { client_name: "Julian Brooks", company: "Harborview Asset Mgmt", email: "jbrooks@harborview.example", phone: "+44 20 7555 0188", nationality: "British", date_of_birth: "1981-02-19", id_number: "UK-9914275", investment_amount: 1200000, risk_profile: "moderate", source_of_funds: "Fund subscriptions", onboarding_stage: "completed", priority: "low", kyc_status: "approved", assigned_to: "Elena Rostova", documents_required: 5, target_completion_date: offsetLocalDate(-15), notes: "Fully verified and active." },
    ].map(createTimestampedRecord);
    const existing = readRecords("OnboardingClient");
    writeRecords("OnboardingClient", force ? [...existing, ...newClients] : newClients);
    counts.onboardingClients = newClients.length;
  }

  // 6. Risk Assessments (6 spanning low -> critical, mix of overdue & upcoming review dates)
  if (shouldSeed("RiskAssessment")) {
    const newRisks = [
      { title: "Single-Source Chip Supply Delay", category: "operational", severity: "critical", likelihood: "likely", impact_score: 9, status: "mitigating", owner: "Kenji Takahashi", review_date: offsetLocalDate(-12), description: "Primary silicon vendor faces 6-week fab turnaround backlog.", mitigation_plan: "Qualifying secondary distributor and raising safety stock buffer." },
      { title: "Cross-Border AML Rule Update", category: "compliance", severity: "high", likelihood: "almost_certain", impact_score: 8, status: "analyzing", owner: "Priya Nair", review_date: offsetLocalDate(-5), description: "Updated regional beneficial ownership disclosure standards effective next quarter.", mitigation_plan: "Updating KYC intake templates and automated screening rules." },
      { title: "FX Volatility in EUR/USD Contracts", category: "market", severity: "high", likelihood: "possible", impact_score: 7, status: "identified", owner: "Elena Rostova", review_date: offsetLocalDate(7), description: "Unhedged multi-year EMEA contracts exposed to currency swings.", mitigation_plan: "Evaluating 6-month forward hedging thresholds with treasury." },
      { title: "Extended Receivable Days (Net 60)", category: "liquidity", severity: "medium", likelihood: "possible", impact_score: 6, status: "mitigating", owner: "Tomas Herrera", review_date: offsetLocalDate(18), description: "Two large energy accounts shifted to longer settlement cycles.", mitigation_plan: "Offering 1.5% early payment discount and automated dunning alerts." },
      { title: "Enterprise Customer Credit Exposure", category: "credit", severity: "medium", likelihood: "unlikely", impact_score: 5, status: "accepted", owner: "Henrik Lindqvist", review_date: offsetLocalDate(35), description: "Concentration risk in top 3 accounts representing 42% of ARR.", mitigation_plan: "Quarterly credit monitoring and balanced pipeline diversification." },
      { title: "Minor Documentation Formatting Drift", category: "strategic", severity: "low", likelihood: "rare", impact_score: 2, status: "resolved", owner: "Elena Rostova", review_date: offsetLocalDate(60), description: "Inconsistent invoice footer disclaimers across regional templates.", mitigation_plan: "Standardized invoice footer fields in workspace settings." },
    ].map(createTimestampedRecord);
    const existing = readRecords("RiskAssessment");
    writeRecords("RiskAssessment", force ? [...existing, ...newRisks] : newRisks);
    counts.riskAssessments = newRisks.length;
  }

  // 7. Products (8: 5 healthy, 2 low-stock, 1 out-of-stock)
  let products = readRecords("Product");
  if (shouldSeed("Product")) {
    const wh = (idx) => warehouses[idx % Math.max(warehouses.length, 1)] || { id: "", name: "Main Warehouse" };
    const skuSuffix = force ? `-${randomString(3).toUpperCase()}` : "";
    const newProducts = [
      { name: "RiskCore Analytics Suite", sku: `RF-RCS-100${skuSuffix}`, category: "analytics", unit_price: 2400, cost_price: 620, stock_quantity: 45, reorder_level: 10, status: "active", warehouse_id: wh(0).id, warehouse_name: wh(0).name },
      { name: "KYC AutoVerify Module", sku: `RF-KYC-210${skuSuffix}`, category: "compliance", unit_price: 1850, cost_price: 490, stock_quantity: 32, reorder_level: 8, status: "active", warehouse_id: wh(1).id, warehouse_name: wh(1).name },
      { name: "Hardware Security Token Pro", sku: `RF-HST-305${skuSuffix}`, category: "hardware", unit_price: 145, cost_price: 68, stock_quantity: 120, reorder_level: 25, status: "active", warehouse_id: wh(0).id, warehouse_name: wh(0).name },
      { name: "Encrypted Edge Gateway", sku: `RF-EEG-420${skuSuffix}`, category: "hardware", unit_price: 980, cost_price: 510, stock_quantity: 28, reorder_level: 10, status: "active", warehouse_id: wh(2).id, warehouse_name: wh(2).name },
      { name: "AuditTrail Compliance Pack", sku: `RF-ATC-515${skuSuffix}`, category: "software", unit_price: 1290, cost_price: 310, stock_quantity: 60, reorder_level: 12, status: "active", warehouse_id: wh(1).id, warehouse_name: wh(1).name },
      // 2 low-stock items (0 < stock_quantity <= reorder_level)
      { name: "Smart Sensor Node v4", sku: `RF-SSN-601${skuSuffix}`, category: "hardware", unit_price: 320, cost_price: 175, stock_quantity: 4, reorder_level: 15, status: "active", warehouse_id: wh(2).id, warehouse_name: wh(2).name },
      { name: "Cold-Chain Data Logger", sku: `RF-CDL-702${skuSuffix}`, category: "hardware", unit_price: 210, cost_price: 112, stock_quantity: 3, reorder_level: 10, status: "active", warehouse_id: wh(0).id, warehouse_name: wh(0).name },
      // 1 out-of-stock item (stock_quantity === 0)
      { name: "Biometric Reader Terminal", sku: `RF-BRT-899${skuSuffix}`, category: "hardware", unit_price: 760, cost_price: 420, stock_quantity: 0, reorder_level: 8, status: "active", warehouse_id: wh(1).id, warehouse_name: wh(1).name },
    ].map((item) => createTimestampedRecord({
      ...item,
      inventory_value: roundMoney(item.stock_quantity * item.cost_price),
    }));
    products = force ? [...products, ...newProducts] : newProducts;
    writeRecords("Product", products);
    counts.products = newProducts.length;
  }

  // 8. Sales (6) — recorded with final demo stock already reflected above
  if (shouldSeed("Sale") && products.length > 0) {
    const p = (idx) => products[idx % products.length];
    const cName = (idx) => {
      const contact = contacts[idx % Math.max(contacts.length, 1)];
      return contact ? `${contact.first_name || ""} ${contact.last_name || ""}`.trim() : "Enterprise Client";
    };
    const newSales = [
      { prodIdx: 0, qty: 4, custIdx: 0, daysAgo: 2, payment_status: "paid", channel: "direct" },
      { prodIdx: 1, qty: 3, custIdx: 1, daysAgo: 6, payment_status: "paid", channel: "renewal" },
      { prodIdx: 2, qty: 18, custIdx: 5, daysAgo: 9, payment_status: "paid", channel: "partner" },
      { prodIdx: 3, qty: 5, custIdx: 2, daysAgo: 14, payment_status: "pending", channel: "direct" },
      { prodIdx: 4, qty: 2, custIdx: 3, daysAgo: 21, payment_status: "paid", channel: "online" },
      { prodIdx: 5, qty: 6, custIdx: 4, daysAgo: 27, payment_status: "paid", channel: "direct" },
    ].map(({ prodIdx, qty, custIdx, daysAgo, payment_status, channel }) => {
      const product = p(prodIdx);
      const unitPrice = roundMoney(product.unit_price || 0);
      return createTimestampedRecord({
        product_id: product.id,
        product_name: product.name,
        warehouse_id: product.warehouse_id || "",
        warehouse_name: product.warehouse_name || "",
        customer_name: cName(custIdx),
        quantity: qty,
        unit_price: unitPrice,
        total_amount: roundMoney(qty * unitPrice),
        sale_date: offsetLocalDate(-daysAgo),
        payment_status,
        channel,
      });
    });
    const existing = readRecords("Sale");
    writeRecords("Sale", force ? [...newSales, ...existing] : newSales);
    counts.sales = newSales.length;
  }

  // 9. Quotes (4)
  if (shouldSeed("Quote")) {
    const c = (idx) => contacts[idx % Math.max(contacts.length, 1)] || {};
    const cName = (idx) => `${c(idx).first_name || ""} ${c(idx).last_name || ""}`.trim() || "Client";
    const quoteSpecs = [
      { title: "Q4 Analytics Expansion", contactIdx: 0, subtotal: 14400, tax_rate: 8, discount_amount: 400, status: "sent", daysAgo: 5 },
      { title: "KYC Suite Pilot Package", contactIdx: 2, subtotal: 9250, tax_rate: 10, discount_amount: 0, status: "draft", daysAgo: 3 },
      { title: "Warehouse Sensor Upgrade", contactIdx: 5, subtotal: 18600, tax_rate: 7.5, discount_amount: 600, status: "accepted", daysAgo: 16 },
      { title: "Annual Hardware Refresh", contactIdx: 1, subtotal: 21500, tax_rate: 5, discount_amount: 500, status: "sent", daysAgo: 11 },
    ];
    const newQuotes = quoteSpecs.map((spec) => {
      const totals = computeDocumentTotals(spec, profile);
      return createTimestampedRecord({
        document_number: nextDocumentNumber(profile.quotePrefix || "QT", "Quote"),
        title: spec.title,
        contact_id: c(spec.contactIdx).id || "",
        customer_name: cName(spec.contactIdx),
        quote_date: offsetLocalDate(-spec.daysAgo),
        valid_until: offsetLocalDate(30 - spec.daysAgo),
        status: spec.status,
        subtotal: totals.subtotal,
        tax_rate: totals.taxRate,
        tax_amount: totals.taxAmount,
        discount_amount: totals.discountAmount,
        total_amount: totals.totalAmount,
        approval_status: initialApprovalStatus(totals.totalAmount, profile.quoteApprovalThreshold),
      });
    });
    const existing = readRecords("Quote");
    writeRecords("Quote", force ? [...newQuotes, ...existing] : newQuotes);
    counts.quotes = newQuotes.length;
  }

  // 10. Sales Orders (4)
  let salesOrders = readRecords("SalesOrder");
  let newlyCreatedOrders = [];
  if (shouldSeed("SalesOrder")) {
    const c = (idx) => contacts[idx % Math.max(contacts.length, 1)] || {};
    const cName = (idx) => `${c(idx).first_name || ""} ${c(idx).last_name || ""}`.trim() || "Client";
    const orderSpecs = [
      { title: "Vanguard Token Order", contactIdx: 0, subtotal: 12000, tax_rate: 0, discount_amount: 0, status: "completed", daysAgo: 20 },
      { title: "Helios Risk Module Rollout", contactIdx: 1, subtotal: 18500, tax_rate: 0, discount_amount: 500, status: "confirmed", daysAgo: 12 },
      { title: "Andes Telemetry Starter", contactIdx: 5, subtotal: 8400, tax_rate: 0, discount_amount: 0, status: "confirmed", daysAgo: 7 },
      { title: "Kestrel Compliance Bundle", contactIdx: 3, subtotal: 6500, tax_rate: 0, discount_amount: 0, status: "draft", daysAgo: 2 },
    ];
    newlyCreatedOrders = orderSpecs.map((spec) => {
      const totals = computeDocumentTotals(spec, profile);
      return createTimestampedRecord({
        document_number: nextDocumentNumber(profile.orderPrefix || "SO", "SalesOrder"),
        title: spec.title,
        contact_id: c(spec.contactIdx).id || "",
        customer_name: cName(spec.contactIdx),
        order_date: offsetLocalDate(-spec.daysAgo),
        due_date: offsetLocalDate(30 - spec.daysAgo),
        status: spec.status,
        subtotal: totals.subtotal,
        tax_rate: totals.taxRate,
        tax_amount: totals.taxAmount,
        discount_amount: totals.discountAmount,
        total_amount: totals.totalAmount,
        collected_amount: 0,
        balance_due: totals.totalAmount,
        payment_status: "unpaid",
      });
    });
    salesOrders = force ? [...newlyCreatedOrders, ...salesOrders] : newlyCreatedOrders;
    writeRecords("SalesOrder", salesOrders);
    counts.salesOrders = newlyCreatedOrders.length;
  }

  // 11. Payments (4)
  if (shouldSeed("Payment")) {
    const ordersForPayments = newlyCreatedOrders.length > 0 ? newlyCreatedOrders : salesOrders;
    const o = (idx) => ordersForPayments[idx];
    const paymentSpecs = [
      { order: o(0), amount: 12000, method: "bank_transfer", daysAgo: 18 },
      { order: o(1), amount: 10000, method: "wire", daysAgo: 9 },
      { order: o(1), amount: 3000, method: "bank_transfer", daysAgo: 4 },
      { order: o(2), amount: 4200, method: "card", daysAgo: 3 },
    ];
    const newPayments = paymentSpecs.map((spec) => createTimestampedRecord({
      document_number: nextDocumentNumber(profile.paymentPrefix || "PAY", "Payment"),
      reference_type: spec.order ? "sales_order" : "manual",
      reference_id: spec.order?.id || "",
      customer_name: spec.order?.customer_name || "Enterprise Account",
      amount: roundMoney(spec.amount),
      payment_date: offsetLocalDate(-spec.daysAgo),
      method: spec.method,
      status: "received",
    }));
    const existing = readRecords("Payment");
    writeRecords("Payment", force ? [...newPayments, ...existing] : newPayments);
    counts.payments = newPayments.length;

    const touchedOrderIds = new Set(newPayments.map((p) => p.reference_id).filter(Boolean));
    touchedOrderIds.forEach((orderId) => syncSalesOrderPayments(orderId));
  }

  // 12. Purchase Orders (4)
  if (shouldSeed("PurchaseOrder") && suppliers.length > 0 && products.length > 0) {
    const s = (idx) => suppliers[idx % suppliers.length];
    const p = (idx) => products[idx % products.length];
    const poSpecs = [
      { supIdx: 0, prodIdx: 5, qty: 25, unitCost: 175, status: "ordered", daysAgo: 4, payment_status: "pending" },
      { supIdx: 0, prodIdx: 7, qty: 15, unitCost: 420, status: "ordered", daysAgo: 8, payment_status: "partially_paid" },
      { supIdx: 1, prodIdx: 2, qty: 40, unitCost: 68, status: "received", daysAgo: 19, payment_status: "paid" },
      { supIdx: 2, prodIdx: 4, qty: 10, unitCost: 310, status: "draft", daysAgo: 1, payment_status: "pending" },
    ];
    const newPos = poSpecs.map((spec) => {
      const supplier = s(spec.supIdx);
      const product = p(spec.prodIdx);
      const total = roundMoney(spec.qty * spec.unitCost);
      const approvalStatus = initialApprovalStatus(total, profile.purchaseApprovalThreshold);
      return createTimestampedRecord({
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        product_id: product.id,
        product_name: product.name,
        warehouse_id: product.warehouse_id || "",
        warehouse_name: product.warehouse_name || "",
        quantity: spec.qty,
        unit_cost: roundMoney(spec.unitCost),
        total_amount: total,
        order_date: offsetLocalDate(-spec.daysAgo),
        expected_date: offsetLocalDate(14 - spec.daysAgo),
        status: spec.status,
        payment_status: spec.payment_status,
        approval_status: approvalStatus,
        stock_applied: spec.status === "received" && isApprovedStatus(approvalStatus),
      });
    });
    const existing = readRecords("PurchaseOrder");
    writeRecords("PurchaseOrder", force ? [...newPos, ...existing] : newPos);
    counts.purchaseOrders = newPos.length;
  }

  // 13. Expenses (6)
  if (shouldSeed("Expense")) {
    const newExpenses = [
      { title: "Cloud Infrastructure Hosting", category: "software", amount: 2450, expense_date: offsetLocalDate(-3), payment_status: "paid", vendor: "Nimbus Cloud" },
      { title: "EMEA Freight Insurance", category: "logistics", amount: 1680, expense_date: offsetLocalDate(-7), payment_status: "paid", vendor: "Nordic Cloud Logistics" },
      { title: "Quarterly Compliance Audit", category: "operations", amount: 4200, expense_date: offsetLocalDate(-11), payment_status: "pending", vendor: "Meridian Compliance Partners" },
      { title: "APAC Risk Summit Sponsorship", category: "marketing", amount: 3800, expense_date: offsetLocalDate(-15), payment_status: "paid", vendor: "Apex Events" },
      { title: "Chicago Hub Lease", category: "rent", amount: 4900, expense_date: offsetLocalDate(-22), payment_status: "scheduled", vendor: "Midwest Industrial REIT" },
      { title: "Fiber Connectivity & Backup", category: "utilities", amount: 640, expense_date: offsetLocalDate(-25), payment_status: "paid", vendor: "MetroNet Telecom" },
    ].map((item) => {
      const normalized = normalizeExpense(item);
      return createTimestampedRecord({
        ...normalized,
        approval_status: initialApprovalStatus(normalized.amount, profile.expenseApprovalThreshold),
      });
    });
    const existing = readRecords("Expense");
    writeRecords("Expense", force ? [...newExpenses, ...existing] : newExpenses);
    counts.expenses = newExpenses.length;
  }

  // 14. Activities (8)
  if (shouldSeed("Activity")) {
    const c = (idx) => contacts[idx % Math.max(contacts.length, 1)] || {};
    const cName = (idx) => `${c(idx).first_name || ""} ${c(idx).last_name || ""}`.trim() || "Client";
    const newActivities = [
      { title: "Quarterly business review call", type: "call", description: "Reviewed SLA metrics and upcoming renewal scope.", related_id: c(0).id || "", related_name: cName(0) },
      { title: "Sent redlined MSA to legal", type: "email", description: "Shared updated liability cap wording for Vanguard renewal.", related_id: c(0).id || "", related_name: cName(0) },
      { title: "Completed KYC demo session", type: "meeting", description: "Walked through automated document screening workflow.", related_id: c(2).id || "", related_name: cName(2) },
      { title: "Uploaded signed Helios agreement", type: "note", description: "Archived executed 24-month contract in compliance vault.", related_id: c(1).id || "", related_name: cName(1) },
      { title: "Security questionnaire follow-up", type: "email", description: "Provided SOC 2 summary and encryption architecture doc.", related_id: c(3).id || "", related_name: cName(3) },
      { title: "Scheduled warehouse kickoff", type: "meeting", description: "Aligning Rotterdam & Chicago stock threshold rules.", related_id: c(5).id || "", related_name: cName(5) },
      { title: "Introductory discovery call", type: "call", description: "Mapped freight telemetry integration requirements.", related_id: c(4).id || "", related_name: cName(4) },
      { title: "Conference lead qualification", type: "note", description: "Flagged strong interest in supply-chain risk alerts.", related_id: c(6).id || "", related_name: cName(6) },
    ].map((item, idx) => ({
      ...createTimestampedRecord(item),
      created_date: new Date(Date.now() - (idx + 1) * 3600 * 1000 * 6).toISOString(),
    }));
    const existing = readRecords("Activity");
    writeRecords("Activity", force ? [...newActivities, ...existing] : newActivities);
    counts.activities = newActivities.length;
  }

  counts.total =
    counts.warehouses +
    counts.suppliers +
    counts.contacts +
    counts.deals +
    counts.onboardingClients +
    counts.riskAssessments +
    counts.products +
    counts.sales +
    counts.quotes +
    counts.salesOrders +
    counts.payments +
    counts.purchaseOrders +
    counts.expenses +
    counts.activities;

  return counts;
};

export const crmClient = {
  permissions: {
    can(permission) {
      return can(getCurrentUser(), permission);
    },
    rolePermissions: ROLE_PERMISSIONS,
  },
  auth: {
    async me() {
      await ensureOwnerUser();
      const userId = getCurrentUserId();
      if (!userId) {
        throw new Error("auth_required");
      }
      const user = readRecords("AppUser").find((item) => item.id === userId);
      if (!user || user.status === "inactive") {
        setCurrentUserId(null);
        throw new Error("auth_required");
      }
      return sanitizeUser(user);
    },
    async login(email, password) {
      await ensureOwnerUser();
      const users = readRecords("AppUser");
      const user = users.find((item) => item.email?.toLowerCase() === String(email || "").toLowerCase());
      if (!user || user.status === "inactive") {
        throw new Error("Invalid email or password");
      }
      if (!(await verifyPassword(password, user.password_hash))) {
        throw new Error("Invalid email or password");
      }
      setCurrentUserId(user.id);
      recordAuditBestEffort({
        action: "login",
        entityType: "AppUser",
        entityId: user.id,
        entityLabel: user.full_name,
        details: "User signed in to the workspace.",
      });
      return sanitizeUser(user);
    },
    async logout() {
      // Record the audit entry before clearing the user id, so the actor is still resolved.
      // App lock state is intentionally left alone: signing out does not lock the workspace.
      const user = getCurrentUser();
      if (user) {
        recordAuditBestEffort({
          action: "logout",
          entityType: "AppUser",
          entityId: user.id,
          entityLabel: user.full_name,
          details: "User signed out of the workspace.",
        });
      }
      setCurrentUserId(null);
    },
  },
  entities,
  contacts: {
    async delete(id) {
      const contacts = readRecords("Contact");
      const contact = requireRecord(contacts, id, "Contact");
      writeRecords("Contact", contacts.filter((item) => item.id !== id));
      removeContactRelations(contact);
      recordAudit({ action: "delete", entityType: "Contact", entityId: id, entityLabel: `${contact.first_name || ""} ${contact.last_name || ""}`.trim() });
      return { success: true };
    },
  },
  users: {
    async list(sortBy, limit) {
      return listEntityRecords("AppUser", sortBy || "full_name", limit).map(sanitizeUser);
    },
    async filter(criteria, sortBy, limit) {
      const records = listEntityRecords("AppUser", sortBy || "full_name");
      const filtered =
        typeof criteria === "function"
          ? records.filter(criteria)
          : records.filter((user) =>
              Object.entries(criteria || {}).every(([key, val]) => user[key] === val)
            );
      const limited = typeof limit === "number" ? filtered.slice(0, limit) : filtered;
      return limited.map(sanitizeUser);
    },
    async create(data) {
      const users = readRecords("AppUser");
      const email = String(data.email || "").toLowerCase();
      if (users.some((user) => user.email === email)) {
        throw new Error("A user with this email already exists");
      }
      const rawPassword = typeof data.password === "string" ? data.password : "";
      if (!rawPassword || rawPassword.length < 6) {
        throw new Error("Password must be at least 6 characters long");
      }
      const payload = { ...data };
      delete payload.password;
      delete payload.password_hash;
      const record = createTimestampedRecord({
        ...payload,
        email,
        role: payload.role || "user",
        ai_enabled: payload.ai_enabled !== false,
        status: payload.status || "active",
        password_hash: await hashPassword(rawPassword),
      });
      users.push(record);
      writeRecords("AppUser", users);
      recordAudit({ action: "create", entityType: "AppUser", entityId: record.id, entityLabel: record.full_name });
      createNotification({
        title: "New team member added",
        message: `${record.full_name} can now access the workspace.`,
        type: "info",
        targetRole: "admin",
        prefKey: "notifyNewUsers",
      });
      return sanitizeUser(record);
    },
    async update(id, data) {
      const users = readRecords("AppUser");
      const index = users.findIndex((user) => user.id === id);
      if (index === -1) {
        throw new Error("User record not found");
      }
      const currentUser = users[index];
      const patch = { ...data };
      const nextPassword = patch.password;
      delete patch.password;
      delete patch.password_hash;
      if (patch.email) {
        patch.email = String(patch.email).toLowerCase();
        if (users.some((user) => user.id !== id && user.email === patch.email)) {
          throw new Error("A user with this email already exists");
        }
      }
      if (typeof nextPassword === "string" && nextPassword.length > 0) {
        if (nextPassword.length < 6) {
          throw new Error("Password must be at least 6 characters long");
        }
        patch.password_hash = await hashPassword(nextPassword);
      }
      const nextUser = updateTimestampedRecord(currentUser, patch);
      const nextUsers = users.map((user) => (user.id === id ? nextUser : user));
      if (currentUser.role === "admin" && countActiveAdmins(nextUsers) === 0) {
        throw new Error("At least one active admin is required");
      }
      users[index] = nextUser;
      writeRecords("AppUser", users);
      recordAudit({ action: "update", entityType: "AppUser", entityId: id, entityLabel: users[index].full_name });
      return sanitizeUser(users[index]);
    },
    async delete(id) {
      const currentUserId = getCurrentUserId();
      if (id === currentUserId) {
        throw new Error("You cannot delete the active user");
      }
      const users = readRecords("AppUser");
      const user = requireRecord(users, id, "AppUser");
      if (user.role === "admin" && countActiveAdmins(users) <= 1) {
        throw new Error("At least one active admin is required");
      }
      writeRecords("AppUser", users.filter((item) => item.id !== id));
      recordAudit({ action: "delete", entityType: "AppUser", entityId: id, entityLabel: user.full_name });
      return { success: true };
    },
  },
  warehouses: {
    async list(sortBy, limit) {
      return listEntityRecords("Warehouse", sortBy || "name", limit);
    },
    async create(data) {
      const warehouses = readRecords("Warehouse");
      const record = createTimestampedRecord(normalizeWarehouse(data));
      warehouses.push(record);
      writeRecords("Warehouse", warehouses);
      recordAudit({ action: "create", entityType: "Warehouse", entityId: record.id, entityLabel: record.name });
      return clone(record);
    },
    async update(id, data) {
      const warehouses = readRecords("Warehouse");
      const index = warehouses.findIndex((warehouse) => warehouse.id === id);
      if (index === -1) {
        throw new Error("Warehouse record not found");
      }
      warehouses[index] = updateTimestampedRecord(
        warehouses[index],
        normalizeWarehouse({ ...warehouses[index], ...data })
      );
      writeRecords("Warehouse", warehouses);
      const products = readRecords("Product").map((product) =>
        product.warehouse_id === id
          ? updateTimestampedRecord(product, { warehouse_name: warehouses[index].name })
          : product
      );
      writeRecords("Product", products);
      recordAudit({ action: "update", entityType: "Warehouse", entityId: id, entityLabel: warehouses[index].name });
      return clone(warehouses[index]);
    },
    async delete(id) {
      const warehouses = readRecords("Warehouse");
      if (warehouses.length === 1) {
        throw new Error("At least one warehouse is required");
      }
      const assignedProducts = readRecords("Product").filter((product) => product.warehouse_id === id);
      if (assignedProducts.length > 0) {
        throw new Error("Move products out of this warehouse before deleting it");
      }
      const warehouse = requireRecord(warehouses, id, "Warehouse");
      writeRecords("Warehouse", warehouses.filter((item) => item.id !== id));
      recordAudit({ action: "delete", entityType: "Warehouse", entityId: id, entityLabel: warehouse.name });
      return { success: true };
    },
  },
  stockAdjustments: {
    async list(sortBy, limit) {
      return listEntityRecords("StockAdjustment", sortBy || "-adjustment_date", limit);
    },
    async create(data) {
      const products = readRecords("Product");
      const product = requireRecord(products, data.product_id, "Product");
      const previousProduct = clone(product);
      const quantity = Number(data.quantity || 0);
      if (quantity === 0) {
        throw new Error("Adjustment quantity cannot be zero");
      }
      const updatedProduct = adjustProductStock(products, product.id, quantity);
      writeRecords("Product", products);
      maybeNotifyLowStock(previousProduct, updatedProduct);
      const adjustment = createTimestampedRecord({
        ...data,
        quantity,
        product_name: product.name,
        adjustment_date: data.adjustment_date || today(),
        warehouse_id: product.warehouse_id || "",
        warehouse_name: product.warehouse_name || "",
      });
      const adjustments = readRecords("StockAdjustment");
      adjustments.unshift(adjustment);
      writeRecords("StockAdjustment", adjustments);
      recordAudit({ action: "stock_adjustment", entityType: "Product", entityId: product.id, entityLabel: product.name, details: `Adjusted stock by ${quantity}.` });
      return clone(adjustment);
    },
  },
  products: {
    async list(sortBy, limit) {
      return listEntityRecords("Product", sortBy, limit);
    },
    async create(data) {
      const products = readRecords("Product");
      ensureUniqueProductSku(products, data.sku);
      const record = createTimestampedRecord(normalizeProduct(data));
      products.push(record);
      writeRecords("Product", products);
      recordAudit({ action: "create", entityType: "Product", entityId: record.id, entityLabel: record.name });
      return clone(record);
    },
    async update(id, data) {
      const products = readRecords("Product");
      const index = products.findIndex((product) => product.id === id);
      if (index === -1) {
        throw new Error("Product record not found");
      }
      ensureUniqueProductSku(products, data.sku ?? products[index].sku, id);
      const previous = products[index];
      const updated = updateProductInventoryValue(
        normalizeProduct(updateTimestampedRecord(previous, data))
      );
      products[index] = updated;
      writeRecords("Product", products);
      const stockDelta = Number(updated.stock_quantity) - Number(previous.stock_quantity || 0);
      if (stockDelta !== 0) {
        const adjustments = readRecords("StockAdjustment");
        adjustments.unshift(
          createTimestampedRecord({
            product_id: id,
            product_name: updated.name,
            quantity: stockDelta,
            reason: "Manual edit",
            adjustment_date: today(),
            warehouse_id: updated.warehouse_id || "",
            warehouse_name: updated.warehouse_name || "",
          })
        );
        writeRecords("StockAdjustment", adjustments);
        if (stockDelta < 0) {
          maybeNotifyLowStock(previous, updated);
        }
      }
      if (previous.name !== updated.name) {
        const sales = readRecords("Sale");
        if (sales.some((sale) => sale.product_id === id)) {
          writeRecords(
            "Sale",
            sales.map((sale) =>
              sale.product_id === id
                ? updateTimestampedRecord(sale, { product_name: updated.name })
                : sale
            )
          );
        }
        const purchaseOrders = readRecords("PurchaseOrder");
        if (purchaseOrders.some((order) => order.product_id === id)) {
          writeRecords(
            "PurchaseOrder",
            purchaseOrders.map((order) =>
              order.product_id === id
                ? updateTimestampedRecord(order, { product_name: updated.name })
                : order
            )
          );
        }
      }
      recordAudit({ action: "update", entityType: "Product", entityId: id, entityLabel: updated.name });
      return clone(updated);
    },
    async delete(id) {
      const product = requireRecord(readRecords("Product"), id, "Product");
      // Sales and purchase orders are financial history. Check before any write so nothing is removed on refusal.
      const hasHistory =
        readRecords("Sale").some((sale) => sale.product_id === id) ||
        readRecords("PurchaseOrder").some((order) => order.product_id === id);
      if (hasHistory) {
        throw new Error("This product has sales or purchase history. Mark it as discontinued/inactive instead.");
      }
      writeRecords("Product", readRecords("Product").filter((item) => item.id !== id));
      writeRecords("StockAdjustment", readRecords("StockAdjustment").filter((adjustment) => adjustment.product_id !== id));
      recordAudit({ action: "delete", entityType: "Product", entityId: id, entityLabel: product.name });
      return { success: true };
    },
  },
  sales: {
    async list(sortBy, limit) {
      return listEntityRecords("Sale", sortBy, limit);
    },
    async create(data) {
      const products = readRecords("Product");
      const product = requireRecord(products, data.product_id, "Product");
      const previousProduct = clone(product);
      const payload = createSalePayload(data, product);
      const sale = createTimestampedRecord(payload);
      const updatedProduct = adjustProductStock(products, product.id, -sale.quantity);
      writeRecords("Product", products);
      maybeNotifyLowStock(previousProduct, updatedProduct);
      const sales = readRecords("Sale");
      sales.unshift(sale);
      writeRecords("Sale", sales);
      syncSalePayments(sale);
      recordAudit({ action: "create", entityType: "Sale", entityId: sale.id, entityLabel: sale.product_name });
      return clone(sale);
    },
    async update(id, data) {
      const sales = readRecords("Sale");
      const saleIndex = sales.findIndex((item) => item.id === id);
      if (saleIndex === -1) {
        throw new Error("Sale record not found");
      }
      const previousSale = sales[saleIndex];
      // Work on a copy: every check runs against it, so a thrown error leaves the stored products untouched.
      const originalProducts = readRecords("Product");
      const products = clone(originalProducts);
      adjustProductStock(products, previousSale.product_id, previousSale.quantity);
      const nextProduct = requireRecord(products, data.product_id || previousSale.product_id, "Product");
      const prevNextProduct = originalProducts.find((item) => item.id === nextProduct.id);
      const payload = createSalePayload({ ...previousSale, ...data, product_id: nextProduct.id }, nextProduct);
      const updatedNextProduct = adjustProductStock(products, nextProduct.id, -payload.quantity);
      writeRecords("Product", products);
      maybeNotifyLowStock(prevNextProduct, updatedNextProduct);
      sales[saleIndex] = updateTimestampedRecord(previousSale, payload);
      writeRecords("Sale", sales);
      syncSalePayments(sales[saleIndex]);
      recordAudit({ action: "update", entityType: "Sale", entityId: id, entityLabel: sales[saleIndex].product_name });
      return clone(sales[saleIndex]);
    },
    async delete(id) {
      const sales = readRecords("Sale");
      const sale = requireRecord(sales, id, "Sale");
      // Stage deletion & stock restoration on cloned arrays before committing to storage.
      const nextSales = sales.filter((item) => item.id !== id);
      const nextProducts = clone(readRecords("Product"));
      adjustProductStock(nextProducts, sale.product_id, sale.quantity);
      const nextPayments = readRecords("Payment").filter(
        (payment) => !(payment.reference_type === "sale" && payment.reference_id === id)
      );
      writeRecords("Product", nextProducts);
      writeRecords("Sale", nextSales);
      writeRecords("Payment", nextPayments);
      recordAudit({ action: "delete", entityType: "Sale", entityId: id, entityLabel: sale.product_name });
      return { success: true };
    },
  },
  suppliers: {
    async list(sortBy, limit) {
      return listEntityRecords("Supplier", sortBy, limit);
    },
    async create(data) {
      const suppliers = readRecords("Supplier");
      const record = createTimestampedRecord(normalizeSupplier(data));
      suppliers.push(record);
      writeRecords("Supplier", suppliers);
      recordAudit({ action: "create", entityType: "Supplier", entityId: record.id, entityLabel: record.name });
      return clone(record);
    },
    async update(id, data) {
      const suppliers = readRecords("Supplier");
      const index = suppliers.findIndex((supplier) => supplier.id === id);
      if (index === -1) {
        throw new Error("Supplier record not found");
      }
      suppliers[index] = updateTimestampedRecord(
        suppliers[index],
        normalizeSupplier({ ...suppliers[index], ...data })
      );
      writeRecords("Supplier", suppliers);
      writeRecords(
        "PurchaseOrder",
        readRecords("PurchaseOrder").map((order) =>
          order.supplier_id === id ? updateTimestampedRecord(order, { supplier_name: suppliers[index].name }) : order
        )
      );
      recordAudit({ action: "update", entityType: "Supplier", entityId: id, entityLabel: suppliers[index].name });
      return clone(suppliers[index]);
    },
    async delete(id) {
      const supplier = requireRecord(readRecords("Supplier"), id, "Supplier");
      if (readRecords("PurchaseOrder").some((order) => order.supplier_id === id)) {
        throw new Error("This supplier has purchase order history. Mark it as inactive instead.");
      }
      writeRecords("Supplier", readRecords("Supplier").filter((item) => item.id !== id));
      recordAudit({ action: "delete", entityType: "Supplier", entityId: id, entityLabel: supplier.name });
      return { success: true };
    },
  },
  purchases: {
    async list(sortBy, limit) {
      return listEntityRecords("PurchaseOrder", sortBy, limit);
    },
    async create(data) {
      const supplier = requireRecord(readRecords("Supplier"), data.supplier_id, "Supplier");
      const products = readRecords("Product");
      const product = requireRecord(products, data.product_id, "Product");
      const payload = createPurchasePayload(data, supplier, product);
      const approvalStatus = initialApprovalStatus(payload.total_amount, readBusinessProfile().purchaseApprovalThreshold);
      const stockApplied = payload.status === "received" && isApprovedStatus(approvalStatus);
      // Record first, so the approval request can point at its real id.
      const purchaseOrder = createTimestampedRecord({ ...payload, approval_status: approvalStatus, stock_applied: stockApplied });
      if (stockApplied) {
        adjustProductStock(products, payload.product_id, payload.quantity);
        writeRecords("Product", products);
      }
      const purchaseOrders = readRecords("PurchaseOrder");
      purchaseOrders.unshift(purchaseOrder);
      writeRecords("PurchaseOrder", purchaseOrders);
      if (approvalStatus === "pending") {
        createApprovalRequest({
          entityType: "PurchaseOrder",
          entityId: purchaseOrder.id,
          title: `Purchase order for ${payload.product_name}`,
          amount: payload.total_amount,
          threshold: readBusinessProfile().purchaseApprovalThreshold,
        });
      }
      recordAudit({ action: "create", entityType: "PurchaseOrder", entityId: purchaseOrder.id, entityLabel: purchaseOrder.product_name });
      return clone(purchaseOrder);
    },
    async update(id, data) {
      const purchaseOrders = readRecords("PurchaseOrder");
      const index = purchaseOrders.findIndex((order) => order.id === id);
      if (index === -1) {
        throw new Error("Purchase order record not found");
      }
      const previousOrder = purchaseOrders[index];
      const suppliers = readRecords("Supplier");
      const products = readRecords("Product");
      // Approval state is owned by approvals.decide / threshold rules, so a patch cannot forge it.
      const supplier = requireRecord(suppliers, data.supplier_id || previousOrder.supplier_id, "Supplier");
      const product = requireRecord(products, data.product_id || previousOrder.product_id, "Product");
      const merged = { ...previousOrder, ...data, approval_status: previousOrder.approval_status };
      const payload = createPurchasePayload(merged, supplier, product);
      const threshold = readBusinessProfile().purchaseApprovalThreshold;
      const monetaryChanged =
        roundMoney(payload.total_amount) !== roundMoney(previousOrder.total_amount) ||
        data.items !== undefined;
      const exceedsThreshold = roundMoney(payload.total_amount) > Number(threshold || 0);

      let nextApprovalStatus = previousOrder.approval_status;
      if (monetaryChanged) {
        if (exceedsThreshold) {
          nextApprovalStatus = "pending";
        } else if (previousOrder.approval_status === "pending") {
          nextApprovalStatus = "approved";
        }
      }
      payload.approval_status = nextApprovalStatus;

      const wasApplied = purchaseStockApplied(previousOrder);
      const isApplied = payload.status === "received" && isApprovedStatus(payload.approval_status);

      // All checks have run; now apply the stock change to a copy and only then store it.
      const nextProducts = clone(products);
      if (wasApplied) {
        adjustProductStock(nextProducts, previousOrder.product_id, -Number(previousOrder.quantity || 0));
      }
      if (isApplied) {
        adjustProductStock(nextProducts, payload.product_id, payload.quantity);
      }
      writeRecords("Product", nextProducts);
      purchaseOrders[index] = updateTimestampedRecord(previousOrder, { ...payload, stock_applied: isApplied });
      writeRecords("PurchaseOrder", purchaseOrders);

      if (monetaryChanged) {
        if (exceedsThreshold) {
          syncPendingApprovalRequest({
            entityType: "PurchaseOrder",
            entityId: id,
            title: `Purchase order for ${payload.product_name}`,
            amount: payload.total_amount,
            threshold,
          });
        } else if (previousOrder.approval_status === "pending") {
          removeOrphanedApprovals("PurchaseOrder", id);
        }
      }

      recordAudit({ action: "update", entityType: "PurchaseOrder", entityId: id, entityLabel: purchaseOrders[index].product_name });
      return clone(purchaseOrders[index]);
    },
    async delete(id) {
      const purchaseOrders = readRecords("PurchaseOrder");
      const purchaseOrder = requireRecord(purchaseOrders, id, "PurchaseOrder");
      if (purchaseStockApplied(purchaseOrder)) {
        const products = readRecords("Product");
        const previousProduct = clone(products.find((item) => item.id === purchaseOrder.product_id));
        const updatedProduct = adjustProductStock(products, purchaseOrder.product_id, -Number(purchaseOrder.quantity || 0));
        writeRecords("Product", products);
        maybeNotifyLowStock(previousProduct, updatedProduct);
      }
      writeRecords("PurchaseOrder", purchaseOrders.filter((order) => order.id !== id));
      removeOrphanedApprovals("PurchaseOrder", id);
      recordAudit({ action: "delete", entityType: "PurchaseOrder", entityId: id, entityLabel: purchaseOrder.product_name });
      return { success: true };
    },
  },
  expenses: {
    async list(sortBy, limit) {
      return listEntityRecords("Expense", sortBy, limit);
    },
    async create(data) {
      const expense = normalizeExpense(data);
      const threshold = readBusinessProfile().expenseApprovalThreshold;
      const approvalStatus = initialApprovalStatus(expense.amount, threshold);
      // Record first, so the approval request can point at its real id.
      const record = createTimestampedRecord({ ...expense, approval_status: approvalStatus });
      const expenses = readRecords("Expense");
      expenses.unshift(record);
      writeRecords("Expense", expenses);
      if (approvalStatus === "pending") {
        createApprovalRequest({
          entityType: "Expense",
          entityId: record.id,
          title: record.title || "Expense entry",
          amount: record.amount,
          threshold,
        });
      }
      recordAudit({ action: "create", entityType: "Expense", entityId: record.id, entityLabel: record.title });
      return clone(record);
    },
    async update(id, data) {
      const expenses = readRecords("Expense");
      const index = expenses.findIndex((expense) => expense.id === id);
      if (index === -1) {
        throw new Error("Expense record not found");
      }
      const previous = expenses[index];
      const payload = normalizeExpense({ ...previous, ...data, approval_status: previous.approval_status });
      const threshold = readBusinessProfile().expenseApprovalThreshold;
      const amountChanged = roundMoney(payload.amount) !== roundMoney(previous.amount);
      const exceedsThreshold = roundMoney(payload.amount) > Number(threshold || 0);

      if (amountChanged) {
        if (exceedsThreshold) {
          payload.approval_status = "pending";
        } else if (previous.approval_status === "pending") {
          payload.approval_status = "approved";
        }
      }

      expenses[index] = updateTimestampedRecord(previous, payload);
      writeRecords("Expense", expenses);

      if (amountChanged) {
        if (exceedsThreshold) {
          syncPendingApprovalRequest({
            entityType: "Expense",
            entityId: id,
            title: expenses[index].title || "Expense entry",
            amount: expenses[index].amount,
            threshold,
          });
        } else if (previous.approval_status === "pending") {
          removeOrphanedApprovals("Expense", id);
        }
      }

      recordAudit({ action: "update", entityType: "Expense", entityId: id, entityLabel: expenses[index].title });
      return clone(expenses[index]);
    },
    async delete(id) {
      const expense = requireRecord(readRecords("Expense"), id, "Expense");
      writeRecords("Expense", readRecords("Expense").filter((item) => item.id !== id));
      removeOrphanedApprovals("Expense", id);
      recordAudit({ action: "delete", entityType: "Expense", entityId: id, entityLabel: expense.title });
      return { success: true };
    },
  },
  quotes: {
    async list(sortBy, limit) {
      return listEntityRecords("Quote", sortBy || "-quote_date", limit);
    },
    async create(data) {
      const quotes = readRecords("Quote");
      const payload = normalizeQuote(data);
      const threshold = readBusinessProfile().quoteApprovalThreshold;
      const approvalStatus = initialApprovalStatus(payload.total_amount, threshold);
      // Record first, so the approval request can point at its real id.
      const record = createTimestampedRecord({ ...payload, approval_status: approvalStatus });
      quotes.unshift(record);
      writeRecords("Quote", quotes);
      if (approvalStatus === "pending") {
        createApprovalRequest({
          entityType: "Quote",
          entityId: record.id,
          title: payload.title || payload.customer_name || "Quote",
          amount: payload.total_amount,
          threshold,
        });
      }
      recordAudit({ action: "create", entityType: "Quote", entityId: record.id, entityLabel: record.document_number });
      return clone(record);
    },
    async update(id, data) {
      const quotes = readRecords("Quote");
      const index = quotes.findIndex((quote) => quote.id === id);
      if (index === -1) {
        throw new Error("Quote record not found");
      }
      const previous = quotes[index];
      const payload = normalizeQuote(
        withRecomputedTotals(previous, { ...data, approval_status: previous.approval_status })
      );
      const threshold = readBusinessProfile().quoteApprovalThreshold;
      const totalChanged =
        roundMoney(payload.total_amount) !== roundMoney(previous.total_amount) ||
        data.items !== undefined;
      const exceedsThreshold = roundMoney(payload.total_amount) > Number(threshold || 0);

      if (totalChanged) {
        if (exceedsThreshold) {
          payload.approval_status = "pending";
        } else if (previous.approval_status === "pending") {
          payload.approval_status = "approved";
        }
      }

      quotes[index] = updateTimestampedRecord(previous, payload);
      writeRecords("Quote", quotes);

      if (totalChanged) {
        if (exceedsThreshold) {
          syncPendingApprovalRequest({
            entityType: "Quote",
            entityId: id,
            title: quotes[index].title || quotes[index].customer_name || "Quote",
            amount: quotes[index].total_amount,
            threshold,
          });
        } else if (previous.approval_status === "pending") {
          removeOrphanedApprovals("Quote", id);
        }
      }

      recordAudit({ action: "update", entityType: "Quote", entityId: id, entityLabel: quotes[index].document_number });
      return clone(quotes[index]);
    },
    async delete(id) {
      const quote = requireRecord(readRecords("Quote"), id, "Quote");
      writeRecords("Quote", readRecords("Quote").filter((item) => item.id !== id));
      removeOrphanedApprovals("Quote", id);
      recordAudit({ action: "delete", entityType: "Quote", entityId: id, entityLabel: quote.document_number });
      return { success: true };
    },
    async convertToOrder(id) {
      const quote = requireRecord(readRecords("Quote"), id, "Quote");
      const salesOrders = readRecords("SalesOrder");
      const alreadyConverted =
        quote.status === "accepted" ||
        quote.status === "converted" ||
        salesOrders.some((item) => item.quote_id === id);
      if (alreadyConverted) {
        throw new Error("This quote has already been converted to an order");
      }
      if (quote.approval_status === "pending" || quote.approval_status === "rejected") {
        throw new Error("This quote cannot be converted until it is approved");
      }
      const order = createTimestampedRecord(
        normalizeSalesOrder({
          title: quote.title,
          contact_id: quote.contact_id,
          customer_name: quote.customer_name,
          quote_id: quote.id,
          subtotal: quote.subtotal,
          tax_rate: quote.tax_rate,
          tax_amount: quote.tax_amount,
          discount_amount: quote.discount_amount,
          total_amount: quote.total_amount,
          notes: quote.notes,
          status: "confirmed",
        })
      );
      salesOrders.unshift(order);
      writeRecords("SalesOrder", salesOrders);
      writeRecords(
        "Quote",
        readRecords("Quote").map((item) =>
          item.id === id ? updateTimestampedRecord(item, { status: "accepted" }) : item
        )
      );
      recordAudit({ action: "convert", entityType: "Quote", entityId: id, entityLabel: quote.document_number, details: `Converted to sales order ${order.document_number}.` });
      createNotification({
        title: "Quote converted",
        message: `${quote.document_number} was converted to ${order.document_number}.`,
        type: "success",
        prefKey: "notifyConversions",
      });
      return clone(order);
    },
  },
  salesOrders: {
    async list(sortBy, limit) {
      return listEntityRecords("SalesOrder", sortBy || "-order_date", limit);
    },
    async create(data) {
      const orders = readRecords("SalesOrder");
      const record = createTimestampedRecord(normalizeSalesOrder(data));
      orders.unshift(record);
      writeRecords("SalesOrder", orders);
      syncSalesOrderPayments(record.id);
      recordAudit({ action: "create", entityType: "SalesOrder", entityId: record.id, entityLabel: record.document_number });
      return clone(requireRecord(readRecords("SalesOrder"), record.id, "SalesOrder"));
    },
    async update(id, data) {
      const orders = readRecords("SalesOrder");
      const index = orders.findIndex((order) => order.id === id);
      if (index === -1) {
        throw new Error("Sales order record not found");
      }
      orders[index] = updateTimestampedRecord(orders[index], normalizeSalesOrder(withRecomputedTotals(orders[index], data)));
      writeRecords("SalesOrder", orders);
      syncSalesOrderPayments(id);
      recordAudit({ action: "update", entityType: "SalesOrder", entityId: id, entityLabel: orders[index].document_number });
      return clone(requireRecord(readRecords("SalesOrder"), id, "SalesOrder"));
    },
    async delete(id) {
      const order = requireRecord(readRecords("SalesOrder"), id, "SalesOrder");
      writeRecords("SalesOrder", readRecords("SalesOrder").filter((item) => item.id !== id));
      writeRecords("Payment", readRecords("Payment").filter((payment) => !(payment.reference_type === "sales_order" && payment.reference_id === id)));
      recordAudit({ action: "delete", entityType: "SalesOrder", entityId: id, entityLabel: order.document_number });
      return { success: true };
    },
  },
  payments: {
    async list(sortBy, limit) {
      return listEntityRecords("Payment", sortBy || "-payment_date", limit);
    },
    async create(data) {
      const payments = readRecords("Payment");
      const record = createTimestampedRecord(normalizePayment(data));
      payments.unshift(record);
      writeRecords("Payment", payments);
      if (record.reference_type === "sales_order") {
        syncSalesOrderPayments(record.reference_id);
      }
      recordAudit({ action: "create", entityType: "Payment", entityId: record.id, entityLabel: record.document_number });
      return clone(record);
    },
    async update(id, data) {
      const payments = readRecords("Payment");
      const index = payments.findIndex((payment) => payment.id === id);
      if (index === -1) {
        throw new Error("Payment record not found");
      }
      const previous = payments[index];
      const next = updateTimestampedRecord(previous, normalizePayment({ ...previous, ...data }));
      payments[index] = next;
      writeRecords("Payment", payments);
      // Resync both the order the payment came from and the one it now belongs to.
      const linked = [previous, next].filter((payment) => payment.reference_id);
      new Set(linked.filter((payment) => payment.reference_type === "sales_order").map((payment) => payment.reference_id))
        .forEach((orderId) => syncSalesOrderPayments(orderId));
      // Sale payments are derived from their sale, so re-derive them from the sale they point at.
      const sales = readRecords("Sale");
      new Set(linked.filter((payment) => payment.reference_type === "sale").map((payment) => payment.reference_id))
        .forEach((saleId) => {
          const sale = sales.find((item) => item.id === saleId);
          if (sale) {
            syncSalePayments(sale);
          }
        });
      recordAudit({ action: "update", entityType: "Payment", entityId: id, entityLabel: payments[index].document_number });
      return clone(payments[index]);
    },
    async delete(id) {
      const payment = requireRecord(readRecords("Payment"), id, "Payment");
      writeRecords("Payment", readRecords("Payment").filter((item) => item.id !== id));
      if (payment.reference_type === "sales_order") {
        syncSalesOrderPayments(payment.reference_id);
      }
      recordAudit({ action: "delete", entityType: "Payment", entityId: id, entityLabel: payment.document_number });
      return { success: true };
    },
  },
  approvals: {
    async list(sortBy, limit) {
      return listEntityRecords("ApprovalRequest", sortBy || "-created_date", limit);
    },
    async decide(id, decision, note = "") {
      if (decision !== "approved" && decision !== "rejected") {
        throw new Error('Approval decision must be "approved" or "rejected"');
      }
      const requests = readRecords("ApprovalRequest");
      const index = requests.findIndex((request) => request.id === id);
      if (index === -1) {
        throw new Error("Approval request not found");
      }
      if (requests[index].status !== "pending") {
        throw new Error("Approval request has already been decided.");
      }
      const actor = getCurrentUser();
      const request = updateTimestampedRecord(requests[index], {
        status: decision,
        decision_note: note,
        decided_by_id: actor?.id || "",
        decided_by_name: actor?.full_name || "System",
      });
      // Work out every change first, so a refused stock change leaves the request pending.
      const targetRecords = readRecords(request.entity_type);
      const targetIndex = targetRecords.findIndex((item) => item.id === request.entity_id);
      let nextProducts = null;
      let nextTarget = null;
      if (targetIndex >= 0) {
        const target = targetRecords[targetIndex];
        nextTarget = updateTimestampedRecord(target, { approval_status: decision });
        if (request.entity_type === "PurchaseOrder") {
          // Stock follows the order: held only while it is received and approved.
          const shouldApply = decision === "approved" && target.status === "received";
          const wasApplied = purchaseStockApplied(target);
          nextTarget.stock_applied = shouldApply;
          if (shouldApply !== wasApplied) {
            nextProducts = clone(readRecords("Product"));
            const quantity = Number(target.quantity || 0);
            adjustProductStock(nextProducts, target.product_id, shouldApply ? quantity : -quantity);
          }
        }
      }
      if (nextProducts) {
        writeRecords("Product", nextProducts);
      }
      if (nextTarget) {
        targetRecords[targetIndex] = nextTarget;
        writeRecords(request.entity_type, targetRecords);
      }
      requests[index] = request;
      writeRecords("ApprovalRequest", requests);
      recordAudit({
        action: `approval_${decision}`,
        entityType: request.entity_type,
        entityId: request.entity_id,
        entityLabel: request.title,
        details: note,
      });
      createNotification({
        title: decision === "approved" ? "Request approved" : "Request rejected",
        message: `${request.title} was ${decision}.`,
        type: decision === "approved" ? "success" : "error",
        prefKey: "notifyApprovals",
      });
      return clone(requests[index]);
    },
  },
  notifications: {
    async list(sortBy, limit) {
      const user = getCurrentUser();
      const notifications = listEntityRecords("Notification", sortBy || "-created_date", limit);
      return notifications.filter((notification) => {
        if (notification.target_user_id) {
          return notification.target_user_id === user?.id;
        }
        if (!notification.target_role || notification.target_role === "all") {
          return true;
        }
        return notification.target_role === user?.role;
      });
    },
    async markRead(id) {
      const notifications = readRecords("Notification");
      const index = notifications.findIndex((notification) => notification.id === id);
      if (index === -1) {
        throw new Error("Notification not found");
      }
      notifications[index] = updateTimestampedRecord(notifications[index], { read: true });
      writeRecords("Notification", notifications);
      return clone(notifications[index]);
    },
    async markAllRead() {
      const user = getCurrentUser();
      const notifications = readRecords("Notification");
      let updatedCount = 0;
      const next = notifications.map((notification) => {
        const visible = notification.target_user_id
          ? notification.target_user_id === user?.id
          : !notification.target_role || notification.target_role === "all" || notification.target_role === user?.role;
        if (visible && !notification.read) {
          updatedCount += 1;
          return updateTimestampedRecord(notification, { read: true });
        }
        return notification;
      });
      if (updatedCount > 0) {
        writeRecords("Notification", next);
      }
      return { success: true, updated: updatedCount };
    },
  },
  audit: {
    async list(sortBy, limit) {
      return listEntityRecords("AuditLog", sortBy || "-created_date", limit);
    },
  },
  tasks: {
    async list(sortBy, limit) {
      return listEntityRecords("Task", sortBy || "-due_date", limit);
    },
    async create(data) {
      const tasks = readRecords("Task");
      const record = createTimestampedRecord({
        ...data,
        status: data.status || "open",
        priority: data.priority || "medium",
        due_date: data.due_date || today(),
      });
      tasks.unshift(record);
      writeRecords("Task", tasks);
      recordAudit({ action: "create", entityType: "Task", entityId: record.id, entityLabel: record.title });
      return clone(record);
    },
    async update(id, data) {
      const tasks = readRecords("Task");
      const index = tasks.findIndex((task) => task.id === id);
      if (index === -1) {
        throw new Error("Task record not found");
      }
      tasks[index] = updateTimestampedRecord(tasks[index], data);
      writeRecords("Task", tasks);
      recordAudit({ action: "update", entityType: "Task", entityId: id, entityLabel: tasks[index].title });
      return clone(tasks[index]);
    },
    async delete(id) {
      const task = requireRecord(readRecords("Task"), id, "Task");
      writeRecords("Task", readRecords("Task").filter((item) => item.id !== id));
      recordAudit({ action: "delete", entityType: "Task", entityId: id, entityLabel: task.title });
      return { success: true };
    },
  },
  backups: {
    async exportAll(options = {}) {
      const payload = Object.fromEntries(ENTITY_NAMES.map((entityName) => [entityName, readRecords(entityName)]));
      if (corruptEntities.size > 0) {
        // An export would contain empty lists for these entities and could later overwrite real data on import.
        throw new Error(`Cannot export: stored data for ${[...corruptEntities].join(", ")} could not be decoded.`);
      }
      // Profile secrets that are never needed to restore a workspace are always omitted:
      // the local encryptionKey, app lock and AI chat password hashes, and leftover plaintext passwords.
      // Third-party AI API keys are also omitted unless options.includeApiKeys === true.
      // AppUser records keep their password hashes so imported accounts can still sign in.
      const exportableProfile = readBusinessProfile();
      [
        "encryptionKey",
        "workspaceEncryptionKey",
        "appPasswordHash",
        "aiGeneralPasswordHash",
        "appPassword",
        "aiGeneralPassword",
        "adminPassword",
        "ownerPassword",
      ].forEach((key) => {
        delete exportableProfile[key];
      });
      if (options?.includeApiKeys !== true) {
        ["openaiApiKey", "anthropicApiKey", "geminiApiKey"].forEach((key) => {
          delete exportableProfile[key];
        });
      }
      const docCounters = {
        Quote: readDocCounter("Quote"),
        SalesOrder: readDocCounter("SalesOrder"),
        Payment: readDocCounter("Payment"),
      };
      return {
        profile: exportableProfile,
        doc_counters: docCounters,
        exported_at: nowIso(),
        version: 1,
        payload,
      };
    },
    // NOTE: the name is kept for compatibility, but browser storage cannot be securely erased.
    // Overwriting values only replaces what the browser's storage layer currently exposes; it does
    // not guarantee the previous bytes are gone from disk, flash, or browser caches. This removes
    // the app's keys so the data is no longer readable by the app.
    async secureErase({ passes = 3 } = {}) {
      const count = Math.max(1, Number(passes || 1));
      const businessProfile = readBusinessProfile();

      for (let pass = 0; pass < count; pass += 1) {
        ENTITY_NAMES.forEach((entityName) => {
          const phantomRows = Array.from({ length: 12 }, (_, index) => ({
            id: `erase-${pass}-${entityName}-${index}-${randomString(12)}`,
            phantom: true,
            entity: entityName,
            created_date: nowIso(),
            updated_date: nowIso(),
            noise: randomString(96),
          }));
          window.localStorage.setItem(
            storageKey(entityName),
            serializeStoredValue(phantomRows, businessProfile)
          );
        });
      }

      Object.keys(window.localStorage).forEach((key) => {
        if (key.startsWith(STORAGE_PREFIX)) {
          window.localStorage.removeItem(key);
        }
      });
      window.sessionStorage.removeItem(CURRENT_USER_KEY);
      window.sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      window.sessionStorage.removeItem(AI_GENERAL_UNLOCK_KEY);
      invalidateAllCaches();
      return { success: true };
    },
    async importAll(snapshot) {
      // Validate everything before touching storage.
      const records = parseBackupPayload(snapshot);
      // Keep the current data (raw) so a bad import can be recovered by hand.
      backupRawValues();
      ENTITY_NAMES.forEach((entityName) => {
        writeRecords(entityName, records[entityName], { overwriteCorrupt: true });
      });

      // Safely restore profile fields without overwriting local encryption keys or password hashes.
      const currentProfile = readBusinessProfile();
      let restoredProfile = currentProfile;
      if (isPlainObject(snapshot.profile)) {
        const incoming = { ...snapshot.profile };
        [
          "encryptionKey",
          "workspaceEncryptionKey",
          "appPasswordHash",
          "aiGeneralPasswordHash",
          "appPassword",
          "aiGeneralPassword",
          "adminPassword",
          "ownerPassword",
        ].forEach((key) => {
          delete incoming[key];
        });
        restoredProfile = {
          ...currentProfile,
          ...incoming,
          encryptionKey: currentProfile.encryptionKey,
          enableLocalEncryption: currentProfile.enableLocalEncryption,
          appPasswordHash: currentProfile.appPasswordHash,
          aiGeneralPasswordHash: currentProfile.aiGeneralPasswordHash,
          openaiApiKey: incoming.openaiApiKey !== undefined ? incoming.openaiApiKey : currentProfile.openaiApiKey,
          anthropicApiKey: incoming.anthropicApiKey !== undefined ? incoming.anthropicApiKey : currentProfile.anthropicApiKey,
          geminiApiKey: incoming.geminiApiKey !== undefined ? incoming.geminiApiKey : currentProfile.geminiApiKey,
        };
        writeBusinessProfile(restoredProfile);
      }

      // Restore/advance doc counters so new documents never collide with imported numbers.
      if (isBrowser) {
        const counterSpecs = [
          { entityName: "Quote", prefix: restoredProfile.quotePrefix || "QT" },
          { entityName: "SalesOrder", prefix: restoredProfile.orderPrefix || "SO" },
          { entityName: "Payment", prefix: restoredProfile.paymentPrefix || "PAY" },
        ];
        counterSpecs.forEach(({ entityName, prefix }) => {
          const snapshotCounter = Number(snapshot.doc_counters?.[entityName] || 0);
          const validSnapshotCounter =
            Number.isSafeInteger(snapshotCounter) && snapshotCounter > 0 ? snapshotCounter : 0;
          const prefixPattern = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`);
          const genericPattern = /^[A-Za-z0-9]+-(\d+)$/;
          const maxDocNumber = records[entityName].reduce((max, record) => {
            const docNum = String(record.document_number || "");
            const match = prefixPattern.exec(docNum) || genericPattern.exec(docNum);
            const value = match ? Number(match[1]) : 0;
            return Number.isSafeInteger(value) && value > max ? value : max;
          }, 0);
          const nextCounter = Math.max(readDocCounter(entityName), validSnapshotCounter, maxDocNumber);
          if (nextCounter > 0) {
            window.localStorage.setItem(docCounterKey(entityName), String(nextCounter));
          }
        });
      }

      decodedCache.clear();
      recordAudit({
        action: "import",
        entityType: "Backup",
        entityId: "workspace",
        entityLabel: "Workspace backup",
        details: "Imported data snapshot into the workspace.",
      });
      return { success: true };
    },
    async clearOperationalData() {
      [
        "Contact",
        "Deal",
        "RiskAssessment",
        "OnboardingClient",
        "Activity",
        "Product",
        "Sale",
        "Supplier",
        "PurchaseOrder",
        "Expense",
        "Warehouse",
        "StockAdjustment",
        "Quote",
        "SalesOrder",
        "Payment",
        "ApprovalRequest",
        "AuditLog",
        "Notification",
        "Task",
      ].forEach((entityName) => writeRecords(entityName, [], { overwriteCorrupt: true }));
      decodedCache.clear();
      ensureDefaultWarehouse();
      await ensureOwnerUser();
      recordAudit({
        action: "clear_data",
        entityType: "Workspace",
        entityId: "workspace",
        entityLabel: "Operational data",
        details: "Cleared workspace records while preserving profile settings.",
      });
      return { success: true };
    },
  },
  workspace: {
    seedDemoData: (options) => seedDemoDataInternal(options),
  },
  seedDemoData: (options) => seedDemoDataInternal(options),
  files: {
    async upload(file) {
      const fileUrl = await fileToDataUrl(file);
      return { fileUrl };
    },
  },
};

// Payments for paid Sales used to be saved with an empty reference_id (normalizePayment dropped it),
// so syncSalePayments could not find them and created duplicates. This links the orphaned payments
// to their sale when the match is unambiguous and removes duplicate sale payments (keeping the earliest).
const SALE_PAYMENT_MIGRATION_KEY = `${STORAGE_PREFIX}:migration:sale_payments:v1`;

const migrateSalePayments = () => {
  if (!isBrowser || window.localStorage.getItem(SALE_PAYMENT_MIGRATION_KEY) === "done") {
    return;
  }

  const sales = readRecords("Sale");
  const payments = readRecords("Payment");
  if (corruptEntities.has("Sale") || corruptEntities.has("Payment")) {
    return; // Never rewrite undecodable data; retry on the next start.
  }

  const normalizeDate = (value) => String(value || "").slice(0, 10);
  const sameMoney = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.005;
  const sameText = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

  // 1. Link orphaned sale payments, only when both the payment and the sale match exactly one counterpart.
  const matchedSaleId = new Map(); // payment record -> sale id
  const paymentsBySale = new Map(); // sale id -> payment records
  payments
    .filter((payment) => payment.reference_type === "sale" && !payment.reference_id)
    .forEach((payment) => {
      const candidates = sales.filter(
        (sale) =>
          sameMoney(sale.total_amount, payment.amount) &&
          sameText(sale.customer_name, payment.customer_name) &&
          normalizeDate(sale.sale_date) === normalizeDate(payment.payment_date)
      );
      if (candidates.length !== 1) {
        return;
      }
      const saleId = candidates[0].id;
      matchedSaleId.set(payment, saleId);
      paymentsBySale.set(saleId, [...(paymentsBySale.get(saleId) || []), payment]);
    });

  // A sale claimed by several orphaned payments is ambiguous, so none of them are linked.
  matchedSaleId.forEach((saleId, payment) => {
    if (paymentsBySale.get(saleId).length > 1) {
      matchedSaleId.delete(payment);
    }
  });

  const linked = payments.map((payment) =>
    matchedSaleId.has(payment)
      ? updateTimestampedRecord(payment, { reference_id: matchedSaleId.get(payment) })
      : payment
  );

  // 2. Remove duplicate sale payments that share a sale id, keeping the earliest created one.
  const keepers = new Map(); // sale id -> record to keep
  const duplicates = new Set();
  linked.forEach((payment) => {
    if (payment.reference_type !== "sale" || !payment.reference_id) {
      return;
    }
    const current = keepers.get(payment.reference_id);
    if (!current) {
      keepers.set(payment.reference_id, payment);
      return;
    }
    const isEarlier = String(payment.created_date || "") < String(current.created_date || "");
    duplicates.add(isEarlier ? current : payment);
    if (isEarlier) {
      keepers.set(payment.reference_id, payment);
    }
  });

  const next = linked.filter((payment) => !duplicates.has(payment));
  if (matchedSaleId.size > 0 || duplicates.size > 0) {
    writeRecords("Payment", next);
  }
  window.localStorage.setItem(SALE_PAYMENT_MIGRATION_KEY, "done");
};

export const initializeCrmData = async () => {
  await migrateLegacyProfileSecrets();
  ensureSeedData();
  ensureDefaultWarehouse();
  await migrateLegacyDemoData();
  migrateSalePayments();
};

export { defaultBusinessProfile, migrateStorageEncryption };
