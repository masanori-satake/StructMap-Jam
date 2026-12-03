import * as crypto from 'crypto';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

/**
 * Bundled skill install / update. The `structmap-jam` skill ships
 * inside the extension (`.agents/skills/structmap-jam/` in the
 * package) and is deployed into the user's personal skill folders:
 *   ~/.agents/skills/structmap-jam/   (GitHub Copilot)
 *   ~/.kiro/skills/structmap-jam/     (Kiro)
 * Personal deployment means the skill works in every workspace and
 * is updated in exactly one place. A manifest in each skills root
 * (.structmap-jam-manifest.json) records the deployed version and
 * file hashes so an extension update can refresh an unmodified
 * skill automatically, and ask before overwriting a skill the user
 * edited. This mirrors the WhatAbout-Jam deployment mechanism.
 */

export const SKILL_NAME = 'structmap-jam';

interface Manifest {
  version: string;
  files: Record<string, string>; // skills-root-relative path -> sha256
}

const MANIFEST_NAME = '.structmap-jam-manifest.json';

function hash(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The personal skill folders the supported agents read. */
export function personalSkillsRoots(): vscode.Uri[] {
  const home = os.homedir();
  return [
    vscode.Uri.file(path.join(home, '.agents', 'skills')),
    vscode.Uri.file(path.join(home, '.kiro', 'skills')),
  ];
}

function manifestUri(skillsRoot: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(skillsRoot, MANIFEST_NAME);
}

async function readManifest(
  skillsRoot: vscode.Uri
): Promise<Manifest | null> {
  try {
    const bytes = await vscode.workspace.fs.readFile(manifestUri(skillsRoot));
    const parsed = JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const m = parsed as Record<string, unknown>;
    if (typeof m.version !== 'string') return null;
    if (typeof m.files !== 'object' || m.files === null) return null;
    for (const v of Object.values(m.files)) {
      if (typeof v !== 'string') return null;
    }
    return { version: m.version, files: m.files as Record<string, string> };
  } catch {
    return null;
  }
}

/** Manifest file lists are data, not truth: a manifest planted in a
 * skills folder could name paths outside the deployment. Only plain
 * relative paths with no traversal segments are ever read or
 * deleted. */
function isSafeSkillRel(rel: string): boolean {
  if (!rel || rel.includes('\\') || rel.startsWith('/')) return false;
  return rel
    .split('/')
    .every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/** Uri of the bundled skill directory inside the installed extension. */
export function bundledSkillDir(extensionUri: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(extensionUri, '.agents', 'skills', SKILL_NAME);
}

async function listBundled(
  extensionUri: vscode.Uri
): Promise<{ rel: string; content: string }[]> {
  const out: { rel: string; content: string }[] = [];
  const dir = bundledSkillDir(extensionUri);
  const entries = await vscode.workspace.fs.readDirectory(dir);
  for (const [file, type] of entries) {
    if (type !== vscode.FileType.File) continue;
    const bytes = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(dir, file)
    );
    out.push({
      rel: `${SKILL_NAME}/${file}`,
      content: Buffer.from(bytes).toString('utf8'),
    });
  }
  return out;
}

/**
 * Whether deploying `files` over what is already on disk would change
 * any skill file. `existing` maps a skills-root-relative path to its
 * current content, or null when the file is not there.
 *
 * Only the skill files themselves count: the deployment manifest is
 * bookkeeping, so its version field changing on its own (an extension
 * update that ships identical skill files) is no reason to ask the
 * user for a reload — agents never read the manifest.
 */
export function deploymentChangesFiles(
  files: { rel: string; content: string }[],
  existing: Map<string, string | null>
): boolean {
  return files.some((f) => existing.get(f.rel) !== f.content);
}

async function deployToRoot(
  skillsRoot: vscode.Uri,
  extensionUri: vscode.Uri,
  version: string
): Promise<boolean> {
  const files = await listBundled(extensionUri);
  // Read what is already deployed before writing, so the caller can
  // tell whether this deployment actually changed any skill file.
  // Every file is still (re)written below, exactly as before.
  const existing = new Map<string, string | null>();
  for (const f of files) {
    const target = vscode.Uri.joinPath(skillsRoot, ...f.rel.split('/'));
    try {
      const bytes = await vscode.workspace.fs.readFile(target);
      existing.set(f.rel, Buffer.from(bytes).toString('utf8'));
    } catch {
      existing.set(f.rel, null);
    }
  }
  const changed = deploymentChangesFiles(files, existing);
  const manifest: Manifest = { version, files: {} };
  for (const f of files) {
    const target = vscode.Uri.joinPath(skillsRoot, ...f.rel.split('/'));
    await vscode.workspace.fs.writeFile(
      target,
      Buffer.from(f.content, 'utf8')
    );
    manifest.files[f.rel] = hash(f.content);
  }
  await vscode.workspace.fs.writeFile(
    manifestUri(skillsRoot),
    Buffer.from(JSON.stringify(manifest, null, 2), 'utf8')
  );
  return changed;
}

/**
 * Deploy (or overwrite) the bundled skill in every personal root.
 * Returns true when the deployment actually changed at least one
 * skill file in at least one root (a fresh install, or new content);
 * false when everything deployed was already byte-identical.
 */
export async function deploySkills(
  extensionUri: vscode.Uri,
  version: string,
  roots: vscode.Uri[] = personalSkillsRoots()
): Promise<boolean> {
  let changed = false;
  for (const root of roots) {
    if (await deployToRoot(root, extensionUri, version)) changed = true;
  }
  return changed;
}

export type SkillsState =
  | { kind: 'notInstalled' }
  | { kind: 'current' }
  | { kind: 'updateAvailable'; modified: boolean };

export async function checkSkills(
  bundledVersion: string,
  roots: vscode.Uri[] = personalSkillsRoots()
): Promise<SkillsState> {
  let anyManifest = false;
  let needsDeploy = false;
  let modified = false;
  for (const root of roots) {
    const manifest = await readManifest(root);
    if (!manifest) {
      needsDeploy = true;
      continue;
    }
    anyManifest = true;
    if (manifest.version !== bundledVersion) needsDeploy = true;
    for (const [rel, expected] of Object.entries(manifest.files)) {
      if (!isSafeSkillRel(rel)) {
        modified = true;
        break;
      }
      try {
        const bytes = await vscode.workspace.fs.readFile(
          vscode.Uri.joinPath(root, ...rel.split('/'))
        );
        if (hash(Buffer.from(bytes).toString('utf8')) !== expected) {
          modified = true;
          break;
        }
      } catch {
        modified = true;
        break;
      }
    }
    if (modified) break;
  }
  if (!anyManifest) return { kind: 'notInstalled' };
  if (needsDeploy) return { kind: 'updateAvailable', modified };
  return { kind: 'current' };
}

/**
 * Remove the deployed skill from every personal root. VS Code gives
 * extensions no uninstall hook, so this is the manual pre-uninstall
 * cleanup. Only files that are verifiably ours are deleted (hash
 * match against the deployment manifest or the bundled copy);
 * edited files are kept and reported unless `force` is set. Other
 * people's skills in the same folders are never touched.
 */
export async function removeSkills(
  extensionUri: vscode.Uri,
  force: boolean,
  roots: vscode.Uri[] = personalSkillsRoots()
): Promise<{ deleted: number; keptModified: string[] }> {
  const bundled = await listBundled(extensionUri);
  const bundledHash = new Map(
    bundled.map((f) => [f.rel, hash(f.content)] as const)
  );
  let deleted = 0;
  const keptModified: string[] = [];
  for (const root of roots) {
    const manifest = await readManifest(root);
    let allRemoved = true;
    const rels = new Set(
      [...bundledHash.keys(), ...Object.keys(manifest?.files ?? {})].filter(
        (r) => r.startsWith(`${SKILL_NAME}/`)
      )
    );
    for (const rel of rels) {
      if (!isSafeSkillRel(rel)) continue;
      const uri = vscode.Uri.joinPath(root, ...rel.split('/'));
      let content: string;
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        content = Buffer.from(bytes).toString('utf8');
      } catch {
        continue;
      }
      const ours =
        manifest?.files[rel] === hash(content) ||
        bundledHash.get(rel) === hash(content);
      if (!ours && !force) {
        keptModified.push(rel);
        allRemoved = false;
        continue;
      }
      await vscode.workspace.fs.delete(uri);
      deleted += 1;
    }
    try {
      await vscode.workspace.fs.delete(vscode.Uri.joinPath(root, SKILL_NAME), {
        recursive: false,
      });
    } catch {
      // Not empty or already gone; leave it.
    }
    if (allRemoved) {
      try {
        await vscode.workspace.fs.delete(manifestUri(root));
      } catch {
        // Already gone.
      }
    }
  }
  return { deleted, keptModified };
}
