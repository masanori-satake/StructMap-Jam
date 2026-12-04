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
  resolvePinsLenient,
  retireUnresolvablePinsLenient,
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
 * Whether a workspace-relative path points into the extension's own
 * working folder (`.structmap` at the workspace root). Files there —
 * ledgers, snapshots, ops — are the pin layer's own bookkeeping,
 * never pin or snapshot targets: a snapshot is a Markdown file
 * inside the workspace, so without this exclusion, displaying one
 * publishes a snapshot of the snapshot and the folder's contents
 * multiply with every browse.
 */
export function isStructMapInternalPath(relativePath: string): boolean {
  return relativePath === '.structmap' || relativePath.startsWith('.structmap/');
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
 * Content of the `.gitignore` placed inside the `.structmap`
 * folder itself: it ignores everything in the folder, so the
 * extension's working files stay out of the workspace's git
 * status without ever editing the workspace's own `.gitignore`.
 * The wording mirrors WhatAbout-Jam's `.jam/.gitignore`.
 */
export const STRUCTMAP_GITIGNORE =
  '# StructMap-Jam working files. Delete this file if you want to track your pins in git.\n*\n';

/**
 * Best-effort: drops a `.gitignore` inside the `.structmap`
 * folder that ignores everything there. Written once; a file
 * already present (the user's own version) is never overwritten.
 * Never throws; hiding the folder must not fail the operation
 * that needed the folder in the first place.
 */
export function ensureStructMapGitignore(structmapDirFsPath: string): void {
  const gitignorePath = path.join(structmapDirFsPath, '.gitignore');
  try {
    if (fs.existsSync(gitignorePath)) {
      return;
    }
    fs.writeFileSync(gitignorePath, STRUCTMAP_GITIGNORE, 'utf8');
  } catch {
    // Best-effort only.
  }
}

/**
 * Outcome of attempting to load a target's ledger from disk.
 * The distinction matters wherever a missing ledger would be
 * created fresh: an existing file that cannot be read (oversized,
 * malformed, or written for a different file) must never be
 * overwritten by a new ledger, because the overwrite would silently
 * destroy its pins, its retired records, and its label sequence
 * (already-issued labels could then be handed out again).
 */
export type LedgerLoadState =
  | { status: 'absent' }
  | { status: 'loaded'; ledger: LabelLedger }
  | {
      status: 'unreadable';
      reason: 'too-large' | 'invalid' | 'file-mismatch' | 'read-error';
    };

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
  private readonly cache = new Map<string, LedgerLoadState>();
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
  /**
   * Ledgers whose in-memory state is ahead of the file on disk
   * because a save failed, keyed by ledger file path. The ledger
   * object itself is kept, not just its path: the failed write can
   * leave the file on disk unreadable (a partial JSON), and when
   * the watcher then invalidates the cache, that file can no
   * longer supply the state — this record is the only remaining
   * copy of the outcome the settlement had already decided
   * (anchor follows and retirements). Loads consult it before
   * the disk (see loadLedgerState), so the pins stay readable
   * and the next settlement retries the write from it, instead
   * of concluding there is nothing new to persist and skipping
   * the write forever. Cleared by every successful saveLedger,
   * whichever operation performed it.
   */
  private readonly unsavedLedgers = new Map<string, LabelLedger>();

  private readonly resolveTarget: WorkspaceTargetResolver;

  constructor(resolveTarget: WorkspaceTargetResolver = defaultTargetResolver) {
    // The extension's own working folder is never a target, no
    // matter what the underlying resolver returns: every document
    // based operation (pins, decorations, snapshots, save-time
    // retirement) funnels through this wrapper, so files under
    // `.structmap/` are excluded in this one place.
    this.resolveTarget = (document) => {
      const target = resolveTarget(document);
      return target && !isStructMapInternalPath(target.relativePath)
        ? target
        : undefined;
    };
  }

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

  /**
   * Loads the target's ledger, distinguishing a file that simply
   * does not exist yet ('absent') from one that exists but cannot
   * be used ('unreadable'). Read-only callers may treat both as
   * "no ledger"; writers must check the state so an unreadable
   * ledger is never overwritten (see LedgerLoadState).
   */
  private loadLedgerState(target: LedgerTarget): LedgerLoadState {
    const filePath = this.ledgerFilePath(target);
    const cached = this.cache.get(filePath);
    if (cached) {
      return cached;
    }
    let state: LedgerLoadState;
    const unsaved = this.unsavedLedgers.get(filePath);
    if (unsaved) {
      // A save of this ledger failed earlier and the file on disk
      // may be the incomplete remains of that write; the kept
      // ledger is the newest state and the only readable copy, so
      // it wins over the disk until a save succeeds. Without this,
      // a cache invalidation after a failed write made the load
      // report the ledger unreadable, and every caller — the
      // save-time settlement included — stopped before ever
      // retrying the pending write.
      state = { status: 'loaded', ledger: unsaved };
    } else if (!fs.existsSync(filePath)) {
      state = { status: 'absent' };
    } else {
      // A ledger file exists, so the `.structmap` folder does
      // too. Folders created by 2.0.0–2.0.2 predate the folder's
      // own `.gitignore` (they were hidden through a line in the
      // workspace's `.gitignore` instead): backfill it here, on
      // access, so an existing folder gains the self-ignoring
      // file. The folder belongs to the extension, so writing
      // inside it is not editing the user's files; the
      // workspace's `.gitignore` is never touched, and the
      // ensure writes only when the inner file is missing.
      this.ensureGitignore(target);
      state = this.readLedgerFile(filePath, target);
    }
    this.cache.set(filePath, state);
    return state;
  }

  private readLedgerFile(filePath: string, target: LedgerTarget): LedgerLoadState {
    try {
      // A ledger file far beyond anything the extension writes is
      // not read into memory at all.
      if (fs.statSync(filePath).size > MAX_LEDGER_FILE_BYTES) {
        return { status: 'unreadable', reason: 'too-large' };
      }
      const ledger = parseLedger(fs.readFileSync(filePath, 'utf8'));
      if (!ledger) {
        return { status: 'unreadable', reason: 'invalid' };
      }
      // A ledger recorded for a different file (hash collision or a
      // hand-moved file) must not decorate this file's tree — and
      // must not be overwritten either, as it is another file's data.
      if (ledger.file !== target.relativePath) {
        return { status: 'unreadable', reason: 'file-mismatch' };
      }
      return { status: 'loaded', ledger };
    } catch {
      return { status: 'unreadable', reason: 'read-error' };
    }
  }

  private loadLedger(target: LedgerTarget): LabelLedger | undefined {
    const state = this.loadLedgerState(target);
    return state.status === 'loaded' ? state.ledger : undefined;
  }

  private saveLedger(target: LedgerTarget, ledger: LabelLedger): void {
    const filePath = this.ledgerFilePath(target);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.ensureGitignore(target);
    fs.writeFileSync(filePath, serializeLedger(ledger), 'utf8');
    this.cache.set(filePath, { status: 'loaded', ledger });
    this.unsavedLedgers.delete(filePath);
  }

  private ensureGitignore(target: LedgerTarget): void {
    ensureStructMapGitignore(
      path.join(target.folder.uri.fsPath, '.structmap')
    );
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
   * The load state of a target's ledger (used by the ops processor
   * before it decides whether a missing ledger may be created):
   * 'unreadable' means a ledger file exists but cannot be used, and
   * it must be preserved rather than replaced.
   */
  public getLedgerLoadStateByTarget(target: LedgerTarget): LedgerLoadState {
    return this.loadLedgerState(target);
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
   * pin, or undefined when the pin layer does not apply, when an
   * existing ledger cannot be read (it is preserved, never
   * overwritten, and the add fails), or when a ledger limit (label
   * sequence, pin count) is reached.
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
    const state = this.loadLedgerState(target);
    if (state.status === 'unreadable') {
      return undefined;
    }
    const ledger =
      state.status === 'loaded'
        ? state.ledger
        : createLedger(target.relativePath, format);
    let pin: LabelPin;
    try {
      pin = addPinToLedger(ledger, {
        path: [target.relativePath, ...anchorTail],
        occurrence,
        owner,
      });
    } catch (error) {
      if (error instanceof RangeError) {
        // A limit was reached; addPin validated before mutating,
        // so the ledger is unchanged and nothing is saved.
        return undefined;
      }
      throw error;
    }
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
   * returns them keyed by node. Resolution is lenient — a pin whose
   * node was re-parented is shown on the node it followed to — and
   * the stored anchor is never rewritten: a pin's anchor is the
   * place it was born, and the follow is recomputed from it on every
   * resolution. That is what keeps undo safe even after a save: if
   * a deletion is undone, the original anchor matches exactly again
   * and the pin is back with no ledger change at all. (Persisting
   * the followed anchor at save time, as 2.0.8–2.0.10 did, stranded
   * the pin when the deletion was undone after saving: the
   * refreshed anchor no longer resolved and the follow back was
   * rejected, so the pin retired.) A pin that resolves neither
   * exactly nor leniently simply decorates no node until it
   * resolves again; retirement is decided only at save time (see
   * retireUnresolvablePinsOnSave).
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
    const resolutions = resolvePinsLenient(ledger, root);
    const pinByLabel = new Map(ledger.pins.map((pin) => [pin.label, pin]));
    const byNode = new Map<StructNode, LabelPin>();
    for (const [label, resolution] of resolutions) {
      const pin = pinByLabel.get(label);
      if (pin) {
        byNode.set(resolution.node, pin);
      }
    }
    return byNode;
  }

  /**
   * Save-time retirement: invoked when a document is saved, with a
   * tree parsed from the saved content. This is the one place where
   * editing-time pin outcomes are settled: pins that resolve neither
   * exactly nor leniently — they have genuinely lost their target in
   * the saved document — are retired. Stored anchors are never
   * rewritten here (see getNodePins), so a deletion that is undone
   * after this save still restores its pins at the next save: the
   * original anchors simply resolve again and nothing retires.
   * Because settlement happens only here, an edit that is undone
   * before saving changes nothing in the ledger, and
   * undoing restores the pins together with the text.
   * Returns the pins that were retired.
   */
  public retireUnresolvablePinsOnSave(
    document: vscode.TextDocument,
    root: StructNode
  ): LabelPin[] {
    const target = this.resolveTarget(document);
    if (!target) {
      return [];
    }
    const ledger = this.loadLedger(target);
    if (!ledger) {
      return [];
    }
    const retired = retireUnresolvablePinsLenient(ledger, root);
    const filePath = this.ledgerFilePath(target);
    if (retired.length > 0 || this.unsavedLedgers.has(filePath)) {
      try {
        this.saveLedger(target, ledger);
      } catch {
        // Keep the in-memory outcome even if the save fails, and
        // record the debt together with the ledger itself: the
        // cached copy alone is not enough, because the watcher
        // invalidates the cache when the failed write surfaces as
        // a file event, and the file the write left behind may be
        // unreadable. The record is what lets the next settlement
        // load the state back (loadLedgerState) and retry.
        this.unsavedLedgers.set(filePath, ledger);
      }
    }
    if (retired.length > 0) {
      this.queueRetiredNotification(retired.map((pin) => pin.label));
    }
    return retired;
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
    // Snapshots are also written for explicit targets (the ops
    // processor publishes the target file's snapshot directly),
    // which bypass the resolver's exclusion: never publish a
    // snapshot of the working folder itself.
    if (isStructMapInternalPath(target.relativePath)) {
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
      this.ensureGitignore(target);
      fs.writeFileSync(filePath, content, 'utf8');
      this.snapshotCache.set(filePath, substantive);
    } catch {
      // The snapshot is an agent convenience; never fail over it.
    }
  }

  /**
   * Retirement notices are debounced: several saves in quick
   * succession may retire pins, and they are reported in a single
   * information message once things settle.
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
