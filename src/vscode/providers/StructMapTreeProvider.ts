import * as vscode from 'vscode';
import { isParseError, isParseSuccess, ParseError, ParseErrorCode, SourceFormat, StructMapService, StructNode, StructTree } from '../../core';
import { collectPinnableNodes, LabelPin } from '../../core/labels';
import { LedgerStore } from '../labels/LedgerStore';
import { DEFAULT_VIEW_STATE, ViewState, ViewStateManager } from '../state/ViewState';
import { clampMaxArrayItems, clampMaxFileSizeMB } from '../../utils/configClamp';

/**
 * Source of pin decorations for the tree, implemented by the ledger
 * store. Kept as an interface so the provider stays testable and the
 * pin layer remains fully optional: without a source, items are
 * built exactly as before.
 */
export interface PinDecorationSource {
  /**
   * Resolves the pins of the document's ledger against a freshly
   * parsed tree root, keyed by node. Returns undefined when the pin
   * layer does not apply to the document. Implementations must not
   * retire pins here: an anchor that does not resolve while the
   * user is editing may be transient, so retirement is decided
   * separately, at save time.
   */
  getNodePins(
    document: vscode.TextDocument,
    root: StructNode
  ): Map<StructNode, LabelPin> | undefined;
  /**
   * Optional hook invoked after a tree was built for a document
   * (and its pins resolved through getNodePins). Implementations
   * may use it to publish the tree, e.g. as an agent-facing
   * snapshot. Sources that do not need it simply omit it.
   */
  onTreeBuilt?(document: vscode.TextDocument, tree: StructTree): void;
}

/**
 * Snapshot of a tree the provider has just built, published
 * through onDidBuildTree for consumers that mirror the tree in
 * the editor (the pin section decorations). `nodePins` is the
 * pin resolution of this exact parse, keyed by node, or
 * undefined when the pin layer does not apply to the document.
 */
export interface BuiltTreeState {
  /** The document the tree was built for. */
  document: vscode.TextDocument;
  /** The freshly parsed tree. */
  tree: StructTree;
  /** Pins resolved against this tree, keyed by node. */
  nodePins: Map<StructNode, LabelPin> | undefined;
}

/**
 * The anchor a pin attaches to: the node's path tail (its path
 * without the file-name element) and its occurrence index among
 * pinnable nodes sharing that tail, in parse order.
 */
export interface PinAnchor {
  pathTail: string[];
  occurrence: number;
}

/**
 * Whether two node paths identify the same anchor position: the
 * tails (everything after the file-name element) must be equal.
 */
function samePathTail(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((segment, i) => segment === b[i]);
}

/**
 * Gets the ThemeIcon corresponding to a StructNode's nodeType according to requirements.
 */
function getIconForNodeType(nodeType: StructNode['nodeType']): vscode.ThemeIcon {
  switch (nodeType) {
    case 'root':
      return new vscode.ThemeIcon('file');
    case 'section':
      return new vscode.ThemeIcon('symbol-key');
    case 'object':
      return new vscode.ThemeIcon('symbol-object');
    case 'array':
      return new vscode.ThemeIcon('symbol-array');
    case 'value':
      return new vscode.ThemeIcon('symbol-field');
  }
}

/**
 * Maps a ParseError code to a human-readable TreeView display label.
 */
function getErrorDisplayLabel(error: ParseError): string {
  const t = (str: string) => (vscode.l10n?.t ? vscode.l10n.t(str) : str);
  switch (error.code) {
    case ParseErrorCode.FILE_TOO_LARGE:
      return t('File Too Large');
    case ParseErrorCode.JSON_PARSE_ERROR:
      return t('JSON Parse Error');
    case ParseErrorCode.YAML_PARSE_ERROR:
      return t('YAML Parse Error');
    case ParseErrorCode.FRONTMATTER_PARSE_ERROR:
      return t('Frontmatter Parse Error');
    case ParseErrorCode.XML_PARSE_ERROR:
      return t('XML Parse Error');
    case ParseErrorCode.TOML_PARSE_ERROR:
      return t('TOML Parse Error');
    case ParseErrorCode.NDJSON_PARSE_ERROR:
      return t('NDJSON Parse Error');
    case ParseErrorCode.ENV_PARSE_ERROR:
      return t('Env Parse Error');
    case ParseErrorCode.UNSUPPORTED_FORMAT:
      return t('Unsupported Format');
    case ParseErrorCode.EMPTY_FILE:
      return t('Empty File');
    default:
      return error.message || t('Parse Error');
  }
}

/**
 * Formats a node's display label based on ViewState.
 */
function formatNodeLabel(node: StructNode, viewState: ViewState): string {
  if (node.isRange) {
    return node.name;
  }
  if (viewState.showTypes) {
    if (node.nodeType === 'array' || node.nodeType === 'object') {
      return `${node.name} : ${node.nodeType}`;
    }
    if (node.nodeType === 'value') {
      return node.valueType ? `${node.name} : ${node.valueType}` : node.name;
    }
    return node.name;
  } else {
    if (node.nodeType === 'array') {
      return node.children.length === 0 ? `${node.name} []` : node.name;
    }
    if (node.nodeType === 'object') {
      return node.children.length === 0 ? `${node.name} {}` : node.name;
    }
    return node.name;
  }
}

/**
 * Represents an item in the StructMap TreeView, wrapping either a StructNode or an error message.
 */
export class StructTreeItem extends vscode.TreeItem {
  public readonly node?: StructNode;
  public readonly isError: boolean;
  public readonly parent?: StructTreeItem;
  /** Source format of the tree this item belongs to (used to mask .env values). */
  public readonly sourceFormat?: SourceFormat;
  /** The pin attached to this item's node, set via applyPin. */
  public pin?: LabelPin;
  /**
   * Pin anchor of this item's node, fixed when the item was built
   * from its own parse generation. Pinning reads this instead of
   * matching the node against the provider's retained tree, whose
   * node objects a re-parse may have replaced.
   */
  public pinAnchor?: PinAnchor;
  /**
   * Anchor table of the parse generation this item belongs to.
   * Child items created on expansion resolve their anchors from
   * the parent item's table, so a whole displayed tree keeps
   * working after the provider has moved on to a newer parse.
   */
  public pinAnchorMap?: WeakMap<StructNode, PinAnchor>;
  /**
   * Resolved pins of the parse generation this item belongs to,
   * carried for the same reason as pinAnchorMap: child items
   * created on expansion must resolve their pins against the
   * parse their own node objects came from. The provider's latest
   * pin table is keyed by the newest parse's node objects, so
   * matching an older item's nodes against it silently misses
   * every pin — the tree then renders without pins until a
   * refresh happens to rebuild every level from one parse.
   */
  public pinMap?: Map<StructNode, LabelPin>;

  /**
   * Constructs a StructTreeItem for a StructNode.
   */
  constructor(node: StructNode, viewState?: ViewState, parent?: StructTreeItem, sourceFormat?: SourceFormat);
  /**
   * Constructs an error/status StructTreeItem with a display message and optional tooltip.
   */
  constructor(label: string, tooltip?: string);
  constructor(
    nodeOrLabel: StructNode | string,
    tooltipOrViewState?: string | ViewState,
    parent?: StructTreeItem,
    sourceFormat?: SourceFormat
  ) {
    if (typeof nodeOrLabel === 'string') {
      super(nodeOrLabel, vscode.TreeItemCollapsibleState.None);
      this.isError = true;
      this.iconPath = new vscode.ThemeIcon('error');
      if (typeof tooltipOrViewState === 'string') {
        this.tooltip = tooltipOrViewState;
      }
      this.contextValue = 'structMapErrorItem';
    } else {
      const node = nodeOrLabel;
      const viewState = (typeof tooltipOrViewState === 'object' && tooltipOrViewState)
        ? tooltipOrViewState
        : DEFAULT_VIEW_STATE;

      const hasChildren = node.children && node.children.length > 0;
      let collapsibleState = vscode.TreeItemCollapsibleState.None;

      if (hasChildren) {
        if (node.nodeType === 'root' || node.name === 'Frontmatter (YAML)' || node.name.startsWith('Frontmatter')) {
          collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
        } else {
          collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
        }
      }

      const displayLabel = formatNodeLabel(node, viewState);
      super(displayLabel, collapsibleState);
      this.sourceFormat = sourceFormat;
      this.id = node.id;
      this.node = node;
      this.isError = false;
      this.parent = parent;
      this.iconPath = getIconForNodeType(node.nodeType);
      this.contextValue = 'structMapNodeItem';

      if (node.value !== undefined && node.nodeType !== 'root') {
        // .env values are usually secrets (API keys, passwords): never show
        // them in plain text in the tree, where they would be exposed in
        // screenshots and screen shares. A fixed-length mask is shown
        // instead so not even the value length leaks.
        this.description = sourceFormat === 'env' ? '••••••' : String(node.value);
      }

      // Command for jump to node in active editor
      this.command = {
        command: 'structmap-solo.jumpToNode',
        title: 'Jump to Node',
        arguments: [this.node],
      };
    }
  }

  /**
   * Attaches a pin to this item: the label is prefixed with the
   * pin's display label (`[A] `), the icon switches to a bookmark
   * (a check for pins the agent declared handled), the context
   * value marks the item as pinned for menu visibility, and the
   * tooltip describes the pin. The description is left untouched.
   * Items without a pin keep their original appearance exactly.
   */
  public applyPin(pin: LabelPin): void {
    this.pin = pin;
    const t = (str: string, ...args: Array<string | number>) =>
      vscode.l10n?.t ? vscode.l10n.t(str, ...args) : str;
    const baseLabel = typeof this.label === 'string' ? this.label : '';
    let displayLabel = `[${pin.label}] ${baseLabel}`;
    if (pin.status === 'resolvedDeclared') {
      displayLabel += ` ${t('(done)')}`;
    }
    this.label = displayLabel;
    this.iconPath = new vscode.ThemeIcon(
      pin.status === 'resolvedDeclared' ? 'check' : 'bookmark'
    );
    this.contextValue = 'structMapPinnedNodeItem';

    const tooltipLines: string[] = [
      t('Pin {0}', pin.label) + (pin.owner === 'agent' ? ` ${t('(by agent)')}` : ''),
    ];
    if (pin.note) {
      tooltipLines.push(pin.note);
    }
    if (pin.status === 'resolvedDeclared') {
      tooltipLines.push(t('Declared as handled by the agent.'));
    }
    this.tooltip = tooltipLines.join('\n');
  }

  /**
   * Factory method to create an error/status StructTreeItem.
   */
  public static createError(label: string, tooltip?: string): StructTreeItem {
    return new StructTreeItem(label, tooltip);
  }
}

/**
 * VSCode TreeDataProvider connecting StructMapService and VSCode Explorer TreeView.
 */
export class StructMapTreeProvider implements vscode.TreeDataProvider<StructTreeItem> {
  private _onDidChangeTreeData: vscode.EventEmitter<StructTreeItem | undefined | null | void> =
    new vscode.EventEmitter<StructTreeItem | undefined | null | void>();
  public readonly onDidChangeTreeData: vscode.Event<StructTreeItem | undefined | null | void> =
    this._onDidChangeTreeData.event;

  private _onDidBuildTree: vscode.EventEmitter<BuiltTreeState | undefined> =
    new vscode.EventEmitter<BuiltTreeState | undefined>();
  /**
   * Fired at the end of every root tree build: with the built
   * tree and its pin resolution on success, with undefined when
   * the build produced no tree (no target document, parse error).
   * Consumers that mirror the tree in the editor key off this
   * event so they always work from the same parse the tree view
   * shows, never from a stale retained tree.
   */
  public readonly onDidBuildTree: vscode.Event<BuiltTreeState | undefined> =
    this._onDidBuildTree.event;

  private lastDocument: vscode.TextDocument | undefined;
  /** The most recently built tree, retained for pin anchor computation. */
  private lastTree: StructTree | undefined;
  /** Pins resolved against lastTree, keyed by node. */
  private nodePins: Map<StructNode, LabelPin> | undefined;
  /** Anchors of the most recently built tree, keyed by node. */
  private pinAnchors: WeakMap<StructNode, PinAnchor> | undefined;
  /** The decoration source in use (injected or the default store). */
  private readonly pinSource: PinDecorationSource;
  /**
   * The ledger store backing the pin layer when it is a real store
   * (the default, or an injected LedgerStore). Undefined for other
   * injected sources, in which case the pin commands stay inactive.
   */
  private readonly pinStore: LedgerStore | undefined;

  constructor(
    private readonly structMapService: StructMapService,
    private readonly getActiveTextEditor: () => vscode.TextEditor | undefined = () =>
      vscode.window.activeTextEditor,
    private readonly viewStateManager?: ViewStateManager,
    pinSource?: PinDecorationSource
  ) {
    // The pin layer is built in: without an injected source the
    // provider uses its own ledger store. Documents the store
    // cannot resolve (no URI, outside any workspace) simply get no
    // decorations, so existing behaviour is unchanged for them.
    if (pinSource) {
      this.pinSource = pinSource;
      this.pinStore = pinSource instanceof LedgerStore ? pinSource : undefined;
    } else {
      const store = new LedgerStore();
      this.pinSource = store;
      this.pinStore = store;
    }
  }

  /**
   * Activates the pin layer's live parts: ledger file watching and
   * refresh on external ledger changes. Returns the backing ledger
   * store, or undefined when the pin source is not a real store.
   * Called from command registration, which is where the extension
   * context (for disposables) is available.
   */
  public activatePinLayer(): LedgerStore | undefined {
    if (!this.pinStore) {
      return undefined;
    }
    this.pinStore.setRefreshHandler(() => this.refresh());
    this.pinStore.startWatching();
    // A tree may already have been built before this point: VS Code
    // can query a view that is visible at startup while activate()
    // is still running, and editor/workspace state may not have
    // settled yet, so that first build could resolve no pins (the
    // tree then showed the file without any pin until the user
    // pressed Refresh). Rebuild once with the pin layer live so the
    // pins are there from the start.
    this.refresh();
    return this.pinStore;
  }

  /**
   * Computes a stable key identifying a document, for comparisons in
   * forgetDocument.
   */
  private static documentKey(document: vscode.TextDocument): string {
    return document.uri ? document.uri.toString() : document.fileName;
  }

  /**
   * Returns the document the tree should show, without changing any state.
   *
   * When a text editor is active, that editor's document is the target.
   * When no text editor is active — for example while the Markdown
   * preview (a webview) has focus — the retained target document is
   * returned instead, so the tree is not cleared by a preview click.
   *
   * This is a pure read: the retained document is only updated when the
   * tree itself is (re)built in getChildren, so merely inspecting the
   * target (e.g. from a document-change event for another document)
   * cannot silently retarget the tree or the copy commands.
   */
  public getTargetDocument(): vscode.TextDocument | undefined {
    const activeEditor = this.getActiveTextEditor();
    if (activeEditor && activeEditor.document) {
      return activeEditor.document;
    }
    return this.lastDocument;
  }

  /**
   * Forgets the remembered target document if it matches the given document
   * (e.g. because that document was closed). Returns true when the
   * remembered target was cleared.
   */
  public forgetDocument(document: vscode.TextDocument): boolean {
    if (
      this.lastDocument &&
      StructMapTreeProvider.documentKey(this.lastDocument) ===
        StructMapTreeProvider.documentKey(document)
    ) {
      this.lastDocument = undefined;
      this.lastTree = undefined;
      this.nodePins = undefined;
      this.pinAnchors = undefined;
      return true;
    }
    return false;
  }

  /**
   * Source format of the most recently built tree, or undefined
   * when no tree has been built successfully yet.
   */
  public getLastSourceFormat(): SourceFormat | undefined {
    return this.lastTree?.sourceFormat;
  }

  /**
   * The most recently built tree together with its target document,
   * or undefined when no tree has been built successfully yet. Used
   * by the ops processor to validate anchors against the live
   * (possibly unsaved) document instead of the on-disk content.
   */
  public getRetainedTree():
    | { document: vscode.TextDocument; tree: StructTree }
    | undefined {
    if (!this.lastDocument || !this.lastTree) {
      return undefined;
    }
    return { document: this.lastDocument, tree: this.lastTree };
  }

  /**
   * Computes the pin anchor for a node of the most recently built
   * tree: its path tail and its occurrence index among pinnable
   * nodes sharing that tail. Returns undefined when the node does
   * not belong to the retained tree or is not pinnable. The pin
   * commands do not rely on this matching: items carry their own
   * anchor, fixed at build time (see StructTreeItem.pinAnchor).
   */
  public computePinAnchor(
    node: StructNode
  ): { pathTail: string[]; occurrence: number } | undefined {
    if (!this.lastTree) {
      return undefined;
    }
    const tail = node.path.slice(1);
    let occurrence = 0;
    for (const candidate of collectPinnableNodes(this.lastTree.root)) {
      if (samePathTail(candidate.path.slice(1), tail)) {
        if (candidate === node) {
          return { pathTail: tail, occurrence };
        }
        occurrence += 1;
      }
    }
    return undefined;
  }

  /**
   * Builds the anchor table for a freshly parsed tree: every
   * pinnable node's path tail and occurrence, counted in the same
   * pre-order sequence the ledger resolution uses.
   */
  private static buildPinAnchorMap(
    root: StructNode
  ): WeakMap<StructNode, PinAnchor> {
    const anchors = new WeakMap<StructNode, PinAnchor>();
    const occurrences = new Map<string, number>();
    for (const node of collectPinnableNodes(root)) {
      const pathTail = node.path.slice(1);
      const key = JSON.stringify(pathTail);
      const occurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, occurrence + 1);
      anchors.set(node, { pathTail, occurrence });
    }
    return anchors;
  }

  /**
   * Builds a tree item for a node, applying the pin decoration when
   * the node carries a pin in the current tree. Root and range
   * nodes, which cannot be pinned, get a distinct context value so
   * the pin menu is not offered for them.
   */
  private createNodeItem(
    node: StructNode,
    viewState: ViewState,
    parent: StructTreeItem | undefined,
    sourceFormat: SourceFormat | undefined
  ): StructTreeItem {
    const item = new StructTreeItem(node, viewState, parent, sourceFormat);
    // Initial expansion: the root's direct children start expanded,
    // so the level directly under the top level is already visible
    // when a file is shown. Deeper levels keep the constructor's
    // collapsed default — expanding everything is slow on large
    // files, and starting fully collapsed forced an Expand All on
    // every file switch. This is only the initial state: VS Code
    // keys the tree's expansion state on the item id (anchor-derived
    // and stable across rebuilds, see below) and restores the user's
    // own state on every rebuild, so an item the user collapsed by
    // hand is never re-expanded by a re-parse.
    const isRootChild =
      parent !== undefined
        ? parent.node?.nodeType === 'root'
        : node.nodeType !== 'root';
    if (isRootChild && node.children.length > 0) {
      item.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
    }
    // Fix the item's anchor now, from the item's own parse
    // generation: root items use the table of the tree just built,
    // child items the table their parent item carries. Pinning
    // later reads the item's anchor and never has to match the
    // node against the provider's retained tree, which a re-parse
    // may have replaced with fresh node objects.
    const anchorMap = parent?.pinAnchorMap ?? this.pinAnchors;
    item.pinAnchorMap = anchorMap;
    if (anchorMap) {
      item.pinAnchor = anchorMap.get(node);
    }
    // The item id is what VS Code keys the tree's expansion state
    // on. The parser's node ids are parse-order counters, so a
    // single deleted heading renumbered every following node and
    // the rebuilt tree folded nodes the user had expanded (and
    // could expand others in their place). Anchor-derived ids are
    // stable across edits for every node that did not itself move,
    // so expansion survives editing and undo; nodes that cannot be
    // pinned (root, range summaries) fall back to their path, which
    // is likewise content-derived rather than positional.
    if (item.pinAnchor) {
      item.id =
        `anchor:${JSON.stringify(item.pinAnchor.pathTail)}` +
        `#${item.pinAnchor.occurrence}`;
    } else {
      item.id = `path:${JSON.stringify(node.path)}`;
    }
    // Resolve the pin from the item's own parse generation, like
    // the anchor above: the parent item's table when there is one,
    // the just-built tree's table for root items. Looking the node
    // up in the provider's latest table instead misses whenever a
    // newer root build has replaced the parse since the parent
    // item was created — which interleaved builds at startup and
    // around editor switches do routinely.
    const pinMap = parent?.pinMap ?? this.nodePins;
    item.pinMap = pinMap;
    const pin = pinMap?.get(node);
    if (pin) {
      item.applyPin(pin);
    } else if (node.nodeType === 'root' || node.isRange) {
      item.contextValue = 'structMapUnpinnableNodeItem';
    }
    return item;
  }

  /**
   * Triggers a refresh of the TreeView.
   */
  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  /**
   * Returns the parent of a given TreeItem element to support TreeView API navigation and reveal.
   */
  public getParent(element: StructTreeItem): StructTreeItem | undefined {
    return element.parent;
  }

  /**
   * Parses a document with the same settings the tree build uses.
   * Shared by getChildren and buildTreeForDocument so every parse
   * of the same document agrees on the tree shape.
   */
  private buildParseResult(document: vscode.TextDocument) {
    const config = vscode.workspace?.getConfiguration
      ? vscode.workspace.getConfiguration('structMap', document.uri)
      : undefined;
    const maxFileSizeMB = clampMaxFileSizeMB(config ? config.get<number>('maxFileSizeMB', 5) : 5);
    const maxArrayItems = clampMaxArrayItems(config ? config.get<number>('maxArrayItems', 50) : 50);
    const customMappings = config ? config.get<Record<string, string>>('customMappings') : undefined;
    return this.structMapService.build(
      document.fileName,
      document.getText(),
      maxFileSizeMB,
      maxArrayItems,
      customMappings
    );
  }

  /**
   * Builds the tree for an arbitrary document (not necessarily the
   * tree's current target), or undefined when the document does not
   * parse. Used by the save-time pin retirement, which must judge
   * anchors against exactly the content that was saved, even for a
   * document the tree is not currently showing.
   */
  public buildTreeForDocument(document: vscode.TextDocument): StructTree | undefined {
    const result = this.buildParseResult(document);
    return isParseSuccess(result) ? result.tree : undefined;
  }

  /**
   * Returns the TreeItem representation for an element.
   */
  public getTreeItem(element: StructTreeItem): vscode.TreeItem {
    return element;
  }

  /**
   * Returns the children for a given element or the root items if element is undefined.
   */
  public getChildren(element?: StructTreeItem): vscode.ProviderResult<StructTreeItem[]> {
    const viewState = this.viewStateManager
      ? this.viewStateManager.getState()
      : DEFAULT_VIEW_STATE;

    if (!element) {
      const targetDocument = this.getTargetDocument();
      // Building the tree is what establishes its target: retain the
      // document so it survives later focus moves to non-text editors.
      this.lastDocument = targetDocument;
      if (!targetDocument) {
        this.lastTree = undefined;
        this.nodePins = undefined;
        this.pinAnchors = undefined;
        this._onDidBuildTree.fire(undefined);
        return [
          StructTreeItem.createError(
            vscode.l10n?.t ? vscode.l10n.t('No Active Editor') : 'No Active Editor'
          ),
        ];
      }

      const parseResult = this.buildParseResult(targetDocument);

      if (isParseError(parseResult)) {
        this.lastTree = undefined;
        this.nodePins = undefined;
        this.pinAnchors = undefined;
        this._onDidBuildTree.fire(undefined);
        const displayLabel = getErrorDisplayLabel(parseResult);
        let tooltip = parseResult.message;
        if (parseResult.code === ParseErrorCode.FILE_TOO_LARGE) {
          const match = parseResult.message.match(/Current:\s*([^\s]+)\s*MB\nLimit:\s*([^\s]+)\s*MB/);
          if (match && vscode.l10n?.t) {
            tooltip = vscode.l10n.t('Current: {0} MB\nLimit: {1} MB', match[1], match[2]);
          }
        }
        return [StructTreeItem.createError(displayLabel, tooltip)];
      }

      if (isParseSuccess(parseResult)) {
        // Retain the tree for pin anchor computation and resolve the
        // document's pins against it. Without a pin source, or when
        // the pin layer does not apply to this document, nodePins is
        // undefined and every item is built exactly as before.
        this.lastTree = parseResult.tree;
        this.pinAnchors = StructMapTreeProvider.buildPinAnchorMap(
          parseResult.tree.root
        );
        this.nodePins = this.pinSource
          ? this.pinSource.getNodePins(targetDocument, parseResult.tree.root)
          : undefined;
        if (this.pinSource && this.pinSource.onTreeBuilt) {
          this.pinSource.onTreeBuilt(targetDocument, parseResult.tree);
        }
        this._onDidBuildTree.fire({
          document: targetDocument,
          tree: parseResult.tree,
          nodePins: this.nodePins,
        });
        if (viewState.showRoot) {
          return [this.createNodeItem(parseResult.tree.root, viewState, undefined, parseResult.tree.sourceFormat)];
        } else {
          return parseResult.tree.root.children.map(
            (child) => this.createNodeItem(child, viewState, undefined, parseResult.tree.sourceFormat)
          );
        }
      }

      this.lastTree = undefined;
      this.nodePins = undefined;
      this.pinAnchors = undefined;
      this._onDidBuildTree.fire(undefined);
      return [
        StructTreeItem.createError(
          vscode.l10n?.t ? vscode.l10n.t('Parse Error') : 'Parse Error'
        ),
      ];
    }

    if (element.isError || !element.node) {
      return [];
    }

    return element.node.children.map(
      (child) => this.createNodeItem(child, viewState, element, element.sourceFormat)
    );
  }
}
