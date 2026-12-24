const OUTER_TRIM_RE = /^[\s[\]()~≈]+|[\s[\]()~≈]+$/g;
const RANGE_SEPARATOR_RE = /\s*(?:[-–—]|\bto\b)\s*/i;
const HMS_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/;
const MS_RE = /^(\d+):([0-5]\d)$/;
const LEADING_BRACKET_TS_RE = /^\s*\[([^\]]+)\]\s*(.*)$/;

/**
 * Parse a timestamp string such as "01:37", "[1:02:03]", "(~01:15 - 01:45)",
 * or "01:15 to 01:45" into non-negative integer seconds (start time for ranges).
 * Returns null if the input is empty or invalid.
 */
export function parseTimestampToSeconds(raw?: string | null): number | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(OUTER_TRIM_RE, '');
  if (!cleaned) return null;

  const firstPart = cleaned.split(RANGE_SEPARATOR_RE)[0]?.replace(OUTER_TRIM_RE, '') ?? '';
  if (!firstPart) return null;

  const hmsMatch = HMS_RE.exec(firstPart);
  if (hmsMatch) {
    const hours = Number(hmsMatch[1]);
    const minutes = Number(hmsMatch[2]);
    const seconds = Number(hmsMatch[3]);
    return hours * 3600 + minutes * 60 + seconds;
  }

  const msMatch = MS_RE.exec(firstPart);
  if (msMatch) {
    const minutes = Number(msMatch[1]);
    const seconds = Number(msMatch[2]);
    return minutes * 60 + seconds;
  }

  return null;
}

/**
 * Split a leading bracketed timestamp from strings formatted like
 * "[01:37] Title: Details" or "[01:15-01:45] Title: Details".
 */
export function splitLeadingTimestamp(
  text: string,
): { timestamp: string; seconds: number; rest: string } | null {
  if (typeof text !== 'string') return null;
  const match = LEADING_BRACKET_TS_RE.exec(text);
  if (!match) return null;

  const timestamp = match[1].trim();
  const seconds = parseTimestampToSeconds(timestamp);
  if (seconds === null) return null;

  return {
    timestamp,
    seconds,
    rest: match[2],
  };
}
