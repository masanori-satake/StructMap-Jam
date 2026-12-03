import { indexForLabel, isValidLabel, MAX_LABEL_INDEX } from './labelSequence';
import {
  LabelLedger,
  LabelPin,
  MAX_ANCHOR_PATH_SEGMENTS,
  MAX_LEDGER_PINS,
  MAX_LEDGER_RETIRED,
  MAX_NOTE_LENGTH,
  RetiredLabel
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Drops a leading U+FEFF byte order mark, if present. The extension
 * writes ledgers without one, but a ledger that was hand-edited and
 * saved by a Windows editor can gain one, and JSON.parse rejects
 * it; the mark carries no meaning for JSON, so it is removed
 * before parsing.
 */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function parsePin(value: unknown): LabelPin | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (!isValidLabel(value.label)) {
    return undefined;
  }
  if (!isStringArray(value.path) || value.path.length === 0) {
    return undefined;
  }
  if (value.path.length > MAX_ANCHOR_PATH_SEGMENTS) {
    return undefined;
  }
  if (!isNonNegativeInteger(value.occurrence)) {
    return undefined;
  }
  if (value.owner !== 'human' && value.owner !== 'agent') {
    return undefined;
  }
  if (value.status !== 'open' && value.status !== 'resolvedDeclared') {
    return undefined;
  }
  if (
    value.note !== undefined &&
    (typeof value.note !== 'string' || value.note.length > MAX_NOTE_LENGTH)
  ) {
    return undefined;
  }
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') {
    return undefined;
  }
  const pin: LabelPin = {
    label: value.label,
    path: [...value.path],
    occurrence: value.occurrence,
    owner: value.owner,
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt
  };
  if (value.note !== undefined) {
    pin.note = value.note;
  }
  return pin;
}

function parseRetired(value: unknown): RetiredLabel | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (!isValidLabel(value.label)) {
    return undefined;
  }
  if (value.reason !== 'anchor-gone') {
    return undefined;
  }
  if (typeof value.retiredAt !== 'string') {
    return undefined;
  }
  return { label: value.label, reason: 'anchor-gone', retiredAt: value.retiredAt };
}

/**
 * Parses ledger JSON text into a LabelLedger.
 *
 * Returns undefined for any malformed or inconsistent content instead
 * of throwing, so callers can fall back to the no-ledger behaviour.
 * Inconsistencies that would break the label discipline are rejected
 * as well: duplicate labels across pins and retired records, a
 * nextLabelIndex that would reissue an already-issued label, and a
 * nextLabelIndex beyond MAX_LABEL_INDEX (where the counter increment
 * would silently stall).
 */
export function parseLedger(text: string): LabelLedger | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(text));
  } catch {
    return undefined;
  }
  if (!isRecord(raw)) {
    return undefined;
  }
  if (raw.version !== 1) {
    return undefined;
  }
  if (typeof raw.file !== 'string' || raw.file.length === 0) {
    return undefined;
  }
  if (typeof raw.format !== 'string' || raw.format.length === 0) {
    return undefined;
  }
  if (!isNonNegativeInteger(raw.nextLabelIndex) || raw.nextLabelIndex > MAX_LABEL_INDEX) {
    return undefined;
  }
  if (!Array.isArray(raw.pins) || !Array.isArray(raw.retired)) {
    return undefined;
  }
  if (raw.pins.length > MAX_LEDGER_PINS || raw.retired.length > MAX_LEDGER_RETIRED) {
    return undefined;
  }

  const pins: LabelPin[] = [];
  for (const item of raw.pins) {
    const pin = parsePin(item);
    if (!pin) {
      return undefined;
    }
    pins.push(pin);
  }
  const retired: RetiredLabel[] = [];
  for (const item of raw.retired) {
    const entry = parseRetired(item);
    if (!entry) {
      return undefined;
    }
    retired.push(entry);
  }

  const labels = [...pins.map((pin) => pin.label), ...retired.map((entry) => entry.label)];
  if (new Set(labels).size !== labels.length) {
    return undefined;
  }
  const maxIssuedIndex = labels.reduce((max, label) => Math.max(max, indexForLabel(label)), -1);
  if (raw.nextLabelIndex <= maxIssuedIndex) {
    return undefined;
  }

  return {
    version: 1,
    file: raw.file,
    format: raw.format,
    nextLabelIndex: raw.nextLabelIndex,
    pins,
    retired
  };
}

/**
 * Serializes a ledger to its JSON text form (2-space indent, trailing
 * newline).
 */
export function serializeLedger(ledger: LabelLedger): string {
  return JSON.stringify(ledger, null, 2) + '\n';
}
