import type { BinCode, RackCode, WarehouseLocation, ZoneCode } from '../types';

export const ZONE_MAX_BAYS: Record<ZoneCode, number> = {
  A: 24,
  B: 40,
  C: 38,
  D: 28,
  E: 30,
  F: 20,
  M: 2,
  V: 13,
  X: 16,
  Y: 8,
};

export const VALID_ZONES: ZoneCode[] = ['A', 'B', 'C', 'D', 'E', 'F', 'M', 'V', 'X', 'Y'];
export const VALID_RACKS: RackCode[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
export const ZONE_M_RACKS: RackCode[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const VALID_BINS: BinCode[] = ['1', '2', '3'];

export function getRacksForZone(zone: ZoneCode): RackCode[] {
  return zone === 'M' ? ZONE_M_RACKS : VALID_RACKS;
}

export const DEFAULT_LOCATION: WarehouseLocation = {
  zone: 'A',
  bay: 1,
  rack: 'A',
  bin: '1',
};

export function padBay(bay: number): string {
  return String(bay).padStart(2, '0');
}

export function formatLocation(loc: WarehouseLocation): string {
  return `${loc.zone}-${padBay(loc.bay)}-${loc.rack}-${loc.bin}`;
}

export function getBaysForZone(zone: ZoneCode): number[] {
  const max = ZONE_MAX_BAYS[zone];
  return Array.from({ length: max }, (_, idx) => idx + 1);
}

/**
 * Steps a warehouse location forward (+1) or backward (-1) across Bin -> Rack -> Bay -> Zone.
 */
export function stepLocation(loc: WarehouseLocation, delta: 1 | -1): WarehouseLocation {
  let zoneIdx = VALID_ZONES.indexOf(loc.zone);
  let bay = loc.bay;
  let zoneRacks = getRacksForZone(VALID_ZONES[zoneIdx]);
  let rackIdx = Math.max(0, Math.min(zoneRacks.length - 1, zoneRacks.indexOf(loc.rack)));
  let binIdx = VALID_BINS.indexOf(loc.bin);

  binIdx += delta;
  if (binIdx >= VALID_BINS.length) {
    binIdx = 0;
    rackIdx += 1;
    if (rackIdx >= zoneRacks.length) {
      rackIdx = 0;
      bay += 1;
      const maxBay = ZONE_MAX_BAYS[VALID_ZONES[zoneIdx]];
      if (bay > maxBay) {
        bay = 1;
        zoneIdx = (zoneIdx + 1) % VALID_ZONES.length;
        zoneRacks = getRacksForZone(VALID_ZONES[zoneIdx]);
      }
    }
  } else if (binIdx < 0) {
    binIdx = VALID_BINS.length - 1;
    rackIdx -= 1;
    if (rackIdx < 0) {
      bay -= 1;
      if (bay < 1) {
        zoneIdx = (zoneIdx - 1 + VALID_ZONES.length) % VALID_ZONES.length;
        bay = ZONE_MAX_BAYS[VALID_ZONES[zoneIdx]];
        zoneRacks = getRacksForZone(VALID_ZONES[zoneIdx]);
      }
      rackIdx = zoneRacks.length - 1;
    }
  }

  return {
    zone: VALID_ZONES[zoneIdx],
    bay,
    rack: zoneRacks[rackIdx],
    bin: VALID_BINS[binIdx],
  };
}

export function isValidZone(val: string): val is ZoneCode {
  return VALID_ZONES.includes(val.toUpperCase() as ZoneCode);
}

export function isValidRack(val: string): val is RackCode {
  return VALID_RACKS.includes(val.toUpperCase() as RackCode);
}

export function isValidBin(val: string): val is BinCode {
  return VALID_BINS.includes(val as BinCode);
}

export function validateLocationParts(
  zoneRaw: string,
  bayRaw: number,
  rackRaw: string,
  binRaw: string
): { valid: true; location: WarehouseLocation; formatted: string } | { valid: false; error: string } {
  const zone = zoneRaw.trim().toUpperCase();
  const rack = rackRaw.trim().toUpperCase();
  const bin = binRaw.trim();

  if (!isValidZone(zone)) {
    return {
      valid: false,
      error: `Invalid zone "${zoneRaw}". Allowed zones: ${VALID_ZONES.join(', ')}.`,
    };
  }

  const maxBay = ZONE_MAX_BAYS[zone];
  if (!Number.isInteger(bayRaw) || bayRaw < 1 || bayRaw > maxBay) {
    return {
      valid: false,
      error: `Zone ${zone} supports bays 01–${padBay(maxBay)} (got ${bayRaw}).`,
    };
  }

  const allowedRacks = getRacksForZone(zone);
  if (!isValidRack(rack) || !allowedRacks.includes(rack)) {
    return {
      valid: false,
      error: `Invalid rack "${rackRaw}". Zone ${zone} supports racks ${allowedRacks[0]}–${allowedRacks[allowedRacks.length - 1]}.`,
    };
  }

  if (!isValidBin(bin)) {
    return {
      valid: false,
      error: `Invalid bin "${binRaw}". Allowed bins: 1–3.`,
    };
  }

  const location: WarehouseLocation = { zone, bay: bayRaw, rack, bin };
  return { valid: true, location, formatted: formatLocation(location) };
}

/**
 * Parses manual location strings with auto-padding:
 * e.g. "a-2-g-2" -> "A-02-G-2", "b 14 c 3" -> "B-14-C-3", "E05H1" -> "E-05-H-1"
 */
export function parseManualLocation(
  input: string
): { valid: true; location: WarehouseLocation; formatted: string } | { valid: false; error: string } {
  const cleaned = input.trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'Enter a location such as A-02-G-2.' };
  }

  // Separated format: A-2-G-2, A 2 G 2, A/02/G/2, A.2.G.2
  const sepMatch = cleaned.match(/^([A-Z])\s*[-_/\s.]+\s*(\d{1,2})\s*[-_/\s.]+\s*([A-Z])\s*[-_/\s.]+\s*(\d)$/);
  if (sepMatch) {
    return validateLocationParts(sepMatch[1], parseInt(sepMatch[2], 10), sepMatch[3], sepMatch[4]);
  }

  // Compact format: A02G2 or A2G2
  const compactMatch = cleaned.match(/^([A-Z])(\d{1,2})([A-Z])(\d)$/);
  if (compactMatch) {
    return validateLocationParts(compactMatch[1], parseInt(compactMatch[2], 10), compactMatch[3], compactMatch[4]);
  }

  return {
    valid: false,
    error: 'Use format ZONE-BAY-RACK-BIN (for example A-2-G-2).',
  };
}

/**
 * Searches arbitrary OCR or scanned text for a strictly valid Warehouse Location.
 * Ignores screen noise and non-warehouse zone letters (e.g. Z-15-A-13 is rejected because Z is not a valid zone).
 */
export function extractValidLocationFromText(rawText: string): {
  location: WarehouseLocation;
  formatted: string;
} | null {
  if (!rawText) return null;

  // 1. Direct full-string match first (exact QR/barcode scans like "M-01-A-1" or "A-02-G-2")
  const direct = parseManualLocation(rawText);
  if (direct.valid) {
    return { location: direct.location, formatted: direct.formatted };
  }

  const normalized = rawText.toUpperCase();

  // Helper to fix common OCR digit confusions ONLY inside numeric bay/bin slots
  const fixOcrDigits = (rawDigits: string): number => {
    const fixed = rawDigits
      .replace(/[OQ]/g, '0')
      .replace(/[IL|]/g, '1')
      .replace(/S/g, '5')
      .replace(/B/g, '8');
    if (!/^\d+$/.test(fixed)) return NaN;
    return parseInt(fixed, 10);
  };

  // 2. Strict separated pattern first (most reliable on rack labels & QR codes)
  const sepRegex =
    /(?:^|[^A-Z0-9])([A-FMVXY])\s*[-–—_./\s]\s*([0-9OIL|]{1,2})\s*[-–—_./\s]\s*([A-I])\s*[-–—_./\s]\s*([1-3IL|])(?=$|[^A-Z0-9])/g;
  let match: RegExpExecArray | null;
  while ((match = sepRegex.exec(normalized)) !== null) {
    const bayNum = fixOcrDigits(match[2]);
    const binNum = fixOcrDigits(match[4]);
    if (!Number.isInteger(bayNum) || !Number.isInteger(binNum)) continue;
    const res = validateLocationParts(match[1], bayNum, match[3], String(binNum));
    if (res.valid) {
      return { location: res.location, formatted: res.formatted };
    }
  }

  // 3. Compact rack label fallback (e.g. M01A1, A02G2, A2G2)
  const compactRegex = /(?:^|[^A-Z0-9])([A-FMVXY])(\d{1,2})([A-I])([1-3])(?=$|[^A-Z0-9])/g;
  while ((match = compactRegex.exec(normalized)) !== null) {
    const res = validateLocationParts(match[1], parseInt(match[2], 10), match[3], match[4]);
    if (res.valid) {
      return { location: res.location, formatted: res.formatted };
    }
  }

  return null;
}

// --- Multi-language Voice Location Parser (English, Hindi Devanagari, Hinglish) ---

const WORD_TO_LETTER: Record<string, string> = {
  // English & NATO phonetic & common STT homophones
  a: 'A', alpha: 'A', alfa: 'A', apple: 'A', ay: 'A', eh: 'A', ए: 'A',
  b: 'B', bravo: 'B', bee: 'B', be: 'B', boy: 'B', ball: 'B', बी: 'B',
  c: 'C', charlie: 'C', see: 'C', sea: 'C', cat: 'C', सी: 'C',
  d: 'D', delta: 'D', dee: 'D', dog: 'D', डी: 'D',
  e: 'E', echo: 'E', ee: 'E', elephant: 'E', ई: 'E',
  f: 'F', foxtrot: 'F', ef: 'F', eff: 'F', fish: 'F', एफ: 'F',
  g: 'G', golf: 'G', gee: 'G', ji: 'G', jee: 'G', जी: 'G',
  h: 'H', hotel: 'H', aitch: 'H', ech: 'H', haitch: 'H', एच: 'H',
  i: 'I', india: 'I', eye: 'I', ice: 'I', आई: 'I',
  m: 'M', mike: 'M', em: 'M', mango: 'M', mother: 'M', एम: 'M',
  v: 'V', victor: 'V', vee: 'V', we: 'V', vi: 'V', वी: 'V',
  x: 'X', xray: 'X', 'x-ray': 'X', ex: 'X', eks: 'X', एक्स: 'X',
  y: 'Y', yankee: 'Y', why: 'Y', wye: 'Y', vai: 'Y', वाई: 'Y', वाइ: 'Y',
};

const WORD_TO_NUMBER: Record<string, number> = {
  // English
  zero: 0, oh: 0, o: 0,
  one: 1, won: 1,
  two: 2, to: 2, too: 2, tu: 2,
  three: 3, tree: 3, free: 3,
  four: 4, for: 4, fore: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8, ate: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  // Hinglish
  shunya: 0, sunya: 0,
  ek: 1, aik: 1, ik: 1,
  do: 2, doh: 2, doo: 2,
  teen: 3, tin: 3,
  char: 4, chaar: 4,
  panch: 5, paanch: 5,
  chhe: 6, che: 6, chah: 6, chhay: 6,
  saat: 7, sat: 7,
  aath: 8, ath: 8,
  nau: 9, no: 9, nao: 9,
  das: 10, dus: 10,
  gyarah: 11, gyara: 11,
  barah: 12, bara: 12,
  terah: 13, tera: 13,
  chaudah: 14, chauda: 14,
  pandrah: 15, pandra: 15,
  solah: 16, sola: 16,
  satrah: 17, satra: 17,
  atharah: 18, athara: 18,
  unnis: 19, unees: 19,
  bees: 20, bis: 20,
  ikkis: 21, ekkis: 21,
  bais: 22, baees: 22,
  teis: 23, tayis: 23,
  chaubis: 24, chobis: 24,
  pachis: 25, pachchis: 25,
  chhabbis: 26, chhabis: 26,
  sattais: 27, satais: 27,
  athais: 28, atthais: 28,
  untis: 29, untees: 29,
  tees: 30, tis: 30,
  ikattis: 31, iktis: 31,
  battis: 32, batis: 32,
  taintis: 33, tetis: 33,
  chauntis: 34, chautis: 34,
  paintis: 35, paitis: 35,
  chhattis: 36, chatis: 36,
  saintis: 37, saitis: 37,
  adtis: 38, artish: 38,
  untalis: 39, untaalis: 39,
  chalis: 40, chaalis: 40,
  // Hindi Devanagari words
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'छ': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15,
  'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20,
  'इक्कीस': 21, 'बाईस': 22, 'तेईस': 23, 'चौबीस': 24, 'पच्चीस': 25,
  'छब्बीस': 26, 'सत्ताईस': 27, 'अट्ठाईस': 28, 'उनतीस': 29, 'तीस': 30,
  'इकतीस': 31, 'बत्तीस': 32, 'तैंतीस': 33, 'चौंतीस': 34, 'पैंतीस': 35,
  'छत्तीस': 36, 'सैंतीस': 37, 'अड़तीस': 38, 'उनतालीस': 39, 'चालीस': 40,
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

const NOISE_WORDS = new Set([
  'zone', 'bay', 'rack', 'bin', 'location', 'dash', 'hyphen', 'number', 'no', 'to', 'se', 'mein', 'me', 'ka', 'ki',
  'जोन', 'बे', 'रैक', 'बिन', 'नंबर', 'लोकेशन',
]);

type ParsedToken = { kind: 'letter'; value: string } | { kind: 'number'; value: number };

function normalizeDevanagariDigits(str: string): string {
  return str.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d);
}

/**
 * Parses spoken Hinglish / Hindi / English warehouse location phrases:
 * Examples: "A 02 G 2", "Alpha two Golf two", "B चौदह C तीन", "E bees H ek", "Zone B Bay 14 Rack C Bin 3"
 */
export function parseVoiceLocation(
  transcript: string
): { valid: true; location: WarehouseLocation; formatted: string } | { valid: false; error: string } {
  const raw = normalizeDevanagariDigits(transcript.trim());
  if (!raw) {
    return { valid: false, error: 'No speech detected. Say a location like "A 02 G 2".' };
  }

  // First try direct manual parse (handles "A-02-G-2" or "B14C3" spoken cleanly)
  const direct = parseManualLocation(raw);
  if (direct.valid) return direct;

  // Split alphanumeric boundaries so "B14" becomes ["B", "14"]
  const spaced = raw
    .replace(/[-_/,.:;]+/g, ' ')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2');

  const rawWords = spaced.split(/\s+/).filter(Boolean);
  const tokens: ParsedToken[] = [];

  for (let i = 0; i < rawWords.length; i++) {
    const w = rawWords[i].toLowerCase();

    // Check digits first
    if (/^\d+$/.test(w)) {
      tokens.push({ kind: 'number', value: parseInt(w, 10) });
      continue;
    }

    // Handle "twenty four", "thirty eight" compound English numbers
    if ((w === 'twenty' || w === 'thirty') && i + 1 < rawWords.length) {
      const nextNum = WORD_TO_NUMBER[rawWords[i + 1].toLowerCase()];
      if (nextNum !== undefined && nextNum >= 1 && nextNum <= 9) {
        tokens.push({ kind: 'number', value: (w === 'twenty' ? 20 : 30) + nextNum });
        i++;
        continue;
      }
    }

    // Special disambiguation: "to" can mean 2 when expected as number; skip pure filler words
    if (NOISE_WORDS.has(w) && w !== 'to') {
      continue;
    }

    if (WORD_TO_LETTER[w] && !(w === 'to' && tokens.length >= 1)) {
      tokens.push({ kind: 'letter', value: WORD_TO_LETTER[w] });
      continue;
    }

    if (WORD_TO_NUMBER[w] !== undefined) {
      tokens.push({ kind: 'number', value: WORD_TO_NUMBER[w] });
      continue;
    }

    // Single Latin letter fallback
    if (/^[a-z]$/.test(w)) {
      tokens.push({ kind: 'letter', value: w.toUpperCase() });
    }
  }

  // Merge two single-digit numbers spoken for bay (e.g. "A zero two G two" -> A, 0, 2, G, 2 -> A, 2, G, 2; "B one four C three" -> B, 14, C, 3)
  const merged: ParsedToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    // If we just saw Zone letter (merged.length === 1) and have two single digits before Rack letter
    if (
      merged.length === 1 &&
      merged[0].kind === 'letter' &&
      cur.kind === 'number' &&
      cur.value >= 0 &&
      cur.value <= 9 &&
      next?.kind === 'number' &&
      next.value >= 0 &&
      next.value <= 9 &&
      tokens[i + 2]?.kind === 'letter'
    ) {
      merged.push({ kind: 'number', value: cur.value * 10 + next.value });
      i++;
      continue;
    }
    merged.push(cur);
  }

  // Find pattern: Letter (Zone), Number (Bay), Letter (Rack), Number (Bin)
  for (let i = 0; i <= merged.length - 4; i++) {
    const t0 = merged[i];
    const t1 = merged[i + 1];
    const t2 = merged[i + 2];
    const t3 = merged[i + 3];
    if (t0.kind === 'letter' && t1.kind === 'number' && t2.kind === 'letter' && t3.kind === 'number') {
      return validateLocationParts(t0.value, t1.value, t2.value, String(t3.value));
    }
  }

  return {
    valid: false,
    error: `Could not parse a valid location from "${transcript}". Try saying Zone, Bay, Rack, Bin (e.g. "A 02 G 2").`,
  };
}

// --- Voice SKU / EAN Barcode Parser (Preserves Leading Zeros & Exact Characters) ---

const SPOKEN_SINGLE_DIGIT: Record<string, string> = {
  // English (including plurals spoken with "times", e.g. "4 times zeros")
  '0': '0', zero: '0', zeros: '0', zeroes: '0', oh: '0', ohs: '0', o: '0', jiro: '0', jeero: '0',
  '1': '1', one: '1', ones: '1', won: '1',
  '2': '2', two: '2', twos: '2', to: '2', too: '2', tu: '2',
  '3': '3', three: '3', threes: '3', tree: '3', free: '3',
  '4': '4', four: '4', fours: '4', for: '4', fore: '4',
  '5': '5', five: '5', fives: '5',
  '6': '6', six: '6', sixes: '6',
  '7': '7', seven: '7', sevens: '7',
  '8': '8', eight: '8', eights: '8', ate: '8',
  '9': '9', nine: '9', nines: '9',
  // Hinglish
  shunya: '0', sunya: '0',
  ek: '1', aik: '1', ik: '1',
  do: '2', doh: '2', doo: '2',
  teen: '3', tin: '3',
  char: '4', chaar: '4',
  panch: '5', paanch: '5',
  chhe: '6', che: '6', chah: '6', chhay: '6',
  saat: '7', sat: '7',
  aath: '8', ath: '8',
  nau: '9', nao: '9',
  // Hindi Devanagari
  'शून्य': '0', 'जीरो': '0', 'ज़ीरो': '0', 'जिरो': '0', 'ज़िरो': '0',
  'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4',
  'पांच': '5', 'पाँच': '5', 'छह': '6', 'छ': '6', 'सात': '7', 'आठ': '8', 'नौ': '9',
};

const REPEAT_CONNECTOR_WORDS = new Set([
  'time',
  'times',
  'tim',
  'taim',
  'x',
  '*',
  '×',
  'into',
  'bar',
  'baar',
  'बार',
  'टाइम',
  'टाइम्स',
]);

const WORD_MULTIPLIERS: Record<string, number> = {
  double: 2,
  doble: 2,
  dubble: 2,
  dabal: 2,
  dubal: 2,
  dabble: 2,
  'डबल': 2,
  triple: 3,
  tripple: 3,
  tripal: 3,
  trible: 3,
  'ट्रिपल': 3,
  quadruple: 4,
  quad: 4,
};

const ORDINAL_REPEAT_WORDS: Record<string, number> = {
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};

const SKU_TRIGGER_WORDS = new Set([
  'sku', 'ean', 'barcode', 'bar', 'code', 'item', 'product', 'number', 'no', 'id',
  'scan', 'search', 'find', 'check', 'show', 'open', 'get',
  'कोड', 'बारकोड', 'नंबर',
]);

const SKU_HYPHEN_WORDS = new Set(['dash', 'hyphen', 'minus']);

const REPEAT_PHRASE_REGEX =
  /(?:times?|baar|bar|बार|टाइम|टाइम्स|double|doble|dubble|dabal|dubal|dabble|डबल|triple|tripple|tripal|trible|ट्रिपल|quadruple|\*|×|\binto\b|\d+x\b)/i;

export interface ParsedVoiceSkuResult {
  code: string;
  explicitSkuTrigger: boolean;
}

/**
 * Splits glued repeat tokens like "3time", "4times", "14time", "3time1", "4*0", "14*0", "5x", "4-time"
 * into separate tokens so repeat expansion handles both spaced and glued STT output.
 */
function expandGluedRepeatTokens(tokens: string[]): string[] {
  const out: string[] = [];
  for (const rawTok of tokens) {
    // Split hyphens glued onto repeat words (e.g. "4-time", "four-times", "double-zero")
    const subTokens = REPEAT_PHRASE_REGEX.test(rawTok) && rawTok.includes('-')
      ? rawTok.split('-').filter(Boolean)
      : [rawTok];

    for (const tok of subTokens) {
      // e.g. "3time1", "4times0", "14*0", "4×0", "3x1", "2bar0", "4thtime0"
      const fullGlued = tok.match(
        /^(\d+(?:st|nd|rd|th)?)(times?|baar|bar|बार|टाइम्स?|x|\*|×)(\d+)$/i
      );
      if (fullGlued) {
        out.push(fullGlued[1], fullGlued[2], fullGlued[3]);
        continue;
      }
      // e.g. "3time", "4times", "14time", "4*", "5x", "3baar", "4thtime"
      const leftGlued = tok.match(
        /^(\d+(?:st|nd|rd|th)?)(times?|baar|bar|बार|टाइम्स?|x|\*|×)$/i
      );
      if (leftGlued) {
        out.push(leftGlued[1], leftGlued[2]);
        continue;
      }
      // e.g. "time0", "times1", "*0", "×1"
      const rightGlued = tok.match(/^(times?|baar|bar|बार|टाइम्स?|\*|×)(\d+)$/i);
      if (rightGlued) {
        out.push(rightGlued[1], rightGlued[2]);
        continue;
      }
      out.push(tok);
    }
  }
  return out;
}

/**
 * Resolves a spoken repeat count token before "time(s) / * / bar / baar".
 * Handles single digits ("4"), ordinals ("4th", "fourth"), number words ("four", "char"),
 * and Android SpeechRecognition merging a preceding digit with the count:
 * e.g. "1 4 time zero" transcribed as "14 time zero" -> prefixDigits: "1", count: 4!
 */
function parseRepeatCountToken(
  token: string
): { prefixDigits: string; count: number } | null {
  const lower = token.toLowerCase();

  // Strip English ordinal suffixes on digits (e.g. "4th" -> "4", "3rd" -> "3", "14th" -> "14")
  const ordinalDigitMatch = lower.match(/^(\d+)(?:st|nd|rd|th)$/);
  const numericToken = ordinalDigitMatch ? ordinalDigitMatch[1] : token;

  if (/^\d+$/.test(numericToken)) {
    if (numericToken.length === 1) {
      const n = parseInt(numericToken, 10);
      return n >= 1 && n <= 9 ? { prefixDigits: '', count: n } : null;
    }
    // Multi-digit token before "time(s)" (e.g. "14 time zero" from "1 4 time zero", "23 time 1" from "2 3 time 1")
    const lastDigit = parseInt(numericToken[numericToken.length - 1], 10);
    if (lastDigit >= 2 && lastDigit <= 9) {
      return { prefixDigits: numericToken.slice(0, -1), count: lastDigit };
    }
    const asNum = parseInt(numericToken, 10);
    if (asNum >= 1 && asNum <= 12) {
      return { prefixDigits: '', count: asNum };
    }
    return null;
  }

  if (ORDINAL_REPEAT_WORDS[lower] !== undefined) {
    return { prefixDigits: '', count: ORDINAL_REPEAT_WORDS[lower] };
  }

  const wordNum = WORD_TO_NUMBER[lower];
  if (wordNum !== undefined && wordNum >= 1 && wordNum <= 12) {
    return { prefixDigits: '', count: wordNum };
  }

  return null;
}

/**
 * Resolves the target repeated character (and any trailing digits merged by STT, e.g. "0148" or "1482")
 * after "N time(s) ..." or "double/triple ...".
 */
function parseRepeatTargetToken(
  token: string
): { char: string; trailing: string } | null {
  const lower = token.toLowerCase();
  const mapped = SPOKEN_SINGLE_DIGIT[lower];
  if (mapped !== undefined) {
    return { char: mapped, trailing: '' };
  }
  // STT sometimes glues the repeated digit with the next digits, e.g. "1 4 time 0148" or "2 triple 1482"
  if (/^\d{2,}$/.test(token)) {
    return { char: token[0], trailing: token.slice(1) };
  }
  if (/^[A-Za-z]$/.test(token)) {
    return { char: token.toUpperCase(), trailing: '' };
  }
  return null;
}

/**
 * Extracts a spoken or typed SKU / EAN barcode string while strictly preserving
 * leading zeros, hyphens, and alphanumeric characters (never casts to Number).
 * Examples:
 * - "1 4 time zero" -> "10000"
 * - "1 4 time zero 148" -> "10000148"
 * - "14 time zero 148" -> "10000148"
 * - "1 doble zero doble zero 148" -> "10000148"
 * - "2 triple 1 482" -> "2111482"
 * - "2 3 time 1 482" -> "2111482"
 * - "2 time 0" -> "00", "3time 1" -> "111", "5 time 4" -> "44444", "6 time 8" -> "888888"
 */
export function parseVoiceSkuOrEan(transcript: string): ParsedVoiceSkuResult | null {
  const raw = normalizeDevanagariDigits(transcript.trim());
  if (!raw) return null;

  // Direct single-token SKU/EAN (skip shortcut if phrase contains any repeat multiplier!)
  if (
    !REPEAT_PHRASE_REGEX.test(raw) &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{2,}$/.test(raw) &&
    /\d/.test(raw)
  ) {
    return {
      code: raw,
      explicitSkuTrigger: /^(sku|ean)/i.test(raw),
    };
  }

  const rawTokens = expandGluedRepeatTokens(
    raw
      .replace(/[,.;:]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );

  if (rawTokens.length === 0) return null;

  let explicitSkuTrigger = false;
  let startIdx = 0;
  while (startIdx < rawTokens.length) {
    const lower = rawTokens[startIdx].toLowerCase();
    if (SKU_TRIGGER_WORDS.has(lower)) {
      if (lower === 'sku' || lower === 'ean' || lower === 'barcode' || lower === 'bar') {
        explicitSkuTrigger = true;
      }
      startIdx++;
      continue;
    }
    break;
  }

  const tokens = rawTokens.slice(startIdx);
  if (tokens.length === 0) return null;

  // If a single remaining alphanumeric token contains digits, preserve exact characters
  if (
    tokens.length === 1 &&
    !REPEAT_PHRASE_REGEX.test(tokens[0]) &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(tokens[0]) &&
    /\d/.test(tokens[0])
  ) {
    return { code: tokens[0], explicitSkuTrigger };
  }

  // Reconstruct digit/character sequence strictly as strings
  const parts: string[] = [];
  let matchedCodeTokens = 0;
  let usedRepeatMultiplier = false;

  for (let i = 0; i < tokens.length; i++) {
    const orig = tokens[i];
    const lower = orig.toLowerCase();

    // 1. Handle "N time(s) <digit>" / "N * <digit>" / "N bar <digit>" / "N x <digit>" multipliers
    //    e.g. "1 4 time zero 148" -> "10000148", "2 3 time 1 482" -> "2111482", "5 time 4" -> "44444"
    if (
      i + 2 < tokens.length &&
      REPEAT_CONNECTOR_WORDS.has(tokens[i + 1].toLowerCase())
    ) {
      const countInfo = parseRepeatCountToken(orig);
      const targetInfo = parseRepeatTargetToken(tokens[i + 2]);
      if (countInfo && targetInfo) {
        parts.push(
          countInfo.prefixDigits +
            targetInfo.char.repeat(countInfo.count) +
            targetInfo.trailing
        );
        matchedCodeTokens += 3;
        usedRepeatMultiplier = true;
        i += 2;
        continue;
      }
    }

    // 2. Handle "double/doble X" / "triple/tripple X" / "quadruple X" spoken multipliers
    //    e.g. "1 doble zero doble zero 148" -> "10000148", "2 triple 1 482" -> "2111482"
    const wordMult = WORD_MULTIPLIERS[lower];
    if (wordMult !== undefined && i + 1 < tokens.length) {
      const targetInfo = parseRepeatTargetToken(tokens[i + 1]);
      if (targetInfo) {
        parts.push(targetInfo.char.repeat(wordMult) + targetInfo.trailing);
        matchedCodeTokens += 2;
        usedRepeatMultiplier = true;
        i++;
        continue;
      }
    }

    if (SKU_HYPHEN_WORDS.has(lower) || orig === '-') {
      if (parts.length > 0 && parts[parts.length - 1] !== '-') {
        parts.push('-');
        matchedCodeTokens++;
      }
      continue;
    }

    // Raw digits chunk (e.g. "0012", "8901", "148") — preserve exact string including leading zeros
    if (/^\d+$/.test(orig)) {
      parts.push(orig);
      matchedCodeTokens++;
      continue;
    }

    // Alphanumeric chunk with digits (e.g. "1042A", "FMCG-1042")
    if (/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(orig) && /\d/.test(orig)) {
      parts.push(orig);
      matchedCodeTokens++;
      continue;
    }

    // Spoken single-digit word (English / Hinglish / Hindi)
    if (SPOKEN_SINGLE_DIGIT[lower] !== undefined) {
      parts.push(SPOKEN_SINGLE_DIGIT[lower]);
      matchedCodeTokens++;
      continue;
    }

    // Spoken two-digit English/Hinglish/Hindi number (e.g. "ten" -> "10", "twenty" -> "20")
    if (WORD_TO_NUMBER[lower] !== undefined) {
      parts.push(String(WORD_TO_NUMBER[lower]));
      matchedCodeTokens++;
      continue;
    }

    // Single letter or short uppercase code prefix when part of an SKU phrase
    if (/^[A-Za-z]$/.test(orig)) {
      parts.push(orig.toUpperCase());
      matchedCodeTokens++;
      continue;
    }
    if (explicitSkuTrigger && /^[A-Za-z]{2,6}$/.test(orig)) {
      parts.push(orig.toUpperCase());
      matchedCodeTokens++;
      continue;
    }
  }

  const candidate = parts.join('').replace(/^-+|-+$/g, '');
  if (!candidate || !/\d/.test(candidate)) {
    return null;
  }

  // Require at least 3 chars normally, or 2 chars when explicit SKU/EAN trigger or repeat multiplier (e.g. "2 time 0" -> "00")
  const minLen = explicitSkuTrigger || usedRepeatMultiplier ? 2 : 3;
  if (candidate.length < minLen) return null;
  if (matchedCodeTokens < Math.ceil(tokens.length * 0.6)) return null;

  return {
    code: candidate,
    explicitSkuTrigger: explicitSkuTrigger || usedRepeatMultiplier,
  };
}

