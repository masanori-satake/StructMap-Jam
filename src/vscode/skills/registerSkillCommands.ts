import * as vscode from 'vscode';
import { checkSkills, deploySkills, removeSkills } from './skillDeployment';

/**
 * Command and first-run wiring for the bundled `structmap-jam`
 * skill, mirroring WhatAbout-Jam: on activation an up-to-date
 * deployment is left alone, an outdated unmodified one is refreshed
 * automatically, an edited one asks before being overwritten, and a
 * missing one is offered once (declining is remembered; the Install
 * command stays available regardless).
 */

const DECLINED_KEY = 'structmapJam.skillsPromptDeclined';

function l10nText(message: string, ...args: Array<string | number>): string {
  return vscode.l10n?.t ? vscode.l10n.t(message, ...args) : message;
}

function bundledVersion(context: vscode.ExtensionContext): string | undefined {
  const pkg = context.extension?.packageJSON as
    | { version?: unknown }
    | undefined;
  return pkg && typeof pkg.version === 'string' ? pkg.version : undefined;
}

/**
 * Whether the context can carry the deployment flow at all. Real
 * activation contexts always qualify; lightweight test contexts
 * (which may pass a tree view without a global state or an
 * extension URI) must see no behaviour here.
 */
function flowAvailable(context: vscode.ExtensionContext): boolean {
  if (!context.extensionUri) {
    return false;
  }
  const state = context.globalState;
  if (!state || typeof state.get !== 'function' || typeof state.update !== 'function') {
    return false;
  }
  return bundledVersion(context) !== undefined;
}

/**
 * Agents read their skills at startup, so a deployment only takes
 * effect in a fresh window. Offer the reload as soon as a deployment
 * has actually written skill files — without it, a successful install
 * looks like "installed but does not work" until the editor happens
 * to be restarted.
 */
async function offerReloadAfterSkillsDeploy(): Promise<void> {
  const reload = l10nText('Reload Window');
  const choice = await vscode.window.showInformationMessage(
    l10nText(
      'StructMap: Agents load skills at startup. To use the deployed skill, reload the window (restart the editor)'
    ),
    reload,
    l10nText('Later')
  );
  if (choice === reload) {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/**
 * State-aware deploy shared by the Install and Update commands: no
 * confirmation unless edited files would actually be overwritten,
 * and no "overwrite" wording when nothing is deployed yet.
 */
async function deployWithGuard(
  context: vscode.ExtensionContext
): Promise<void> {
  const version = bundledVersion(context);
  if (!version || !context.extensionUri) {
    return;
  }
  const state = await checkSkills(version);
  if (state.kind === 'current') {
    void vscode.window.showInformationMessage(
      l10nText('StructMap: The bundled skill is already up to date ({0})', version)
    );
    return;
  }
  if (state.kind === 'updateAvailable' && state.modified) {
    const overwrite = l10nText('Overwrite');
    const choice = await vscode.window.showWarningMessage(
      l10nText(
        'StructMap: The deployed skill has been edited. Overwrite it with the latest bundled version?'
      ),
      overwrite,
      l10nText('Cancel')
    );
    if (choice !== overwrite) return;
  }
  const deployed = await deploySkills(context.extensionUri, version);
  void vscode.window.showInformationMessage(
    state.kind === 'notInstalled'
      ? l10nText(
          'StructMap: Bundled skill deployed to your personal folders (~/.agents/skills and ~/.kiro/skills)'
        )
      : l10nText('StructMap: Bundled skill updated to the latest version')
  );
  if (deployed) await offerReloadAfterSkillsDeploy();
}

async function removeWithGuard(
  context: vscode.ExtensionContext
): Promise<void> {
  if (!context.extensionUri) {
    return;
  }
  const deleteLabel = l10nText('Delete');
  const choice = await vscode.window.showWarningMessage(
    l10nText(
      'Remove the bundled skill (structmap-jam) from your personal folders (~/.agents/skills and ~/.kiro/skills)?'
    ),
    deleteLabel,
    l10nText('Cancel')
  );
  if (choice !== deleteLabel) return;
  let res = await removeSkills(context.extensionUri, false);
  if (res.keptModified.length > 0) {
    const force = await vscode.window.showWarningMessage(
      l10nText(
        '{0} deployed skill file(s) have been edited. Delete them anyway?',
        res.keptModified.length
      ),
      deleteLabel,
      l10nText('Cancel')
    );
    if (force === deleteLabel) {
      res = await removeSkills(context.extensionUri, true);
    } else {
      void vscode.window.showInformationMessage(
        l10nText('StructMap: Kept {0} edited file(s)', res.keptModified.length)
      );
      return;
    }
  }
  void vscode.window.showInformationMessage(
    res.deleted > 0
      ? l10nText('StructMap: Bundled skill removed from your personal folders')
      : l10nText('StructMap: No bundled skill to remove')
  );
}

/**
 * Registers the bundled-skill commands:
 * `structmap-solo.installSkills`, `structmap-solo.updateSkills`
 * (the same state-aware deploy), and `structmap-solo.removeSkills`
 * (the pre-uninstall cleanup).
 */
export function registerSkillCommands(
  context: vscode.ExtensionContext
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('structmap-solo.installSkills', () =>
      deployWithGuard(context)
    ),
    vscode.commands.registerCommand('structmap-solo.updateSkills', () =>
      deployWithGuard(context)
    ),
    vscode.commands.registerCommand('structmap-solo.removeSkills', () =>
      removeWithGuard(context)
    )
  );
}

/**
 * First-run offer and silent refresh of the bundled skill, run once
 * per activation. Never throws: any failure leaves the deployment
 * exactly as it was, and the commands remain available.
 */
export async function maybeOfferBundledSkill(
  context: vscode.ExtensionContext
): Promise<void> {
  try {
    if (!flowAvailable(context)) {
      return;
    }
    const version = bundledVersion(context) as string;
    const state = await checkSkills(version);
    if (state.kind === 'updateAvailable' && !state.modified) {
      const deployed = await deploySkills(context.extensionUri, version);
      void vscode.window.showInformationMessage(
        l10nText('StructMap: Bundled skill updated to {0}', version)
      );
      if (deployed) await offerReloadAfterSkillsDeploy();
    } else if (state.kind === 'updateAvailable' && state.modified) {
      const overwrite = l10nText('Overwrite');
      const choice = await vscode.window.showWarningMessage(
        l10nText(
          'StructMap: The deployed skill has been edited. Overwrite it with the latest bundled version?'
        ),
        overwrite,
        l10nText('Skip')
      );
      if (choice === overwrite) {
        const deployed = await deploySkills(context.extensionUri, version);
        if (deployed) await offerReloadAfterSkillsDeploy();
      }
    } else if (state.kind === 'notInstalled') {
      if (context.globalState.get<boolean>(DECLINED_KEY)) {
        return;
      }
      // First run with no deployment anywhere: offer once. Declining
      // is remembered; the Install command stays available.
      const copy = l10nText('Copy');
      const choice = await vscode.window.showInformationMessage(
        l10nText(
          'StructMap: Copy the bundled skill (an instruction file for your AI agent) to the shared skill folders ~/.agents/skills and ~/.kiro/skills? It will then work in every project.'
        ),
        copy,
        l10nText('Later')
      );
      if (choice === copy) {
        const deployed = await deploySkills(context.extensionUri, version);
        void vscode.window.showInformationMessage(
          l10nText(
            'StructMap: Bundled skill deployed to your personal folders (~/.agents/skills and ~/.kiro/skills)'
          )
        );
        if (deployed) await offerReloadAfterSkillsDeploy();
      } else {
        await context.globalState.update(DECLINED_KEY, true);
      }
    }
  } catch {
    // Skill deployment must never break activation.
  }
}
