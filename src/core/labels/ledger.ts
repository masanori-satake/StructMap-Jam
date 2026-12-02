import { labelForIndex, MAX_LABEL_INDEX } from './labelSequence';
import { LabelLedger, LabelPin, PinOwner } from './types';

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
 * sequence is exhausted (nextLabelIndex beyond MAX_LABEL_INDEX).
 */
export function addPin(ledger: LabelLedger, input: AddPinInput, now: Date = new Date()): LabelPin {
  if (ledger.nextLabelIndex > MAX_LABEL_INDEX) {
    throw new RangeError(`Label sequence exhausted: nextLabelIndex ${ledger.nextLabelIndex}`);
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
 * The retired label is never reissued within the same ledger.
 * Returns false when no active pin has the label.
 */
export function retirePin(ledger: LabelLedger, label: string, now: Date = new Date()): boolean {
  const index = ledger.pins.findIndex((pin) => pin.label === label);
  if (index < 0) {
    return false;
  }
  ledger.pins.splice(index, 1);
  ledger.retired.push({ label, reason: 'anchor-gone', retiredAt: now.toISOString() });
  return true;
}
