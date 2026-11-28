import type {
  FavoriteQRItem,
  FullOfflineBackup,
  HistoryEntry,
  ProductRecord,
  StoreSettings,
  WarehouseLocation,
} from '../types';
import { DEFAULT_LOCATION } from '../utils/warehouseRules';
import defaultProductsRaw from '../data/defaultProducts.json';

const DB_NAME = 'pro_picker_offline_db';
const DB_VERSION = 1;
const STORE_PRODUCTS = 'products';
const STORE_HISTORY = 'history';

const LS_SETTINGS = 'pp_store_settings_v1';
const LS_LAST_LOCATION = 'pp_last_location_v1';
const LS_FAVORITE_QRS = 'pp_single_qr_favorites_v1';
const LS_BUNDLED_SEEDED = 'pp_bundled_1929_seeded_v1';
const LS_FULL_CATALOG_SEEDED = 'pp_full_sku_catalog_seeded_v1';
const LS_PRODUCTS_CLEARED = 'pp_products_cleared_v1';

export const PUBLIC_SKU_CATALOG_URL = '/sku_id_name_description_no_duplicates.json';

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'Pro Picker Warehouse',
  defaultZone: 'A',
  updatedAt: Date.now(),
};

export interface RawProductEntry {
  sku?: string | number;
  skuEan?: string | number;
  sku_id?: string | number;
  SKU?: string | number;
  'SKU ID'?: string | number;
  'SKU/EAN Code'?: string | number;
  ean?: string | number;
  code?: string | number;
  description?: string;
  'SKU NAME DESCRIPTION'?: string;
  Description?: string;
  name?: string;
  [key: string]: unknown;
}

export interface ProductImportStats {
  products: ProductRecord[];
  totalRows: number;
  uniqueCount: number;
  duplicatesMerged: number;
  skippedEmpty: number;
}

export const EXCLUDED_EXACT_SKU = '10000';

/**
 * Returns true ONLY for the exact excluded SKU ID "10000" (never "1000", "10001", "010000", etc.).
 */
export function isExcludedSku(raw: string): boolean {
  return raw.trim() === EXCLUDED_EXACT_SKU;
}

/**
 * Safely converts an SKU/EAN value to an exact string.
 * Preserves leading zeros, hyphens, letters, and never converts strings to numbers.
 */
function preserveSkuString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return Number.isInteger(raw) ? raw.toFixed(0) : String(raw);
  }
  return String(raw).trim();
}

/**
 * Preserves product descriptions verbatim as strings without altering content.
 */
function preserveDescriptionString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw;
  return String(raw);
}

function extractRawSkuValue(item: RawProductEntry): unknown {
  return (
    item.sku ??
    item.skuEan ??
    item['SKU ID'] ??
    item.sku_id ??
    item['SKU/EAN Code'] ??
    item.SKU ??
    item.ean ??
    item.code
  );
}

function extractRawDescValue(item: RawProductEntry): unknown {
  return (
    item.description ??
    item['SKU NAME DESCRIPTION'] ??
    item.Description ??
    item.name ??
    ''
  );
}

export function normalizeProductListDetailed(items: RawProductEntry[]): ProductImportStats {
  const uniqueMap = new Map<string, ProductRecord>();
  let totalRows = 0;
  let duplicatesMerged = 0;
  let skippedEmpty = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== 'object') {
      skippedEmpty++;
      continue;
    }
    const skuEan = preserveSkuString(extractRawSkuValue(item));
    if (!skuEan || isExcludedSku(skuEan)) {
      skippedEmpty++;
      continue;
    }
    totalRows++;
    const description = preserveDescriptionString(extractRawDescValue(item));
    if (uniqueMap.has(skuEan)) {
      duplicatesMerged++;
    }
    uniqueMap.set(skuEan, { skuEan, description });
  }

  const products = Array.from(uniqueMap.values());
  return {
    products,
    totalRows,
    uniqueCount: products.length,
    duplicatesMerged,
    skippedEmpty,
  };
}

function normalizeProductList(items: RawProductEntry[]): ProductRecord[] {
  return normalizeProductListDetailed(items).products;
}

/**
 * Parses a JSON SKU database payload supporting:
 * - Array of { sku, description }
 * - Array of { "SKU ID", "SKU NAME DESCRIPTION" }
 * - Array of { skuEan, description }
 * - Object containing { products: [...] } or { items: [...] } or { data: [...] }
 */
export function parseSkuJsonPayload(parsed: unknown): ProductImportStats {
  let rawArray: RawProductEntry[] | null = null;
  if (Array.isArray(parsed)) {
    rawArray = parsed as RawProductEntry[];
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.products)) {
      rawArray = obj.products as RawProductEntry[];
    } else if (Array.isArray(obj.items)) {
      rawArray = obj.items as RawProductEntry[];
    } else if (Array.isArray(obj.data)) {
      rawArray = obj.data as RawProductEntry[];
    }
  }

  if (!rawArray) {
    throw new Error('JSON file must contain an array of { "sku", "description" } records.');
  }

  return normalizeProductListDetailed(rawArray);
}

export const BUNDLED_DEFAULT_PRODUCTS: ProductRecord[] = normalizeProductList(
  defaultProductsRaw as RawProductEntry[]
);

// --- High-Speed In-Memory Index for 24K+ SKU Records ---

interface IndexedProductEntry {
  skuLower: string;
  descLower: string;
  record: ProductRecord;
}

let skuIndexMap = new Map<string, ProductRecord>();
let skuLowerIndexMap = new Map<string, ProductRecord>();
let searchIndex: IndexedProductEntry[] = [];
let indexLoaded = false;
let indexLoadPromise: Promise<void> | null = null;
let backgroundCatalogSyncPromise: Promise<number> | null = null;

const productChangeListeners = new Set<() => void>();

export function subscribeProductsChanged(listener: () => void): () => void {
  productChangeListeners.add(listener);
  return () => {
    productChangeListeners.delete(listener);
  };
}

function notifyProductsChanged(): void {
  productChangeListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

function rebuildMemoryIndex(records: ProductRecord[]): void {
  const nextExact = new Map<string, ProductRecord>();
  const nextLower = new Map<string, ProductRecord>();
  const nextSearch: IndexedProductEntry[] = [];

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const cleanSku = preserveSkuString(rec.skuEan);
    if (!cleanSku || isExcludedSku(cleanSku)) continue;
    const normalizedRec: ProductRecord =
      cleanSku === rec.skuEan ? rec : { skuEan: cleanSku, description: rec.description };
    if (nextExact.has(cleanSku)) continue;

    const skuLower = cleanSku.toLowerCase();
    nextExact.set(cleanSku, normalizedRec);
    if (!nextLower.has(skuLower)) {
      nextLower.set(skuLower, normalizedRec);
    }
    nextSearch.push({
      skuLower,
      descLower: normalizedRec.description.toLowerCase(),
      record: normalizedRec,
    });
  }

  skuIndexMap = nextExact;
  skuLowerIndexMap = nextLower;
  searchIndex = nextSearch;
  indexLoaded = true;
}

function upsertInMemoryIndex(record: ProductRecord): void {
  const skuLower = record.skuEan.toLowerCase();
  const existed = skuIndexMap.has(record.skuEan);
  skuIndexMap.set(record.skuEan, record);
  skuLowerIndexMap.set(skuLower, record);

  if (existed) {
    const idx = searchIndex.findIndex((item) => item.record.skuEan === record.skuEan);
    const entry: IndexedProductEntry = {
      skuLower,
      descLower: record.description.toLowerCase(),
      record,
    };
    if (idx >= 0) {
      searchIndex[idx] = entry;
    } else {
      searchIndex.push(entry);
    }
  } else {
    searchIndex.push({
      skuLower,
      descLower: record.description.toLowerCase(),
      record,
    });
  }
}

function deleteFromMemoryIndex(skuEan: string): void {
  const existing = skuIndexMap.get(skuEan);
  if (!existing) return;
  skuIndexMap.delete(skuEan);
  const lower = skuEan.toLowerCase();
  if (skuLowerIndexMap.get(lower)?.skuEan === skuEan) {
    skuLowerIndexMap.delete(lower);
  }
  searchIndex = searchIndex.filter((item) => item.record.skuEan !== skuEan);
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: 'skuEan' });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const histStore = db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        histStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
  });
  return dbPromise;
}

async function ensureMemoryIndexLoaded(): Promise<void> {
  if (indexLoaded) return;
  if (indexLoadPromise) return indexLoadPromise;

  indexLoadPromise = (async () => {
    const db = await openDB();
    const all = await new Promise<ProductRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readonly');
      const store = tx.objectStore(STORE_PRODUCTS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as ProductRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    // Purge exact SKU "10000" from existing IndexedDB caches if previously stored
    const staleExcludedKeys = all
      .filter((rec) => rec && isExcludedSku(String(rec.skuEan ?? '')))
      .map((rec) => rec.skuEan);
    if (staleExcludedKeys.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
        const store = tx.objectStore(STORE_PRODUCTS);
        for (const k of staleExcludedKeys) {
          store.delete(k);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    rebuildMemoryIndex(all);
  })().finally(() => {
    indexLoadPromise = null;
  });

  return indexLoadPromise;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

// --- LocalStorage Settings & Last Location ---

export function ensureDefaultsInitialized(): void {
  if (!localStorage.getItem(LS_SETTINGS)) {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(DEFAULT_SETTINGS));
  }
}

/**
 * Fetches and indexes the bundled 21K+ public SKU JSON file cleanly without blocking the UI.
 */
export async function syncPublicSkuCatalog(
  replaceAll = false,
  onProgress?: (saved: number, total: number) => void
): Promise<number> {
  if (backgroundCatalogSyncPromise && !replaceAll && !onProgress) {
    return backgroundCatalogSyncPromise;
  }

  const run = (async () => {
    let publicProducts: ProductRecord[] = [];
    try {
      const response = await fetch(PUBLIC_SKU_CATALOG_URL, { cache: 'default' });
      if (response.ok) {
        const json = await response.json();
        const stats = parseSkuJsonPayload(json);
        publicProducts = stats.products;
      }
    } catch {
      // Offline or public catalog unavailable — fall back gracefully to bundled defaults
    }

    // Combine bundled defaults + public 21K+ catalog (preserving all records, string IDs intact)
    const combined =
      publicProducts.length > 0
        ? [...BUNDLED_DEFAULT_PRODUCTS, ...publicProducts]
        : BUNDLED_DEFAULT_PRODUCTS;

    const saved = await batchUpsertProducts(combined, replaceAll, onProgress);
    localStorage.setItem(LS_BUNDLED_SEEDED, '1');
    if (publicProducts.length > 0) {
      localStorage.setItem(LS_FULL_CATALOG_SEEDED, '1');
    }
    localStorage.removeItem(LS_PRODUCTS_CLEARED);
    return saved;
  })();

  if (!replaceAll && !onProgress) {
    backgroundCatalogSyncPromise = run.finally(() => {
      backgroundCatalogSyncPromise = null;
    });
    return backgroundCatalogSyncPromise;
  }

  return run;
}

export async function initializeOfflineStorage(): Promise<void> {
  ensureDefaultsInitialized();
  await ensureMemoryIndexLoaded();

  const clearedByUser = Boolean(localStorage.getItem(LS_PRODUCTS_CLEARED));
  const seededBase = Boolean(localStorage.getItem(LS_BUNDLED_SEEDED));
  const seededFull = Boolean(localStorage.getItem(LS_FULL_CATALOG_SEEDED));
  const count = skuIndexMap.size;

  if (!seededBase && !clearedByUser) {
    const replaceAll = count <= 8;
    await batchUpsertProducts(BUNDLED_DEFAULT_PRODUCTS, replaceAll);
    localStorage.setItem(LS_BUNDLED_SEEDED, '1');
  } else if (count === 0 && !clearedByUser) {
    await batchUpsertProducts(BUNDLED_DEFAULT_PRODUCTS, true);
  }

  // Load the 21,466+ bundled public SKU JSON database in the background without blocking startup
  if (!seededFull && !clearedByUser) {
    void syncPublicSkuCatalog(false).catch(() => {});
  }
}

export async function restoreBundledDefaultProducts(
  replaceAll = false,
  onProgress?: (saved: number, total: number) => void
): Promise<number> {
  return syncPublicSkuCatalog(replaceAll, onProgress);
}

export function getStoreSettings(): StoreSettings {
  ensureDefaultsInitialized();
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_SETTINGS) || 'null');
    return parsed ? { ...DEFAULT_SETTINGS, ...parsed } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveStoreSettings(settings: StoreSettings): void {
  localStorage.setItem(LS_SETTINGS, JSON.stringify({ ...settings, updatedAt: Date.now() }));
}

export function getLastLocation(): WarehouseLocation {
  try {
    const raw = localStorage.getItem(LS_LAST_LOCATION);
    if (!raw) return DEFAULT_LOCATION;
    return JSON.parse(raw) as WarehouseLocation;
  } catch {
    return DEFAULT_LOCATION;
  }
}

export function saveLastLocation(loc: WarehouseLocation): void {
  localStorage.setItem(LS_LAST_LOCATION, JSON.stringify(loc));
}

// --- IndexedDB + O(1) Memory-Indexed 2-Column Product Database ---

/**
 * O(1) exact SKU lookup preserving exact string characters and leading zeros.
 * Falls back to case-insensitive SKU lookup only if exact key is absent.
 */
export async function getProductBySkuEan(skuEan: string): Promise<ProductRecord | undefined> {
  const key = preserveSkuString(skuEan);
  if (!key || isExcludedSku(key)) return undefined;
  await ensureMemoryIndexLoaded();
  return skuIndexMap.get(key) ?? skuLowerIndexMap.get(key.toLowerCase());
}

/**
 * Synchronous O(1) lookup against the already-warmed in-memory index (returns undefined if not loaded yet).
 */
export function getProductBySkuEanSync(skuEan: string): ProductRecord | undefined {
  if (!indexLoaded) return undefined;
  const key = preserveSkuString(skuEan);
  if (!key || isExcludedSku(key)) return undefined;
  return skuIndexMap.get(key) ?? skuLowerIndexMap.get(key.toLowerCase());
}

export async function getAllProducts(): Promise<ProductRecord[]> {
  await ensureMemoryIndexLoaded();
  return searchIndex.map((entry) => entry.record);
}

export async function getProductCount(): Promise<number> {
  await ensureMemoryIndexLoaded();
  return skuIndexMap.size;
}

export async function upsertProduct(product: ProductRecord): Promise<void> {
  const clean: ProductRecord = {
    skuEan: preserveSkuString(product.skuEan),
    description: preserveDescriptionString(product.description),
  };
  if (!clean.skuEan || isExcludedSku(clean.skuEan)) return;
  await ensureMemoryIndexLoaded();
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).put(clean);
    tx.oncomplete = () => {
      localStorage.removeItem(LS_PRODUCTS_CLEARED);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
  upsertInMemoryIndex(clean);
  notifyProductsChanged();
}

/**
 * Saves an array of 24K+ deduplicated products into IndexedDB in non-blocking chunks
 * (2,000 records per transaction) to prevent UI freezing and WebView crashes.
 */
export async function batchUpsertProducts(
  products: ProductRecord[],
  replaceAll = false,
  onProgress?: (saved: number, total: number) => void
): Promise<number> {
  const deduped = normalizeProductList(products as unknown as RawProductEntry[]);
  await ensureMemoryIndexLoaded();
  const db = await openDB();

  if (replaceAll) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PRODUCTS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const CHUNK_SIZE = 2000;
  const total = deduped.length;

  for (let offset = 0; offset < total; offset += CHUNK_SIZE) {
    const end = Math.min(offset + CHUNK_SIZE, total);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      const store = tx.objectStore(STORE_PRODUCTS);
      for (let i = offset; i < end; i++) {
        store.put(deduped[i]);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    onProgress?.(end, total);
    if (end < total) {
      await yieldToMainThread();
    }
  }

  if (deduped.length > 0) {
    localStorage.removeItem(LS_PRODUCTS_CLEARED);
  }

  // Update in-memory index efficiently without re-reading IndexedDB
  if (replaceAll) {
    rebuildMemoryIndex(deduped);
  } else {
    const mergedMap = new Map(skuIndexMap);
    for (let i = 0; i < deduped.length; i++) {
      mergedMap.set(deduped[i].skuEan, deduped[i]);
    }
    rebuildMemoryIndex(Array.from(mergedMap.values()));
  }

  notifyProductsChanged();
  return deduped.length;
}

export async function deleteProduct(skuEan: string): Promise<void> {
  await ensureMemoryIndexLoaded();
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).delete(skuEan);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  deleteFromMemoryIndex(skuEan);
  notifyProductsChanged();
}

export async function clearAllProducts(): Promise<void> {
  await ensureMemoryIndexLoaded();
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).clear();
    tx.oncomplete = () => {
      localStorage.setItem(LS_PRODUCTS_CLEARED, '1');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
  rebuildMemoryIndex([]);
  notifyProductsChanged();
}

/**
 * High-speed search over 24,000+ SKU records using the pre-built in-memory index.
 * Ranks exact SKU match -> SKU prefix matches -> SKU substring -> description substring.
 */
export async function searchProductsLocal(
  query: string,
  limit = 25
): Promise<{
  exact: ProductRecord | null;
  matches: ProductRecord[];
}> {
  const q = preserveSkuString(query);
  if (!q) return { exact: null, matches: [] };
  await ensureMemoryIndexLoaded();

  const qLower = q.toLowerCase();
  const exact = skuIndexMap.get(q) ?? skuLowerIndexMap.get(qLower) ?? null;

  const prefixMatches: ProductRecord[] = [];
  const skuContainsMatches: ProductRecord[] = [];
  const descMatches: ProductRecord[] = [];

  if (exact) {
    prefixMatches.push(exact);
  }

  for (let i = 0; i < searchIndex.length; i++) {
    const entry = searchIndex[i];
    if (exact && entry.record.skuEan === exact.skuEan) continue;

    if (entry.skuLower.startsWith(qLower)) {
      prefixMatches.push(entry.record);
      if (prefixMatches.length >= limit) break;
    } else if (skuContainsMatches.length < limit && entry.skuLower.includes(qLower)) {
      skuContainsMatches.push(entry.record);
    } else if (descMatches.length < limit && entry.descLower.includes(qLower)) {
      descMatches.push(entry.record);
    }
  }

  const combined = [...prefixMatches, ...skuContainsMatches, ...descMatches].slice(0, limit);
  return { exact, matches: combined };
}

/**
 * Fast paginated slice for the Product Directory table without blocking on 24K+ rows.
 */
export async function queryProductsPage(
  query: string,
  page: number,
  pageSize: number
): Promise<{
  items: ProductRecord[];
  filteredTotal: number;
  totalCount: number;
}> {
  await ensureMemoryIndexLoaded();
  const totalCount = searchIndex.length;
  const q = query.trim().toLowerCase();

  if (!q) {
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    const end = Math.min(start + pageSize, totalCount);
    const items: ProductRecord[] = [];
    for (let i = start; i < end; i++) {
      items.push(searchIndex[i].record);
    }
    return { items, filteredTotal: totalCount, totalCount };
  }

  const matched: ProductRecord[] = [];
  for (let i = 0; i < searchIndex.length; i++) {
    const entry = searchIndex[i];
    if (entry.skuLower.includes(q) || entry.descLower.includes(q)) {
      matched.push(entry.record);
    }
  }

  const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: matched.slice(start, start + pageSize),
    filteredTotal: matched.length,
    totalCount,
  };
}

// --- IndexedDB Scan History ---

export async function addHistoryEntry(
  entry: Omit<HistoryEntry, 'id' | 'timestamp'>
): Promise<HistoryEntry> {
  const record: HistoryEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
  };
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllHistory(): Promise<HistoryEntry[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HISTORY, 'readonly');
    const req = tx.objectStore(STORE_HISTORY).getAll();
    req.onsuccess = () => {
      const list = (req.result as HistoryEntry[]) || [];
      list.sort((a, b) => b.timestamp - a.timestamp);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllHistory(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_HISTORY, 'readwrite');
    tx.objectStore(STORE_HISTORY).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Full JSON Offline Backup, SKU JSON Import & Restore ---

export async function exportFullBackup(): Promise<FullOfflineBackup> {
  const [products, history] = await Promise.all([getAllProducts(), getAllHistory()]);
  return {
    version: 2,
    exportedAt: Date.now(),
    storeSettings: getStoreSettings(),
    products,
    history,
  };
}

export async function restoreFullBackup(
  input: unknown,
  options?: {
    replaceProducts?: boolean;
    onProgress?: (saved: number, total: number) => void;
  }
): Promise<{
  productsCount: number;
  duplicatesMerged: number;
  historyCount: number;
}> {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid backup or SKU JSON file format.');
  }

  // Raw JSON array of { sku, description } or { "SKU ID", "SKU NAME DESCRIPTION" }
  if (Array.isArray(input)) {
    const stats = parseSkuJsonPayload(input);
    if (stats.uniqueCount === 0) {
      throw new Error('No valid SKU records found in JSON array.');
    }
    const productsCount = await batchUpsertProducts(
      stats.products,
      Boolean(options?.replaceProducts),
      options?.onProgress
    );
    localStorage.setItem(LS_BUNDLED_SEEDED, '1');
    localStorage.setItem(LS_FULL_CATALOG_SEEDED, '1');
    return {
      productsCount,
      duplicatesMerged: stats.duplicatesMerged,
      historyCount: 0,
    };
  }

  const backup = input as FullOfflineBackup & {
    products?: RawProductEntry[];
    items?: RawProductEntry[];
    data?: RawProductEntry[];
  };

  if (backup.storeSettings) {
    saveStoreSettings(backup.storeSettings);
  }

  const rawList = Array.isArray(backup.products)
    ? backup.products
    : Array.isArray(backup.items)
      ? backup.items
      : Array.isArray(backup.data)
        ? backup.data
        : null;

  let productsCount = 0;
  let duplicatesMerged = 0;
  if (rawList) {
    const stats = normalizeProductListDetailed(rawList);
    duplicatesMerged = stats.duplicatesMerged;
    productsCount = await batchUpsertProducts(
      stats.products,
      options?.replaceProducts ?? true,
      options?.onProgress
    );
  }

  let historyCount = 0;
  if (Array.isArray(backup.history)) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_HISTORY);
      store.clear();
      for (const h of backup.history || []) {
        if (h && h.id && h.code) {
          store.put(h);
          historyCount += 1;
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  localStorage.setItem(LS_BUNDLED_SEEDED, '1');
  localStorage.setItem(LS_FULL_CATALOG_SEEDED, '1');
  return {
    productsCount,
    duplicatesMerged,
    historyCount,
  };
}

/**
 * Offline Single QR Favorites Storage (persisted locally via localStorage)
 */
export function getFavoriteQRs(): FavoriteQRItem[] {
  try {
    const raw = localStorage.getItem(LS_FAVORITE_QRS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FavoriteQRItem =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.value === 'string' &&
          item.value.trim().length > 0 &&
          typeof item.createdAt === 'number'
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

function saveFavoriteQRs(items: FavoriteQRItem[]): void {
  try {
    localStorage.setItem(LS_FAVORITE_QRS, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function toggleFavoriteQR(rawValue: string): {
  favorites: FavoriteQRItem[];
  added: boolean;
} {
  const value = rawValue.trim();
  const current = getFavoriteQRs();
  if (!value) {
    return { favorites: current, added: false };
  }

  const existingIndex = current.findIndex((item) => item.value === value);
  if (existingIndex >= 0) {
    const next = current.filter((item) => item.value !== value);
    saveFavoriteQRs(next);
    return { favorites: next, added: false };
  }

  const newItem: FavoriteQRItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    value,
    createdAt: Date.now(),
  };
  const next = [newItem, ...current];
  saveFavoriteQRs(next);
  return { favorites: next, added: true };
}

export function removeFavoriteQR(id: string): FavoriteQRItem[] {
  const next = getFavoriteQRs().filter((item) => item.id !== id);
  saveFavoriteQRs(next);
  return next;
}

export function clearFavoriteQRs(): FavoriteQRItem[] {
  saveFavoriteQRs([]);
  return [];
}

