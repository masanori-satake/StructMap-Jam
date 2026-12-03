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
 * `structmap-solo.unpinNode`. With no pinnable target (no item,
 * root/range node) both stay quiet no-ops, so invoking them from
 * the palette in an unsupported context never surfaces an error.
 * Once the user has pointed at a concrete pinnable node, however,
 * a pin that cannot be placed is reported with its reason instead
 * of failing silently.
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
        // The user pointed at a concrete pinnable node: from here
        // on, a pin that cannot be placed is reported, not silent.
        // The anchor comes from the item itself, fixed when its
        // tree was built; matching the node against the provider's
        // retained tree would fail whenever a re-parse has since
        // replaced that tree's node objects.
        const provider = deps.treeDataProvider;
        const document = provider.getTargetDocument();
        const anchor = item.pinAnchor;
        const format = item.sourceFormat ?? provider.getLastSourceFormat();
        if (!document || !anchor || !format) {
          void vscode.window.showErrorMessage(
            l10nText(
              'StructMap: Could not determine where to place the pin. Refresh the tree and try again.'
            )
          );
          return;
        }
        // The note is asked for before the pin exists: confirming
        // the prompt (Enter, empty is fine) creates the pin, while
        // Esc dismisses the prompt and cancels the whole operation,
        // leaving no pin behind.
        const note = await vscode.window.showInputBox({
          prompt: l10nText('Note for the pin (optional)'),
        });
        if (note === undefined) {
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
          void vscode.window.showInformationMessage(
            l10nText(
              'StructMap: Pins are only available for files inside a workspace.'
            )
          );
          return;
        }
        provider.refresh();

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
