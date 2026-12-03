import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  bundledSkillDir,
  checkSkills,
  deploySkills,
  deploymentChangesFiles,
  personalSkillsRoots,
  removeSkills,
  SKILL_NAME,
} from '../../vscode/skills/skillDeployment';
import { maybeOfferBundledSkill } from '../../vscode/skills/registerSkillCommands';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-skills-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

function extensionUri(): vscode.Uri {
  const ext = vscode.extensions.getExtension('masanori-satake.structmap-solo');
  assert.ok(ext, 'the extension under test should be present');
  return ext.extensionUri;
}

suite('Bundled skill deployment', () => {
  let rootA: string;
  let rootB: string;
  let roots: vscode.Uri[];

  setup(() => {
    rootA = makeTempDir();
    rootB = makeTempDir();
    roots = [vscode.Uri.file(rootA), vscode.Uri.file(rootB)];
  });

  teardown(() => {
    removeTempDir(rootA);
    removeTempDir(rootB);
  });

  test('personal skills roots are the .agents and .kiro skill folders', () => {
    const personal = personalSkillsRoots().map((uri) =>
      uri.fsPath.split(path.sep).join('/')
    );
    assert.strictEqual(personal.length, 2);
    assert.ok(personal[0].endsWith('/.agents/skills'));
    assert.ok(personal[1].endsWith('/.kiro/skills'));
  });

  test('the bundled skill ships inside the extension package', () => {
    const dir = bundledSkillDir(extensionUri());
    const skillFile = path.join(dir.fsPath, 'SKILL.md');
    assert.ok(fs.existsSync(skillFile), 'bundled SKILL.md should exist');
    const content = fs.readFileSync(skillFile, 'utf8');
    assert.ok(content.includes(`name: ${SKILL_NAME}`));
  });

  test('empty roots report notInstalled', async () => {
    const state = await checkSkills('1.9.12', roots);
    assert.strictEqual(state.kind, 'notInstalled');
  });

  test('deploy writes the skill and a manifest into every root', async () => {
    await deploySkills(extensionUri(), '1.9.12', roots);
    const bundled = fs.readFileSync(
      path.join(bundledSkillDir(extensionUri()).fsPath, 'SKILL.md'),
      'utf8'
    );
    for (const root of [rootA, rootB]) {
      const deployed = path.join(root, SKILL_NAME, 'SKILL.md');
      assert.ok(fs.existsSync(deployed), `deployed SKILL.md in ${root}`);
      assert.strictEqual(fs.readFileSync(deployed, 'utf8'), bundled);
      const manifest = JSON.parse(
        fs.readFileSync(path.join(root, '.structmap-jam-manifest.json'), 'utf8')
      ) as { version: string; files: Record<string, string> };
      assert.strictEqual(manifest.version, '1.9.12');
      assert.ok(manifest.files[`${SKILL_NAME}/SKILL.md`]);
    }
    const state = await checkSkills('1.9.12', roots);
    assert.strictEqual(state.kind, 'current');
  });

  test('a version change reports updateAvailable, unmodified', async () => {
    await deploySkills(extensionUri(), '1.9.12', roots);
    const state = await checkSkills('2.0.0', roots);
    assert.strictEqual(state.kind, 'updateAvailable');
    if (state.kind === 'updateAvailable') {
      assert.strictEqual(state.modified, false);
    }
  });

  test('an edited deployment is flagged modified when an update is pending', async () => {
    await deploySkills(extensionUri(), '1.9.12', roots);
    fs.appendFileSync(
      path.join(rootA, SKILL_NAME, 'SKILL.md'),
      '\nuser edit\n',
      'utf8'
    );
    // With no update pending the edit is left alone (current); once a
    // new bundled version exists, the edit must be reported so the
    // flow can ask before overwriting.
    const settled = await checkSkills('1.9.12', roots);
    assert.strictEqual(settled.kind, 'current');
    const pending = await checkSkills('2.0.0', roots);
    assert.strictEqual(pending.kind, 'updateAvailable');
    if (pending.kind === 'updateAvailable') {
      assert.strictEqual(pending.modified, true);
    }
  });

  test('remove deletes an untouched deployment and its manifest only', async () => {
    await deploySkills(extensionUri(), '1.9.12', roots);
    // A foreign skill sharing the same root must never be touched.
    const foreign = path.join(rootA, 'someone-elses-skill');
    fs.mkdirSync(foreign, { recursive: true });
    fs.writeFileSync(path.join(foreign, 'SKILL.md'), 'not ours', 'utf8');

    const res = await removeSkills(extensionUri(), false, roots);
    assert.strictEqual(res.deleted, 2);
    assert.deepStrictEqual(res.keptModified, []);
    for (const root of [rootA, rootB]) {
      assert.ok(!fs.existsSync(path.join(root, SKILL_NAME, 'SKILL.md')));
      assert.ok(!fs.existsSync(path.join(root, '.structmap-jam-manifest.json')));
    }
    assert.ok(fs.existsSync(path.join(foreign, 'SKILL.md')));
  });

  test('remove keeps edited files without force and deletes them with force', async () => {
    await deploySkills(extensionUri(), '1.9.12', roots);
    fs.appendFileSync(
      path.join(rootB, SKILL_NAME, 'SKILL.md'),
      '\nuser edit\n',
      'utf8'
    );
    const kept = await removeSkills(extensionUri(), false, roots);
    assert.deepStrictEqual(kept.keptModified, [`${SKILL_NAME}/SKILL.md`]);
    assert.ok(fs.existsSync(path.join(rootB, SKILL_NAME, 'SKILL.md')));
    assert.ok(
      fs.existsSync(path.join(rootB, '.structmap-jam-manifest.json')),
      'manifest stays while edited files are kept'
    );

    const forced = await removeSkills(extensionUri(), true, roots);
    assert.strictEqual(forced.deleted, 1);
    assert.ok(!fs.existsSync(path.join(rootB, SKILL_NAME, 'SKILL.md')));
    assert.ok(!fs.existsSync(path.join(rootB, '.structmap-jam-manifest.json')));
  });

  test('deploymentChangesFiles is false when every file is identical', () => {
    const files = [{ rel: `${SKILL_NAME}/SKILL.md`, content: 'same' }];
    const existing = new Map<string, string | null>([
      [`${SKILL_NAME}/SKILL.md`, 'same'],
    ]);
    assert.strictEqual(deploymentChangesFiles(files, existing), false);
    assert.strictEqual(deploymentChangesFiles([], existing), false);
  });

  test('deploymentChangesFiles is true for a missing or differing file', () => {
    const files = [{ rel: `${SKILL_NAME}/SKILL.md`, content: 'new' }];
    assert.strictEqual(
      deploymentChangesFiles(
        files,
        new Map<string, string | null>([[`${SKILL_NAME}/SKILL.md`, null]])
      ),
      true
    );
    assert.strictEqual(
      deploymentChangesFiles(
        files,
        new Map<string, string | null>([[`${SKILL_NAME}/SKILL.md`, 'old']])
      ),
      true
    );
  });

  test('deploy reports a change only when a skill file actually changes', async () => {
    // Fresh install writes the skill files.
    assert.strictEqual(await deploySkills(extensionUri(), '1.9.12', roots), true);
    // Redeploying byte-identical content changes nothing, even under a
    // new version: only the manifest's version field moves, and agents
    // never read the manifest, so no reload prompt may follow.
    assert.strictEqual(await deploySkills(extensionUri(), '1.9.12', roots), false);
    assert.strictEqual(await deploySkills(extensionUri(), '2.0.0', roots), false);
    // Restoring an edited file changes its content again.
    fs.appendFileSync(
      path.join(rootA, SKILL_NAME, 'SKILL.md'),
      '\nuser edit\n',
      'utf8'
    );
    assert.strictEqual(await deploySkills(extensionUri(), '2.0.0', roots), true);
  });

  test('the offer flow is inert in a context without activation state', async () => {
    const bare = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    await maybeOfferBundledSkill(bare);
  });
});
