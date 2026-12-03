import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  addPin as addPinToLedger,
  createLedger,
  findPin,
  LabelLedger,
  LabelPin,
  MAX_NOTE_LENGTH,
  parseLedger,
  PinOwner,
  removePin as removePinFromLedger,
  renderSnapshot,
  resolvePins,
  retireUnresolvablePins,
  serializeLedger,
} from '../../core/labels';
import { StructNode, StructTree } from '../../core';
import type { PinDecorationSource } from '../providers/StructMapTreeProvider';

/**
 * Where a document's ledger lives: the workspace folder containing
 * the document and the document's path relative to it.
 */
export interface LedgerTarget {
  /** The workspace folder that contains the target file. */
  folder: vscode.WorkspaceFolder;
  /** Workspace-relative path of the target file, '/'-separated. */
  relativePath: string;
}

/**
 * Resolves the ledger target for a document, or undefined when the
 * pin layer does not apply (no URI, non-file scheme, or the file is
 * not inside any workspace folder).
 */
export type WorkspaceTargetResolver = (
  document: vscode.TextDocument
) => LedgerTarget | undefined;

/**
 * Default target resolution based on the VS Code workspace API.
 */
export function defaultTargetResolver(
  document: vscode.TextDocument
): LedgerTarget | undefined {
  const uri = document.uri;
  if (!uri || uri.scheme !== 'file') {
    return undefined;
  }
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) {
    return undefined;
  }
  const relative = path.relative(folder.uri.fsPath, uri.fsPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return undefined;
  }
  return { folder, relativePath: relative.split(path.sep).join('/') };
}

/**
 * Deterministic ledger file name for a workspace-relative path: a
 * hash prefix keeps names unique and flat, the sanitized base name
 * keeps them recognisable.
 */
export function ledgerFileNameFor(relativePath: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(relativePath, 'utf8')
    .digest('hex')
    .slice(0, 16);
  const base = relativePath.split('/').pop() ?? 'file';
  const safeBase = base.replace(/[^\w.-]+/g, '_');
  return `${hash}-${safeBase}.json`;
}

/**
 * Deterministic snapshot file name for a workspace-relative path:
 * the same hash prefix as the ledger file, with a `.md` extension
 * (the base name's own extension is dropped to avoid `spec.md.md`).
 */
export function snapshotFileNameFor(relativePath: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(relativePath, 'utf8')
    .digest('hex')
    .slice(0, 16);
  const base = relativePath.split('/').pop() ?? 'file';
  const safeBase = base.replace(/[^\w.-]+/g, '_').replace(/\.[^.]*$/, '');
  return `${hash}-${safeBase}.md`;
}

/**
 * Computes the .gitignore content that hides the .structmap folder,
 * or undefined when the entry is already present (no change needed).
 * A missing .gitignore is treated as empty so one can be created.
 */
export function gitignoreContentWithStructMap(
  existing: string | undefined
): string | undefined {
  const entry = '.structmap/';
  if (existing === undefined) {
    return entry + '\n';
  }
  const hasEntry = existing
    .split(/\r?\n/)
    .some((line) => line.trim() === '.structmap/' || line.trim() === '.structmap');
  if (hasEntry) {
    return undefined;
  }
  const separator = existing.length === 0 || existing.endsWith('\n') ? '' : '\n';
  return existing + separator + entry + '\n';
}

/**
 * Best-effort: makes sure the workspace's .gitignore hides the
 * `.structmap/` folder. Never throws; hiding the folder must not
 * fail the operation that needed the folder in the first place.
 */
export function ensureStructMapGitignore(folderFsPath: string): void {
  const gitignorePath = path.join(folderFsPath, '.gitignore');
  let existing: string | undefined;
  try {
    existing = fs.readFileSync(gitignorePath, 'utf8');
  } catch {
    existing = undefined;
  }
  const updated = gitignoreContentWithStructMap(existing);
  if (updated === undefined) {
    return;
  }
  try {
    fs.writeFileSync(gitignorePath, updated, 'utf8');
  } catch {
    // Best-effort only.
  }
}

/**
 * Largest ledger file the store will read. Ledgers the extension
 * writes stay far below this (pin and note counts are bounded);
 * the guard only refuses planted files whose mere read and parse
 * would be the cost.
 */
const MAX_LEDGER_FILE_BYTES = 16 * 1024 * 1024;

/**
 * Reads and writes per-file pin ledgers under the workspace's
 * `.structmap/labels/` folder. The extension is the only writer of
 * ledger files; this store is the single access point.
 *
 * Ledgers are cached per file and the cache is invalidated when a
 * ledger file changes on disk (e.g. it was edited externally).
 */
export class LedgerStore implements PinDecorationSource, vscode.Disposable {
  private readonly cache = new Map<string, LabelLedger | undefined>();
  private readonly snapshotCache = new Map<string, string>();
  private watcher: vscode.FileSystemWatcher | undefined;
  /**
   * Whether the pin layer is live (activated through the real
   * extension path). Snapshot publishing is a workspace-writing
   * side effect, so it only happens while live: merely constructing
   * a provider or store (tests, embeddings) decorates trees but
   * never writes `.structmap` content into a workspace.
   */
  private live = false;
  private refreshHandler: (() => void) | undefined;
  private pendingRetiredLabels: string[] = [];
  private retiredTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly resolveTarget: WorkspaceTargetResolver = defaultTargetResolver
  ) {}

  /**
   * Sets the callback invoked when a ledger file changes externally
   * (typically a tree refresh).
   */
  public setRefreshHandler(handler: () => void): void {
    this.refreshHandler = handler;
  }

  /**
   * Starts watching ledger files for external changes. Changes made
   * through this store itself also surface here; they only cost one
   * extra refresh because retirement converges. Going live also
   * enables snapshot publishing (see onTreeBuilt).
   */
  public startWatching(): void {
    this.live = true;
    if (this.watcher) {
      return;
    }
    this.watcher = vscode.workspace.createFileSystemWatcher(
      '**/.structmap/labels/*.json'
    );
    const onFileEvent = (uri: vscode.Uri): void => {
      this.cache.delete(uri.fsPath);
      if (this.refreshHandler) {
        this.refreshHandler();
      }
    };
    this.watcher.onDidChange(onFileEvent);
    this.watcher.onDidCreate(onFileEvent);
    this.watcher.onDidDelete(onFileEvent);
  }

  public dispose(): void {
    if (this.watcher) {
      this.watcher.dispose();
      this.watcher = undefined;
    }
    if (this.retiredTimer !== undefined) {
      clearTimeout(this.retiredTimer);
      this.retiredTimer = undefined;
    }
  }

  private ledgerFilePath(target: LedgerTarget): string {
    return path.join(
      target.folder.uri.fsPath,
      '.structmap',
      'labels',
      ledgerFileNameFor(target.relativePath)
    );
  }

  private loadLedger(target: LedgerTarget): LabelLedger | undefined {
    const filePath = this.ledgerFilePath(target);
    if (this.cache.has(filePath)) {
      return this.cache.get(filePath);
    }
    let ledger: LabelLedger | undefined;
    try {
      // A ledger file far beyond anything the extension writes is
      // not read into memory at all; it is treated as no ledger.
      if (
        fs.existsSync(filePath) &&
        fs.statSync(filePath).size <= MAX_LEDGER_FILE_BYTES
      ) {
        ledger = parseLedger(fs.readFileSync(filePath, 'utf8'));
      }
    } catch {
      ledger = undefined;
    }
    // A ledger recorded for a different file (hash collision or a
    // hand-moved file) must not decorate this file's tree.
    if (ledger && ledger.file !== target.relativePath) {
      ledger = undefined;
    }
    this.cache.set(filePath, ledger);
    return ledger;
  }

  private saveLedger(target: LedgerTarget, ledger: LabelLedger): void {
    const filePath = this.ledgerFilePath(target);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.ensureGitignore(target.folder.uri.fsPath);
    fs.writeFileSync(filePath, serializeLedger(ledger), 'utf8');
    this.cache.set(filePath, ledger);
  }

  private ensureGitignore(folderFsPath: string): void {
    ensureStructMapGitignore(folderFsPath);
  }

  /**
   * Loads the ledger for an explicit target (used by the ops
   * processor, which works from workspace-relative paths rather
   * than documents). Returns undefined when no ledger exists or the
   * stored ledger does not belong to the target file.
   */
  public getLedgerByTarget(target: LedgerTarget): LabelLedger | undefined {
    return this.loadLedger(target);
  }

  /**
   * Persists the ledger for an explicit target. Together with
   * getLedgerByTarget this keeps every ledger write inside this
   * store, so UI operations and ops applications stay serialised
   * through one writer.
   */
  public saveLedgerByTarget(target: LedgerTarget, ledger: LabelLedger): void {
    this.saveLedger(target, ledger);
  }

  /**
   * Returns the ledger for the document's file, or undefined when
   * the pin layer does not apply or no ledger exists yet.
   */
  public getLedger(document: vscode.TextDocument): LabelLedger | undefined {
    const target = this.resolveTarget(document);
    if (!target) {
      return undefined;
    }
    return this.loadLedger(target);
  }

  /**
   * Adds a pin owned by the given owner to the document's ledger,
   * creating the ledger on first use. anchorTail is the target node's
   * path without its first (file name) element. Returns the created
   * pin, or undefined when the pin layer does not apply.
   */
  public addPin(
    document: vscode.TextDocument,
    anchorTail: string[],
    occurrence: number,
    owner: PinOwner,
    format: string
  ): LabelPin | undefined {
    const target = this.resolveTarget(document);
    if (!target) {
      return undefined;
    }
    let ledger = this.loadLedger(target);
    if (!ledger) {
      ledger = createLedger(target.relativePath, format);
    }
    const pin = addPinToLedger(ledger, {
      path: [target.relativePath, ...anchorTail],
      occurrence,
      owner,
    });
    this.saveLedger(target, ledger);
    return pin;
  }

  /**
   * Sets (or replaces) the note of an active pin. Returns false when
   * the pin layer does not apply or the pin does not exist. Notes
   * beyond MAX_NOTE_LENGTH are refused (not truncated, not stored):
   * the ledger must never carry a note the ledger parser would
   * reject on reload.
   */
  public setPinNote(
    document: vscode.TextDocument,
    label: string,
    note: string
  ): boolean {
    if (note.length > MAX_NOTE_LENGTH) {
      return false;
    }
    const target = this.resolveTarget(document);
    if (!target) {
      return false;
    }
    const ledger = this.loadLedger(target);
    if (!ledger) {
      return false;
    }
    const pin = findPin(ledger, label);
    if (!pin) {
      return false;
    }
    pin.note = note;
    pin.updatedAt = new Date().toISOString();
    this.saveLedger(target, ledger);
    return true;
  }

  /**
   * Removes an active pin by label. Ownership rules are the caller's
   * responsibility (the human may remove any pin). Returns false
   * when the pin layer does not apply or the pin does not exist.
   */
  public removePin(document: vscode.TextDocument, label: string): boolean {
    const target = this.resolveTarget(document);
    if (!target) {
      return false;
    }
    const ledger = this.loadLedger(target);
    if (!ledger) {
      return false;
    }
    if (!removePinFromLedger(ledger, label)) {
      return false;
    }
    this.saveLedger(target, ledger);
    return true;
  }

  /**
   * PinDecorationSource implementation used by the tree provider:
   * resolves the document's pins against the freshly parsed tree and
   * returns them keyed by node. Pins whose anchors no longer resolve
   * are retired (ledger saved, notification queued) as a side effect,
   * per the retirement rule.
   */
  public getNodePins(
    document: vscode.TextDocument,
    root: StructNode
  ): Map<StructNode, LabelPin> | undefined {
    const target = this.resolveTarget(document);
    if (!target) {
      return undefined;
    }
    const ledger = this.loadLedger(target);
    if (!ledger) {
      return undefined;
    }
    const retired = retireUnresolvablePins(ledger, root);
    if (retired.length > 0) {
      try {
        this.saveLedger(target, ledger);
      } catch {
        // Keep the in-memory retirement even if the save fails; the
        // next successful save persists it.
      }
      this.queueRetiredNotification(retired.map((pin) => pin.label));
    }
    const resolved = resolvePins(ledger, root);
    const pinByLabel = new Map(ledger.pins.map((pin) => [pin.label, pin]));
    const byNode = new Map<StructNode, LabelPin>();
    for (const [label, node] of resolved) {
      const pin = pinByLabel.get(label);
      if (pin) {
        byNode.set(node, pin);
      }
    }
    return byNode;
  }

  /**
   * PinDecorationSource hook invoked by the provider after a tree
   * was built (and pins were resolved/retired through getNodePins):
   * writes the agent-facing snapshot for the document's file. The
   * snapshot is written even when no ledger exists yet — it is the
   * agent's entry point for placing its first pin. Publishing only
   * happens while the pin layer is live (startWatching was called
   * through activation).
   */
  public onTreeBuilt(document: vscode.TextDocument, tree: StructTree): void {
    if (!this.live) {
      return;
    }
    const target = this.resolveTarget(document);
    if (!target) {
      return;
    }
    const ledger = this.loadLedger(target);
    this.writeSnapshotForTree(target, tree, ledger);
  }

  private snapshotFilePath(target: LedgerTarget): string {
    return path.join(
      target.folder.uri.fsPath,
      '.structmap',
      'snapshot',
      snapshotFileNameFor(target.relativePath)
    );
  }

  /**
   * Renders and writes the snapshot for a target file. The write is
   * skipped when the substantive content (everything except the
   * Generated timestamp) is unchanged since the last write, so
   * frequent tree rebuilds do not churn the file. Best-effort: a
   * failed write never breaks the tree or the pin operations.
   */
  public writeSnapshotForTree(
    target: LedgerTarget,
    tree: StructTree,
    ledger: LabelLedger | undefined
  ): void {
    if (!this.live) {
      return;
    }
    const filePath = this.snapshotFilePath(target);
    let sourceModifiedAt: string | undefined;
    try {
      const stat = fs.statSync(
        path.join(target.folder.uri.fsPath, target.relativePath)
      );
      sourceModifiedAt = stat.mtime.toISOString();
    } catch {
      sourceModifiedAt = undefined;
    }
    const content = renderSnapshot(tree, ledger, {
      file: target.relativePath,
      generatedAt: new Date().toISOString(),
      sourceModifiedAt,
    });
    const substantive = content.replace(/^- Generated: .*$/m, '- Generated:');
    if (this.snapshotCache.get(filePath) === substantive) {
      return;
    }
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      this.ensureGitignore(target.folder.uri.fsPath);
      fs.writeFileSync(filePath, content, 'utf8');
      this.snapshotCache.set(filePath, substantive);
    } catch {
      // The snapshot is an agent convenience; never fail over it.
    }
  }

  /**
   * Retirement notices are debounced: while the user is editing,
   * several refreshes may retire pins, and they are reported in a
   * single information message once things settle.
   */
  private queueRetiredNotification(labels: string[]): void {
    this.pendingRetiredLabels.push(...labels);
    if (this.retiredTimer !== undefined) {
      clearTimeout(this.retiredTimer);
    }
    this.retiredTimer = setTimeout(() => {
      this.retiredTimer = undefined;
      const unique = [...new Set(this.pendingRetiredLabels)];
      this.pendingRetiredLabels = [];
      if (unique.length === 0) {
        return;
      }
      const message = vscode.l10n?.t
        ? vscode.l10n.t(
            'Retired pins whose targets no longer exist: {0}',
            unique.join(', ')
          )
        : `Retired pins whose targets no longer exist: ${unique.join(', ')}`;
      void vscode.window.showInformationMessage(message);
    }, 1200);
  }
}
