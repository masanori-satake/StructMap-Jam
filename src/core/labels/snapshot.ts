import { StructNode, StructTree } from '../model';
import { resolvePinsLenient } from './anchor';
import { LabelLedger, LabelPin } from './types';

/**
 * Metadata written at the top of a snapshot so the agent can judge
 * which file the tree belongs to and how fresh it is.
 */
export interface SnapshotMeta {
  /** Workspace-relative path of the target file. */
  file: string;
  /** ISO 8601 timestamp of when the snapshot was generated. */
  generatedAt: string;
  /** ISO 8601 timestamp of the target file's last modification, when known. */
  sourceModifiedAt?: string;
}

/**
 * Formats a node's label the same way TreeRenderer does with types
 * shown: the snapshot uses one canonical form (types on, root shown,
 * unicode branches) regardless of the user's current view settings,
 * so the agent always reads the same shape.
 */
function formatSnapshotLabel(node: StructNode): string {
  if (node.isRange) {
    return node.name;
  }
  if (node.nodeType === 'array' || node.nodeType === 'object') {
    return `${node.name} : ${node.nodeType}`;
  }
  if (node.nodeType === 'value') {
    return node.valueType ? `${node.name} : ${node.valueType}` : node.name;
  }
  return node.name;
}

function pinSuffix(pin: LabelPin): string {
  return ` (pin: ${pin.owner}, ${pin.status})`;
}

/**
 * Escapes a free-text value (node name, pin note, file path,
 * timestamp from a ledger) for inclusion in a single snapshot
 * line. The snapshot is a line-structured document: a value that
 * contains a newline could otherwise break out of its own line
 * and forge tree lines, pin entries, or whole sections for the
 * agent reading the file. CR/LF therefore render as the literal
 * two-character sequences `\r` / `\n`, and the remaining C0
 * control characters (tab excepted) are dropped. Values without
 * such characters — every ordinary name and note — render
 * byte-for-byte as before.
 */
function escapeSnapshotText(text: string): string {
  return text
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    // eslint-disable-next-line no-control-regex -- stripping C0 controls is the point here
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function renderChildren(
  children: StructNode[],
  indentPrefix: string,
  pinByNode: Map<StructNode, LabelPin>,
  lines: string[]
): void {
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const isLast = i === children.length - 1;
    const connector = isLast ? '└─ ' : '├─ ';
    const childIndent = indentPrefix + (isLast ? '   ' : '│  ');

    const pin = pinByNode.get(child);
    let line = indentPrefix + connector;
    if (pin) {
      line += `[${pin.label}] `;
    }
    line += escapeSnapshotText(formatSnapshotLabel(child));
    if (pin) {
      line += pinSuffix(pin);
    }
    lines.push(line);

    if (pin && pin.note) {
      lines.push(`${childIndent}note: ${escapeSnapshotText(pin.note)}`);
    }

    if (child.children && child.children.length > 0) {
      renderChildren(child.children, childIndent, pinByNode, lines);
    }
  }
}

/**
 * Renders the snapshot text (Markdown) for one target file: header
 * metadata, the tree with pin labels annotated in the same layout
 * TreeRenderer produces, a Pins section listing every active pin
 * with its full anchor path (so the agent can build ops from it),
 * and the retired labels.
 *
 * The ledger may be undefined (no pins yet): the tree is still
 * rendered, with empty Pins / Retired sections.
 */
export function renderSnapshot(
  tree: StructTree,
  ledger: LabelLedger | undefined,
  meta: SnapshotMeta
): string {
  const lines: string[] = [];
  lines.push('# StructMap snapshot');
  lines.push('');
  lines.push(`- File: ${escapeSnapshotText(meta.file)}`);
  lines.push(`- Format: ${tree.sourceFormat}`);
  lines.push(`- Generated: ${meta.generatedAt}`);
  if (meta.sourceModifiedAt) {
    lines.push(`- Source modified: ${meta.sourceModifiedAt}`);
  }
  lines.push('');
  lines.push('## Tree');
  lines.push('');

  const pinByNode = new Map<StructNode, LabelPin>();
  // Resolution is lenient, exactly as in the tree view: a pin whose
  // node was re-parented is shown on the node it followed to. The
  // resolutions are kept for the Pins section below, which reports
  // each followed pin at its current path (the ledger keeps the
  // pin's original anchor; see LedgerStore.getNodePins).
  const resolutions = ledger ? resolvePinsLenient(ledger, tree.root) : undefined;
  if (ledger && resolutions) {
    const pinByLabel = new Map(ledger.pins.map((pin) => [pin.label, pin]));
    for (const [label, resolution] of resolutions) {
      const pin = pinByLabel.get(label);
      if (pin) {
        pinByNode.set(resolution.node, pin);
      }
    }
  }

  const rootPin = pinByNode.get(tree.root);
  let rootLine = rootPin ? `[${rootPin.label}] ` : '';
  rootLine += escapeSnapshotText(formatSnapshotLabel(tree.root));
  if (rootPin) {
    rootLine += pinSuffix(rootPin);
  }
  // The tree is a preformatted diagram: without a fence, a Markdown
  // preview collapses its line breaks and the shape is lost. The
  // fence is also a hard boundary for the values escaped into the
  // tree lines — a node name cannot break out of the block. The
  // fence length is chosen from the content: one more backtick
  // than the longest backtick run inside the tree, so a node name
  // that itself contains backtick runs (a heading about code
  // fences, say) can never close the block early.
  const treeLines: string[] = [rootLine];
  if (tree.root.children && tree.root.children.length > 0) {
    renderChildren(tree.root.children, '', pinByNode, treeLines);
  }
  let longestRun = 0;
  for (const treeLine of treeLines) {
    for (const run of treeLine.match(/`+/g) ?? []) {
      longestRun = Math.max(longestRun, run.length);
    }
  }
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  lines.push(fence);
  lines.push(...treeLines);
  lines.push(fence);

  lines.push('');
  lines.push('## Pins');
  lines.push('');
  const pins = ledger ? ledger.pins : [];
  if (pins.length === 0) {
    lines.push('(none)');
  } else {
    for (const pin of pins) {
      const resolution = resolutions?.get(pin.label);
      // A followed pin is reported at the node's current path, so
      // the agent always works with paths that exist in the tree
      // above; the ledger's stored anchor stays where the pin was
      // placed and is not shown here.
      const shownPath =
        resolution && resolution.reanchored
          ? [pin.path[0], ...resolution.pathTail]
          : pin.path;
      const shownOccurrence =
        resolution && resolution.reanchored ? resolution.occurrence : pin.occurrence;
      let entry =
        `- ${pin.label}: path=${JSON.stringify(shownPath)}, ` +
        `occurrence=${shownOccurrence}, owner=${pin.owner}, status=${pin.status}`;
      if (!resolution) {
        entry += ' (anchor not found in the current tree)';
      } else if (resolution.reanchored) {
        entry += ' (node moved from the pin\'s original anchor; current path shown)';
      }
      lines.push(entry);
      if (pin.note) {
        lines.push(`  note: ${escapeSnapshotText(pin.note)}`);
      }
    }
  }

  lines.push('');
  lines.push('## Retired labels');
  lines.push('');
  const retired = ledger ? ledger.retired : [];
  if (retired.length === 0) {
    lines.push('(none)');
  } else {
    for (const entry of retired) {
      lines.push(`- ${entry.label}: ${entry.reason} (${escapeSnapshotText(entry.retiredAt)})`);
    }
  }

  return lines.join('\n') + '\n';
}
