/**
 * Loading/Unloading Container ID Extractor & Multiline Merger
 *
 * Rules:
 * 1. Extract ONLY container IDs starting with GP, GM, CB, or TMP.
 * 2. Automatically merge multiline wrapped Container IDs across ALL 4 prefixes (GP, GM, CB, TMP)
 *    without inserting spaces:
 *    - "GM26-BL-BC-\nD1231" -> "GM26-BL-BC-D1231"
 *    - "TMP-2167279552-CF-C\nV-220109-1" -> "TMP-2167279552-CF-CV-220109-1"
 *    - "TMP-2145833795-FMCG-X-12100\n5-2" -> "TMP-2145833795-FMCG-X-121005-2"
 * 3. Strictly exclude person names ("BHAGYADHAR SAHOO", "AMITABH SAHU A |"),
 *    warehouse/bin locations ("Z-15-A-13", "M-01-A-1"), IFC lines ("IFC-PRN_123456"),
 *    headers, dates, and unrelated text.
 * 4. Remove spaces & line breaks inside IDs while preserving all original characters,
 *    hyphens, and suffixes.
 * 5. Deduplicate across all captured images while maintaining first-detected order.
 * 6. Flag uncertain/truncated fragments for manual review instead of silently emitting broken IDs.
 */

export interface FlaggedContainerItem {
  raw: string;
  reason: string;
}

export interface ContainerExtractionResult {
  ids: string[];
  flagged: FlaggedContainerItem[];
}

const CONTAINER_START_REGEX = /^(GP|GM|CB|TMP)(?:[-_A-Z0-9])/i;
const NEW_CONTAINER_LINE_REGEX = /^(GP|GM|CB|TMP)(?:[-_]?[A-Z0-9-]*\d|[-_][A-Z0-9]{2,})/i;
const COMPLETE_TMP_REGEX = /^TMP-\d{6,}-[A-Z0-9]{2,}-[A-Z0-9]{1,4}-\d{5,}-\d{1,2}$/;
const IFC_LINE_REGEX = /^\s*IFC\b/i;
const IFC_TOKEN_REGEX = /\bIFC[-_A-Z0-9]*\b/i;
const BIN_LOCATION_REGEX = /^[A-Z2]\d?\s*[-–—_./]?\s*\d{1,2}\s*[-–—_./]\s*[A-Z]\s*[-–—_./]?\s*\d{1,3}$/i;
const DATE_TIME_REGEX =
  /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?|\d{1,4}[/.]\d{1,2}(?:[/.]\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4})$/i;
const STATUS_BAR_TOKEN_REGEX =
  /^(?:2G|3G|4G|4G\+|5G|5G\+|H\+|LTE|VOLTE|VO\s*LTE|VOWIFI|WIFI|NR|EDGE|GPRS|SIM[12]?|BAT|BATTERY|\d{1,3}%|\d+(?:\.\d+)?\s*[KM]B\/S)$/i;
const NOISE_HEADER_REGEX =
  /^(QTY|PCS|WEIGHT|WT|KG|DATE|TIME|NAME|DRIVER|VEHICLE|SEAL|GATE|DOCK|ZONE|BAY|RACK|BIN|LOCATION|STATUS|PAGE|TOTAL|SL|SR|NO|MANIFEST|PICKER|LOADER|CHECKED|CONTAINER|CONTAINER\s*ID|CONTAINERS|LOADING|UNLOADING|UNSCANNED|DISPATCH|SHIPMENT|SUMMARY|HANDHELD|SCAN|REPORT|UID|JID|BATTERY|WIFI|VOLTE|LTE|5G|4G)\b/i;

/**
 * Fixes obvious OCR typos on container ID prefixes and interior separators/glyphs:
 * - 1MP, IMP, 7MP, TNP, TMF, |MP, !MP, lMP -> TMP (e.g. 1MP-2145833795... -> TMP-2145833795...)
 * - 6P, QP -> GP (e.g. 6P-1042 -> GP-1042)
 * - 6M, QM -> GM (e.g. 6M26-BL-BC-D1231 -> GM26-BL-BC-D1231)
 * - C8, 0B -> CB (e.g. C8-9988 -> CB-9988)
 * - Inside container IDs: ¢/© -> C, interior dots/middle-dots between alphanumerics -> "-"
 * Only applies when immediately followed by "-", "_", or a digit so normal text/numbers are never altered.
 */
export function normalizeContainerPrefixTypos(text: string): string {
  const fixedPrefixes = text
    .replace(/[–—]/g, '-')
    .replace(/(^|[\s,;|()[\]{}:•])(?:[1I7l|!]MP|T[NM][PF])(?=[-_.]|\d)/gi, '$1TMP')
    .replace(/(^|[\s,;|()[\]{}:•])(?:6P|QP)(?=[-_.]|\d)/gi, '$1GP')
    .replace(/(^|[\s,;|()[\]{}:•])(?:6M|QM)(?=[-_.]|\d)/gi, '$1GM')
    .replace(/(^|[\s,;|()[\]{}:•])(?:C8|0B)(?=[-_.]|\d)/gi, '$1CB');

  // Fix interior OCR artifacts ONLY inside tokens that already begin with GP/GM/CB/TMP
  return fixedPrefixes.replace(
    /(^|[\s,;|()[\]{}:•])((?:GP|GM|CB|TMP)[-_A-Z0-9.·¢©]+)/gi,
    (_m, lead: string, tok: string) => {
      const repaired = tok
        .replace(/[¢©]/g, 'C')
        .replace(/([A-Za-z0-9])[.·]+(?=[A-Za-z0-9])/g, '$1-');
      return `${lead}${repaired}`;
    }
  );
}

/**
 * Strips common OCR edge border noise (pipes, box drawing chars, quotes, brackets) from a line.
 */
function stripEdgeNoise(line: string): string {
  return normalizeContainerPrefixTypos(line)
    .replace(/^[\s|¦[\](){}<>.,;:'"`~*•!]+/, '')
    .replace(/[\s|¦[\](){}<>.,;:'"`~*•!]+$/, '')
    .trim();
}

/**
 * Returns true if the line looks like phone status bar clutter (clock, battery %, signal icons).
 */
function looksLikeStatusBarNoise(line: string): boolean {
  const cleaned = stripEdgeNoise(line);
  if (!cleaned) return true;
  if (STATUS_BAR_TOKEN_REGEX.test(cleaned)) return true;
  if (DATE_TIME_REGEX.test(cleaned)) return true;

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (
    parts.length >= 2 &&
    parts.every((p) => STATUS_BAR_TOKEN_REGEX.test(p) || DATE_TIME_REGEX.test(p))
  ) {
    return true;
  }

  return false;
}

/**
 * Returns true if the line looks like a person name or prose (e.g., "BHAGYADHAR SAHOO", "AMITABH SAHU A |").
 */
function looksLikePersonNameOrProse(line: string): boolean {
  const cleaned = stripEdgeNoise(line);
  if (!cleaned) return true;
  if (NOISE_HEADER_REGEX.test(cleaned)) return true;
  if (looksLikeStatusBarNoise(cleaned)) return true;

  // Contains two or more alphabetic words separated by spaces and no digits -> person name / prose
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && !/\d/.test(cleaned)) {
    return true;
  }

  // Multiple long alphabetic words even if a stray single digit/symbol appears (e.g., "AMITABH SAHU A")
  const alphaWords = words.filter((w) => /^[A-Za-z]{2,}$/.test(w));
  if (alphaWords.length >= 2) {
    return true;
  }

  // Pure alphabetic single word (e.g., "SAHOO", "KUMAR", "NAME")
  if (/^[A-Za-z]+$/.test(cleaned)) {
    return true;
  }

  return false;
}

/**
 * Checks whether `nextLine` is a genuine wrapped continuation of an active Container ID
 * on the preceding line (works for GP, GM, CB, and TMP).
 */
function isContainerContinuationLine(activeIdSoFar: string, nextRawLine: string): boolean {
  const trimmed = stripEdgeNoise(nextRawLine);
  if (!trimmed) return false;

  // Never merge IFC lines, person names, headers, status bar text, or bin/zone locations
  if (IFC_LINE_REGEX.test(trimmed)) return false;
  if (looksLikePersonNameOrProse(trimmed)) return false;

  const compact = trimmed.replace(/\s+/g, '').toUpperCase();
  if (!compact || compact.length > 28) return false;

  // Never merge status bar tokens (e.g. "5G", "4G", "84%")
  if (STATUS_BAR_TOKEN_REGEX.test(compact)) return false;

  // Never merge a brand-new container ID into the previous one (including typo-normalized prefixes)
  if (NEW_CONTAINER_LINE_REGEX.test(compact)) return false;

  // Never merge a bin/zone location (e.g. Z-15-A-13, A-02-G-2, M-01-A-1)
  if (BIN_LOCATION_REGEX.test(trimmed) || BIN_LOCATION_REGEX.test(compact)) return false;

  // Never merge a date/time
  if (DATE_TIME_REGEX.test(compact)) return false;

  // Must only consist of valid container ID characters (letters, digits, hyphens, underscores)
  if (!/^[-_]?[A-Z0-9]{1,14}([-_][A-Z0-9]{1,14})*$/.test(compact)) {
    return false;
  }

  // Must contain at least one digit (covers "D1231", "V-220109-1", "5-2", "05-2", "BC-D1231", "121005-2")
  if (!/\d/.test(compact)) {
    return false;
  }

  // If the previous line explicitly ended with a trailing hyphen/underscore (e.g. "GM26-BL-BC-"),
  // accept any valid alphanumeric+digit tail (e.g. "D1231", "220109-1")
  if (/[-_]$/.test(activeIdSoFar)) {
    return true;
  }

  // For TMP IDs that split mid-segment (e.g. "TMP-2167279564-CF-C" + "V-220109-4"
  // or "TMP-2145833795-FMCG-X-12100" + "5-2"), accept continuation segments with digits/hyphens
  if (activeIdSoFar.startsWith('TMP')) {
    // If TMP already looks fully complete (ends with -NNNNNN-N), do not absorb a stray bare number below it
    if (COMPLETE_TMP_REGEX.test(activeIdSoFar) && /^\d+$/.test(compact)) {
      return false;
    }
    return true;
  }

  // For GP / GM / CB that split mid-segment (without trailing hyphen), require either:
  // - next fragment starts with a hyphen/underscore (e.g. "-D1231"), OR
  // - next fragment is a short suffix with digits/hyphens (e.g. "1231", "2-1", "C-1231") and activeId is not already long & complete
  if (/^[-_]/.test(compact)) {
    return true;
  }

  if (compact.length <= 12 && /^[A-Z0-9]{1,6}(-[A-Z0-9]{1,8})*$/.test(compact)) {
    // Avoid accidentally merging an unrelated 8-14 digit EAN barcode into a complete GP/GM/CB ID
    if (/^\d{8,}$/.test(compact)) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Cleans an extracted container token without altering meaningful characters, hyphens, or suffixes.
 */
function cleanContainerToken(token: string): string {
  return normalizeContainerPrefixTypos(token)
    .toUpperCase()
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '')
    .replace(/^[^A-Z0-9]+/, '')
    .replace(/[^A-Z0-9-_]+$/, '');
}

/**
 * Evaluates whether a candidate token is a complete valid container ID or should be flagged.
 */
function evaluateContainerCandidate(
  token: string
): { status: 'valid'; id: string } | { status: 'flagged'; reason: string } | { status: 'ignore' } {
  if (!token) return { status: 'ignore' };
  if (IFC_TOKEN_REGEX.test(token)) return { status: 'ignore' };
  if (BIN_LOCATION_REGEX.test(token)) return { status: 'ignore' };
  if (!/^(GP|GM|CB|TMP)/i.test(token)) return { status: 'ignore' };

  // Trailing hyphen/underscore means a line wrap wasn't captured or label was cut off
  if (/[-_]$/.test(token)) {
    return {
      status: 'flagged',
      reason: 'Ends with a hyphen — label may be cut off or missing the next line.',
    };
  }

  // Strip any remaining non-alphanumeric trailing artifact after checking trailing hyphen
  const clean = token.replace(/[^A-Z0-9]+$/, '');

  // Contains unexpected/corrupted OCR symbols inside the ID
  if (/[^A-Z0-9-_]/.test(clean)) {
    return {
      status: 'flagged',
      reason: 'Contains unclear OCR characters — verify before generating QR.',
    };
  }

  // Must contain digits
  if (!/\d/.test(clean)) {
    return { status: 'ignore' };
  }

  if (clean.startsWith('TMP')) {
    // Full TMP IDs are typically >= 10 chars (e.g. TMP-2167279564-CF-CV-220109-4 or TMP123456)
    if (clean.length < 7) {
      return {
        status: 'flagged',
        reason: 'TMP container ID appears truncated — verify full suffix.',
      };
    }
    // Check if TMP ends abruptly right after a single letter segment (e.g. "TMP-2167279552-CF-C" without its wrap tail)
    if (/^TMP-\d+-[A-Z0-9]+-[A-Z]$/.test(clean)) {
      return {
        status: 'flagged',
        reason: 'TMP container ID appears cut off mid-segment — check wrapped next line.',
      };
    }
    return { status: 'valid', id: clean };
  }

  // GP, GM, CB container IDs
  if (clean.length < 5) {
    return {
      status: 'flagged',
      reason: 'Container ID appears too short — verify before generating QR.',
    };
  }

  if (/^(GP|GM|CB)[-_]?[A-Z0-9][A-Z0-9-_]{2,}$/.test(clean)) {
    return { status: 'valid', id: clean };
  }

  return {
    status: 'flagged',
    reason: 'Unusual container ID format — review before generating QR.',
  };
}

/**
 * Extracts, merges multiline wraps, cleans, and deduplicates Container IDs from OCR text blocks.
 * Returns both high-confidence deduplicated `ids` and any uncertain `flagged` items for review.
 */
export function extractContainerIdsDetailed(rawTexts: string[]): ContainerExtractionResult {
  const seenIds = new Set<string>();
  const seenFlagged = new Set<string>();
  const ids: string[] = [];
  const flagged: FlaggedContainerItem[] = [];

  for (const text of rawTexts) {
    if (!text) continue;

    const rawLines = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    // Step 1: Merge wrapped multiline container IDs (GP, GM, CB, TMP) into continuous lines
    const mergedLines: string[] = [];
    for (let i = 0; i < rawLines.length; i++) {
      let current = stripEdgeNoise(rawLines[i]);
      if (!current) continue;
      if (looksLikeStatusBarNoise(current)) continue;

      // Check if current line ends with a GP / GM / CB / TMP token (possibly ending in "-")
      const tailMatch = current.match(/(?:^|[\s,;|()[\]{}:])((?:GP|GM|CB|TMP)[-_A-Z0-9]+)\s*$/i);
      if (tailMatch) {
        let activeCandidate = tailMatch[1].toUpperCase();
        let merges = 0;
        while (i + 1 < rawLines.length && merges < 2) {
          const nextLine = rawLines[i + 1];
          if (isContainerContinuationLine(activeCandidate, nextLine)) {
            const continuation = stripEdgeNoise(nextLine).replace(/\s+/g, '').toUpperCase();
            current = current.replace(/\s+$/, '') + continuation;
            activeCandidate += continuation;
            i++;
            merges++;
          } else {
            break;
          }
        }
      }

      mergedLines.push(current);
    }

    // Step 2: Tokenize merged lines and validate / clean / deduplicate
    for (const line of mergedLines) {
      if (IFC_LINE_REGEX.test(line)) continue;
      if (looksLikeStatusBarNoise(line)) continue;
      if (BIN_LOCATION_REGEX.test(line.replace(/\s+/g, ''))) continue;

      const tokens = line.split(/[\s,;|()[\]{}:]+/).filter(Boolean);

      for (let t = 0; t < tokens.length; t++) {
        const rawTok = tokens[t];
        if (!CONTAINER_START_REGEX.test(rawTok)) continue;

        let candidate = cleanContainerToken(rawTok);

        // Handle inline space split within the same OCR line (e.g. "GM26-BL-BC- D1231" or "TMP-2145833795-FMCG-X-12100 5-2")
        while (t + 1 < tokens.length) {
          const nextTok = tokens[t + 1];
          if (
            !CONTAINER_START_REGEX.test(nextTok) &&
            isContainerContinuationLine(candidate, nextTok)
          ) {
            candidate = cleanContainerToken(candidate + nextTok);
            t++;
          } else {
            break;
          }
        }

        const evaluated = evaluateContainerCandidate(candidate);
        if (evaluated.status === 'valid') {
          if (!seenIds.has(evaluated.id)) {
            seenIds.add(evaluated.id);
            ids.push(evaluated.id);
          }
        } else if (evaluated.status === 'flagged') {
          if (!seenFlagged.has(candidate) && !seenIds.has(candidate)) {
            seenFlagged.add(candidate);
            flagged.push({ raw: candidate, reason: evaluated.reason });
          }
        }
      }
    }
  }

  return { ids, flagged };
}

/**
 * Convenience wrapper returning only the clean deduplicated Container ID strings.
 */
export function extractContainerIds(rawTexts: string[]): string[] {
  return extractContainerIdsDetailed(rawTexts).ids;
}
