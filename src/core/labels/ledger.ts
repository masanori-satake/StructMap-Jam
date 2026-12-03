import { labelForIndex, MAX_LABEL_INDEX } from './labelSequence';
import { LabelLedger, LabelPin, MAX_LEDGER_PINS, MAX_LEDGER_RETIRED, PinOwner } from './types';

/**
 * Creates an empty ledger for the given file.
 */
export function createLedger(file: string, format: string): LabelLedger {
  return {
    version: 1,
    file,
    format,
    nextLabelIndex: 0,
    pins: [],
    retired: []
  };
}

/**
 * Finds an active pin by label, or undefined when there is none.
 */
export function findPin(ledger: LabelLedger, label: string): LabelPin | undefined {
  return ledger.pins.find((pin) => pin.label === label);
}

/**
 * Input for adding a pin. The label and timestamps are assigned by
 * the ledger.
 */
export interface AddPinInput {
  /** Anchor path (see LabelPin.path). */
  path: string[];
  /** Occurrence index among nodes sharing the same anchor path. */
  occurrence: number;
  /** Who places the pin. */
  owner: PinOwner;
  /** Optional free-form note. */
  note?: string;
}

/**
 * Adds a pin to the ledger, issuing the next label from the sequence.
 * Issuance is monotonic: a label is never reissued within the same
 * ledger, even after its pin is removed or retired.
 * Throws RangeError without modifying the ledger when the label
 * sequence is exhausted (nextLabelIndex beyond MAX_LABEL_INDEX) or
 * the ledger already holds MAX_LEDGER_PINS pins: a ledger the
 * extension writes must always pass the parser's own bounds on
 * reload, so the write side enforces the same caps the read side
 * checks.
 */
export function addPin(ledger: LabelLedger, input: AddPinInput, now: Date = new Date()): LabelPin {
  if (ledger.nextLabelIndex > MAX_LABEL_INDEX) {
    throw new RangeError(`Label sequence exhausted: nextLabelIndex ${ledger.nextLabelIndex}`);
  }
  if (ledger.pins.length >= MAX_LEDGER_PINS) {
    throw new RangeError(`Ledger pin limit reached: ${MAX_LEDGER_PINS} pins`);
  }
  const timestamp = now.toISOString();
  const pin: LabelPin = {
    label: labelForIndex(ledger.nextLabelIndex),
    path: [...input.path],
    occurrence: input.occurrence,
    owner: input.owner,
    status: 'open',
    createdAt: timestamp,
    updatedAt: timestamp
  };
  if (input.note !== undefined) {
    pin.note = input.note;
  }
  ledger.nextLabelIndex += 1;
  ledger.pins.push(pin);
  return pin;
}

/**
 * Removes an active pin by label. Returns true when a pin was removed.
 * This is a plain ledger operation; ownership rules (who may remove
 * whose pin) are enforced by the callers, not here.
 */
export function removePin(ledger: LabelLedger, label: string): boolean {
  const index = ledger.pins.findIndex((pin) => pin.label === label);
  if (index < 0) {
    return false;
  }
  ledger.pins.splice(index, 1);
  return true;
}

/**
 * Marks a pin as resolved-declared (the agent's "handled" declaration).
 * This is a state change only; the pin stays in the ledger.
 * Returns false when no active pin has the label.
 */
export function declareResolved(
  ledger: LabelLedger,
  label: string,
  now: Date = new Date()
): boolean {
  const pin = findPin(ledger, label);
  if (!pin) {
    return false;
  }
  pin.status = 'resolvedDeclared';
  pin.updatedAt = now.toISOString();
  return true;
}

/**
 * Moves an active pin to the retired records with reason 'anchor-gone'.
 * The retired label is never reissued within the same ledger:
 * issuance depends only on the monotonic nextLabelIndex, never on
 * the retired records.
 * When the retired records exceed MAX_LEDGER_RETIRED, the oldest
 * ones are pruned. Pruning cannot cause a label to be reissued
 * (issuance never consults the retired records, and every issued
 * index stays below nextLabelIndex, so the parser's consistency
 * checks still hold), and it keeps the ledger within the bound the
 * parser enforces, so a saved ledger always reloads.
 * Returns false when no active pin has the label.
 */
export function retirePin(ledger: LabelLedger, label: string, now: Date = new Date()): boolean {
  const index = ledger.pins.findIndex((pin) => pin.label === label);
  if (index < 0) {
    return false;
  }
  ledger.pins.splice(index, 1);
  ledger.retired.push({ label, reason: 'anchor-gone', retiredAt: now.toISOString() });
  if (ledger.retired.length > MAX_LEDGER_RETIRED) {
    ledger.retired.splice(0, ledger.retired.length - MAX_LEDGER_RETIRED);
  }
  return true;
}
