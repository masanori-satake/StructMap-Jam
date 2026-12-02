import * as vscode from 'vscode';
import { isPinnableNode } from '../../core/labels';
import {
  StructMapTreeProvider,
  StructTreeItem,
} from '../providers/StructMapTreeProvider';
import { LedgerStore } from './LedgerStore';

/**
 * Dependencies of the pin commands, wired in extension activation.
 */
export interface PinCommandDeps {
  /** Provider of the StructMap tree (target document, anchors, refresh). */
  treeDataProvider: StructMapTreeProvider;
  /** The StructMap tree view, used for the palette invocation target. */
  treeView: vscode.TreeView<StructTreeItem>;
  /** The ledger store; the only writer of ledger files. */
  ledgerStore: LedgerStore;
}

/**
 * Resolves the item a pin command acts on: the item passed by the
 * view/item/context menu when there is one, otherwise the tree
 * view's current selection (command palette invocation).
 */
function resolveItem(
  deps: PinCommandDeps,
  arg: StructTreeItem | undefined
): StructTreeItem | undefined {
  if (arg instanceof StructTreeItem) {
    return arg;
  }
  const selection = deps.treeView.selection;
  return selection && selection.length > 0 ? selection[0] : undefined;
}

function l10nText(message: string, ...args: Array<string | number>): string {
  return vscode.l10n?.t ? vscode.l10n.t(message, ...args) : message;
}

/**
 * Registers the human pin operations: `structmap-solo.pinNode` and
 * `structmap-solo.unpinNode`. Both are deliberately quiet no-ops
 * when the target is not pinnable (root/range node, file outside
 * any workspace, no tree), so invoking them from the palette in an
 * unsupported context never surfaces an error.
 */
export function registerPinCommands(
  context: vscode.ExtensionContext,
  deps: PinCommandDeps
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'structmap-solo.pinNode',
      async (arg?: StructTreeItem) => {
        const item = resolveItem(deps, arg);
        if (!item || item.isError || !item.node) {
          return;
        }
        if (!isPinnableNode(item.node)) {
          return;
        }
        const provider = deps.treeDataProvider;
        const document = provider.getTargetDocument();
        if (!document) {
          return;
        }
        const anchor = provider.computePinAnchor(item.node);
        const format = provider.getLastSourceFormat();
        if (!anchor || !format) {
          return;
        }
        const pin = deps.ledgerStore.addPin(
          document,
          anchor.pathTail,
          anchor.occurrence,
          'human',
          format
        );
        if (!pin) {
          // The file is outside any workspace: pins do not apply.
          return;
        }
        provider.refresh();

        // The pin already stands; the note is optional and skipping
        // it (empty input or Esc) leaves the pin without a note.
        const note = await vscode.window.showInputBox({
          prompt: l10nText('Note for pin {0} (optional)', pin.label),
        });
        if (note) {
          deps.ledgerStore.setPinNote(document, pin.label, note);
          provider.refresh();
        }
      }
    ),

    vscode.commands.registerCommand(
      'structmap-solo.unpinNode',
      async (arg?: StructTreeItem) => {
        const item = resolveItem(deps, arg);
        if (!item || !item.pin) {
          return;
        }
        const document = deps.treeDataProvider.getTargetDocument();
        if (!document) {
          return;
        }
        // The human owns the board: their pins and the agent's pins
        // alike can be removed from here.
        if (deps.ledgerStore.removePin(document, item.pin.label)) {
          deps.treeDataProvider.refresh();
        }
      }
    )
  );
}
