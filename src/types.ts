/**
 * Strictly 2-column Product schema: SKU/EAN Code & Description
 */
export interface ProductRecord {
  skuEan: string;
  description: string;
}

export interface StoreSettings {
  storeName: string;
  defaultZone: ZoneCode;
  updatedAt: number;
}

export type ZoneCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'M' | 'V' | 'X' | 'Y';
export type RackCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I';
export type BinCode = '1' | '2' | '3';

export interface WarehouseLocation {
  zone: ZoneCode;
  bay: number; // 1..maxBay for zone
  rack: RackCode;
  bin: BinCode;
}

export type HistoryItemType =
  | 'location'
  | 'ean'
  | 'camera-location'
  | 'camera-ean'
  | 'voice-location'
  | 'single-qr'
  | 'container';

export interface HistoryEntry {
  id: string;
  type: HistoryItemType;
  code: string;
  description?: string;
  timestamp: number;
}

export interface FavoriteQRItem {
  id: string;
  value: string;
  createdAt: number;
}

export type EmployeeBottomTab = 'home' | 'scanner' | 'voice' | 'history';
export type HomeSubMode = 'location' | 'ean';
export type ToolView =
  | 'single-qr'
  | 'bulk-qr'
  | 'favorites'
  | 'loading-unloading'
  | 'manage-products'
  | null;

export interface FullOfflineBackup {
  version: number;
  exportedAt: number;
  storeSettings?: StoreSettings;
  products: ProductRecord[];
  history?: HistoryEntry[];
}
