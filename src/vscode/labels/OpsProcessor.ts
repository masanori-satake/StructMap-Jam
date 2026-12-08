import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { isParseSuccess, StructMapService, StructTree } from '../../core';
import {
  AgentOp,
  applyAgentOp,
  createLedger,
  LabelLedger,
  OpOutcome,
  parseAgentOp,
} from '../../core/labels';
import { clampMaxArrayItems, clampMaxFileSizeMB } from '../../utils/configClamp';
import {
  ensureStructMapGitignore,
  LedgerStore,
  LedgerTarget,
} from './LedgerStore';

/**
 * Dependencies of the ops processor, wired in extension activation.
 */
export interface OpsProcessorDeps {
  /** The ledger store; the only writer of ledger files. */
  ledgerStore: LedgerStore;
  /** Parser service used for target files that are not on screen. */
  structMapService: StructMapService;
  /**
   * The tree the provider most recently built, with its document.
   * When an op targets that document, anchors are validated against
   * the live tree (which reflects unsaved edits) instead of the
   * on-disk content.
   */
  getLiveTree: () => { document: vscode.TextDocument; tree: StructTree } | undefined;
  /** Refreshes the tree view after an op changed a ledger. */
  refresh: () => void;
  /**
   * Optional hook invoked after an agent pin was added (an
   * applied `pin.add`), for UI feedback such as pulsing the new
   * pin's section in the editor. Purely cosmetic: processors
   * without a hook behave exactly as before.
   */
  onAgentPinAdded?: (target: LedgerTarget, label: string) => void;
}

/**
 * Record of one processed op file, appended to
 * `.structmap/ops-result.jsonl` so the agent can confirm the
 * outcome on its next read.
 */
export interface OpProcessRecord {
  /** ISO 8601 timestamp of when the op was processed. */
  at: string;
  /** Name of the ops file that carried the request. */
  opFile: string;
  /** Op kind, when it could be determined. */
  op?: string;
  /** Target file (workspace-relative), when known. */
  file?: string;
  /** Label issued or acted on, when applicable. */
  label?: string;
  result: 'applied' | 'failed' | 'rejected';
  reason?: string;
}

const OPS_DIR_PARTS = ['.structmap', 'ops'];
const OPS_RESULT_FILE = 'ops-result.jsonl';

/**
 * Largest ops file the processor will read. A well-formed op is a
 * small JSON document; anything beyond this is refused from its
 * size alone, before the content is read into memory.
 */
const MAX_OPS_FILE_BYTES = 8 * 1024 * 1024;

/**
 * Whether a workspace-relative path from an op file is safe to act
 * on: relative, '/'-separated, and without parent traversals. Ops
 * files are local, but they are still external input to the
 * extension, so traversal outside the workspace is refused.
 */
export function isSafeRelativePath(relativePath: string): boolean {
  if (relativePath.length === 0 || relativePath.includes('\\')) {
    return false;
  }
  if (path.posix.isAbsolute(relativePath)) {
    return false;
  }
  return !relativePath.split('/').includes('..');
}

/**
 * Watches the `.structmap/ops/` inbox of every workspace folder and
 * applies agent ops to the ledgers through the LedgerStore.
 *
 * Op files are consumed one by one: the file is read, applied (or
 * refused), recorded in `ops-result.jsonl`, and deleted, so a
 * malformed or rejected op never loops. Files whose name starts
 * with '.' are ignored — writers are expected to write a temp file
 * (e.g. `.tmp-<name>.json`) and rename it to its final name, so the
 * processor never reads a half-written op.
 *
 * All ledger writes go through the LedgerStore, keeping the
 * extension the only writer and serialising ops against the human's
 * UI operations.
 */
export class OpsProcessor implements vscode.Disposable {
  private watcher: vscode.FileSystemWatcher | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: OpsProcessorDeps) {}

  /**
   * Starts watching the ops inboxes and processes any op files
   * that are already waiting (e.g. dropped while VS Code was
   * closed).
   */
  public start(): void {
    if (!this.watcher) {
      this.watcher = vscode.workspace.createFileSystemWatcher(
        '**/.structmap/ops/*.json'
      );
      const onEvent = (uri: vscode.Uri): void => {
        if (path.basename(uri.fsPath).startsWith('.')) {
          return;
        }
        const folder = vscode.workspace.getWorkspaceFolder(uri);
        if (folder) {
          void this.enqueue(() => this.processOpsInFolder(folder.uri.fsPath));
        }
      };
      this.watcher.onDidCreate(onEvent);
      this.watcher.onDidChange(onEvent);
    }
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      void this.enqueue(() => this.processOpsInFolder(folder.uri.fsPath));
    }
  }

  public dispose(): void {
    if (this.watcher) {
      this.watcher.dispose();
      this.watcher = undefined;
    }
  }

  private enqueue(task: () => Promise<unknown>): Promise<void> {
    this.queue = this.queue.then(task).then(
      () => undefined,
      () => undefined
    );
    return this.queue;
  }

  /**
   * Processes every waiting op file in one workspace folder and
   * returns the outcome records (also appended to ops-result.jsonl).
   * Exposed for tests and for the startup scan.
   */
  public async processOpsInFolder(folderFsPath: string): Promise<OpProcessRecord[]> {
    const opsDir = path.join(folderFsPath, ...OPS_DIR_PARTS);
    let names: string[];
    try {
      names = fs.readdirSync(opsDir);
    } catch {
      return [];
    }
    const opFiles = names
      .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
      .sort();
    const folder: vscode.WorkspaceFolder = {
      uri: vscode.Uri.file(folderFsPath),
      name: path.basename(folderFsPath),
      index: 0,
    };
    const records: OpProcessRecord[] = [];
    for (const opFile of opFiles) {
      const record = await this.processOpFile(folder, opsDir, opFile);
      records.push(record);
      this.appendResult(folderFsPath, record);
      try {
        fs.unlinkSync(path.join(opsDir, opFile));
      } catch {
        // Already gone (e.g. a racing scan); the record stands.
      }
    }
    return records;
  }

  private appendResult(folderFsPath: string, record: OpProcessRecord): void {
    try {
      const dir = path.join(folderFsPath, '.structmap');
      fs.mkdirSync(dir, { recursive: true });
      ensureStructMapGitignore(dir);
      fs.appendFileSync(
        path.join(dir, OPS_RESULT_FILE),
        JSON.stringify(record) + '\n',
        'utf8'
      );
    } catch {
      // The result log is the agent's confirmation channel; losing
      // it must not break op processing itself.
    }
  }

  private async processOpFile(
    folder: vscode.WorkspaceFolder,
    opsDir: string,
    opFile: string
  ): Promise<OpProcessRecord> {
    const base: OpProcessRecord = {
      at: new Date().toISOString(),
      opFile,
      result: 'failed',
    };
    try {
      if (fs.statSync(path.join(opsDir, opFile)).size > MAX_OPS_FILE_BYTES) {
        return { ...base, reason: 'too-large' };
      }
    } catch {
      return { ...base, reason: 'unreadable' };
    }
    let text: string;
    try {
      text = fs.readFileSync(path.join(opsDir, opFile), 'utf8');
    } catch {
      return { ...base, reason: 'unreadable' };
    }
    const op = parseAgentOp(text);
    if (!op) {
      return { ...base, reason: 'invalid-op' };
    }
    base.op = op.op;
    base.file = op.file;
    if (!isSafeRelativePath(op.file)) {
      return { ...base, reason: 'invalid-file-path' };
    }

    const target: LedgerTarget = { folder, relativePath: op.file };
    const resolved = this.resolveTree(folder, op);
    if (!resolved.tree) {
      return { ...base, reason: resolved.failure };
    }
    const tree = resolved.tree;

    const loadState = this.deps.ledgerStore.getLedgerLoadStateByTarget(target);
    if (loadState.status === 'unreadable') {
      // A ledger file exists but cannot be read (oversized,
      // malformed, or recorded for a different file). It is never
      // overwritten: the op fails and the file is left as it was,
      // so its pins and label sequence survive until the file is
      // repaired or removed by hand.
      return { ...base, reason: 'ledger-unreadable' };
    }
    let ledger: LabelLedger;
    if (loadState.status === 'loaded') {
      ledger = loadState.ledger;
    } else {
      if (op.op !== 'pin.add') {
        return { ...base, reason: 'pin-not-found' };
      }
      ledger = createLedger(op.file, tree.sourceFormat);
    }

    const outcome: OpOutcome = applyAgentOp(ledger, tree.root, op);
    if (outcome.result === 'applied') {
      this.deps.ledgerStore.saveLedgerByTarget(target, ledger);
      if (outcome.label) {
        base.label = outcome.label;
      }
      // Publish the new state: refresh the tree (which rewrites the
      // snapshot when this file is on screen) and write the target
      // file's snapshot directly so it is current either way.
      this.deps.ledgerStore.writeSnapshotForTree(target, tree, ledger);
      this.deps.refresh();
      if (op.op === 'pin.add' && this.deps.onAgentPinAdded) {
        this.deps.onAgentPinAdded(target, outcome.label);
      }
      return { ...base, result: 'applied' };
    }
    if ('label' in op) {
      base.label = op.label;
    }
    return { ...base, result: outcome.result, reason: outcome.reason };
  }

  /**
   * Resolves the current tree for an op's target file: the live
   * tree when the provider is showing that document, otherwise a
   * fresh parse of the on-disk content with the user's settings.
   */
  private resolveTree(
    folder: vscode.WorkspaceFolder,
    op: AgentOp
  ): { tree: StructTree; failure?: undefined } | { tree?: undefined; failure: string } {
    const fsPath = path.join(folder.uri.fsPath, op.file);
    const live = this.deps.getLiveTree();
    if (live && live.document.uri && live.document.uri.fsPath === fsPath) {
      return { tree: live.tree };
    }
    let content: string;
    try {
      content = fs.readFileSync(fsPath, 'utf8');
    } catch {
      return { failure: 'target-not-found' };
    }
    const config = vscode.workspace?.getConfiguration
      ? vscode.workspace.getConfiguration('structmap', vscode.Uri.file(fsPath))
      : undefined;
    const maxFileSizeMB = clampMaxFileSizeMB(
      config ? config.get<number>('maxFileSizeMB', 5) : 5
    );
    const maxArrayItems = clampMaxArrayItems(
      config ? config.get<number>('maxArrayItems', 50) : 50
    );
    const customMappings = config
      ? config.get<Record<string, string>>('customMappings')
      : undefined;
    const result = this.deps.structMapService.build(
      fsPath,
      content,
      maxFileSizeMB,
      maxArrayItems,
      customMappings
    );
    if (!isParseSuccess(result)) {
      return { failure: 'parse-error' };
    }
    return { tree: result.tree };
  }
}
