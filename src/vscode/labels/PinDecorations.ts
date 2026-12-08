import * as path from 'path';
import * as vscode from 'vscode';
import { StructNode } from '../../core';
import {
  computeSectionSpans,
  LabelPin,
  NodeLineSpan,
} from '../../core/labels';
import { NodeNavigator } from '../navigation/NodeNavigator';
import type { BuiltTreeState } from '../providers/StructMapTreeProvider';
import { LedgerStore, LedgerTarget } from './LedgerStore';

/**
 * The Jam plum (#7A2E6D) as an RGB triple, shared by every pin
 * decoration. Pins are expressed as a translucent wash of this
 * single colour over the pinned node's line range — a section,
 * not a point. A fixed RGBA colour is used rather than a theme
 * colour because no theme colour carries this hue; the alpha
 * channel lets the wash blend over both light and dark editor
 * backgrounds while staying recognisably plum in each. None of
 * WhatAbout-Jam's vocabulary is used (no gutter chips, no left
 * border, no end-of-line label text, no per-label colours), so
 * the two extensions stay visually distinct even in one editor.
 */
const PLUM_RGB = '122, 46, 109';
/** Background of a pinned node's own (heading) line. */
export const PIN_HEADING_BACKGROUND = `rgba(${PLUM_RGB}, 0.20)`;
/** Background of the remaining lines of a pinned section. */
export const PIN_SECTION_BACKGROUND = `rgba(${PLUM_RGB}, 0.08)`;
/** Background while a section pulses (jump target / new agent pin). */
export const PIN_PULSE_BACKGROUND = `rgba(${PLUM_RGB}, 0.40)`;

const DEFAULT_PULSE_DURATION_MS = 1600;

/**
 * Dependencies of the pin decoration manager, wired in command
 * registration alongside the rest of the pin layer.
 */
export interface PinDecorationDeps {
  /** The ledger store; re-resolves pins when an agent pin lands. */
  ledgerStore: LedgerStore;
  /** Finds node positions in the document text. */
  nodeNavigator: NodeNavigator;
  /** The tree provider's build event: the manager's source of truth. */
  onDidBuildTree: vscode.Event<BuiltTreeState | undefined>;
  /** Visible editors to decorate. Defaults to the window's. */
  getVisibleEditors?: () => readonly vscode.TextEditor[];
  /** Whether highlights are enabled for a document. Defaults to the `structmap.pinHighlights` setting. */
  isEnabled?: (document: vscode.TextDocument) => boolean;
  /** How long a pulse stays up. Defaults to 1600 ms. */
  pulseDurationMs?: number;
}

/** A computed section span together with the pin that owns it. */
interface SpanEntry {
  span: NodeLineSpan;
  pin: LabelPin;
}

function l10nText(message: string, ...args: Array<string | number>): string {
  return vscode.l10n?.t ? vscode.l10n.t(message, ...args) : message;
}

/**
 * Escapes free text (a pin note) for inclusion in a Markdown
 * hover: line breaks collapse to spaces and every Markdown
 * punctuation character is backslash-escaped, so a note can
 * never form a link, an image, or a command URI in the hover.
 * The hover itself is also created untrusted (see
 * buildPinHoverMessage), as a second layer.
 */
export function escapeMarkdownText(text: string): string {
  return text
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');
}

/**
 * Builds the hover shown over a pinned section: the pin's label,
 * its owner when it is the agent's, the note (escaped), and its
 * status. Only open pins are decorated, so the status line is
 * always the open state. The MarkdownString is untrusted and
 * HTML is disabled; no command URIs are ever produced.
 */
export function buildPinHoverMessage(pin: LabelPin): vscode.MarkdownString {
  const lines: string[] = [
    `**${l10nText('Pin {0}', pin.label)}**` +
      (pin.owner === 'agent' ? ` ${l10nText('(by agent)')}` : ''),
  ];
  if (pin.note) {
    lines.push(escapeMarkdownText(pin.note));
  }
  lines.push(l10nText('Open'));
  const message = new vscode.MarkdownString(lines.join('\n\n'));
  message.isTrusted = false;
  message.supportHtml = false;
  return message;
}

/**
 * Mirrors the tree's pins in the text editor as plum section
 * washes. The manager works from the same (document, tree, pin
 * resolution) triple the tree view shows — delivered through
 * the provider's onDidBuildTree event — so the editor and the
 * tree can never disagree about which parse the pins belong to.
 * Documents the pin layer does not apply to, and files without
 * open pins, receive no decorations at all.
 */
export class PinDecorationManager implements vscode.Disposable {
  /** Wash for a pinned node's own line (the stronger tier). */
  public readonly headingDecorationType: vscode.TextEditorDecorationType;
  /** Wash for the rest of a pinned section (the fainter tier). */
  public readonly sectionDecorationType: vscode.TextEditorDecorationType;
  /** Wash applied briefly when a section is jumped to or newly pinned by the agent. */
  public readonly pulseDecorationType: vscode.TextEditorDecorationType;

  private readonly deps: PinDecorationDeps;
  private readonly disposables: vscode.Disposable[] = [];
  /** The tree state the decorations currently mirror. */
  private current: BuiltTreeState | undefined;
  /** Section spans of the current state's open pins, keyed by node. */
  private spanByNode = new Map<StructNode, SpanEntry>();
  /** Editors that currently carry the wash, so it can be cleared. */
  private readonly decoratedEditors = new Set<vscode.TextEditor>();
  private pulseTimer: ReturnType<typeof setTimeout> | undefined;
  private pulseEditors: vscode.TextEditor[] = [];

  constructor(deps: PinDecorationDeps) {
    this.deps = deps;
    this.headingDecorationType = vscode.window.createTextEditorDecorationType({
      backgroundColor: PIN_HEADING_BACKGROUND,
      isWholeLine: true,
    });
    this.sectionDecorationType = vscode.window.createTextEditorDecorationType({
      backgroundColor: PIN_SECTION_BACKGROUND,
      isWholeLine: true,
    });
    this.pulseDecorationType = vscode.window.createTextEditorDecorationType({
      backgroundColor: PIN_PULSE_BACKGROUND,
      isWholeLine: true,
    });
  }

  /**
   * Subscribes to the events that can change what should be
   * decorated and applies the initial state. Called once from
   * the pin layer wiring.
   */
  public start(): void {
    this.disposables.push(
      this.deps.onDidBuildTree((state) => {
        this.current = state;
        this.refresh();
      }),
      vscode.window.onDidChangeVisibleTextEditors(() => {
        this.refresh();
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        // Edits shift lines under the retained tree; positions are
        // re-derived from the current text, so unchanged nodes keep
        // their wash in place even before the tree itself refreshes.
        if (this.current && event.document === this.current.document) {
          this.refresh();
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (
          this.current &&
          document.uri &&
          this.current.document.uri &&
          document.uri.toString() === this.current.document.uri.toString()
        ) {
          this.current = undefined;
          this.refresh();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('structmap.pinHighlights')) {
          this.refresh();
        }
      })
    );
    this.refresh();
  }

  public dispose(): void {
    this.clearPulse();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.headingDecorationType.dispose();
    this.sectionDecorationType.dispose();
    this.pulseDecorationType.dispose();
  }

  private isEnabled(document: vscode.TextDocument): boolean {
    if (this.deps.isEnabled) {
      return this.deps.isEnabled(document);
    }
    const config = vscode.workspace?.getConfiguration
      ? vscode.workspace.getConfiguration('structmap', document.uri)
      : undefined;
    return config ? config.get<boolean>('pinHighlights', true) : true;
  }

  private visibleEditors(): readonly vscode.TextEditor[] {
    return this.deps.getVisibleEditors
      ? this.deps.getVisibleEditors()
      : vscode.window.visibleTextEditors;
  }

  /**
   * Recomputes the section spans from the current tree state and
   * reapplies the wash. With no state, a disabled setting, or no
   * open pins, every wash is cleared instead.
   */
  public refresh(): void {
    this.spanByNode.clear();
    const state = this.current;
    if (!state || !state.nodePins || !this.isEnabled(state.document)) {
      this.applyWash(undefined);
      return;
    }
    const openPins = new Map<StructNode, LabelPin>();
    for (const [node, pin] of state.nodePins) {
      if (pin.status === 'open') {
        openPins.set(node, pin);
      }
    }
    if (openPins.size === 0) {
      this.applyWash(undefined);
      return;
    }
    const { document, tree } = state;
    const spans = computeSectionSpans(
      tree.root,
      openPins.keys(),
      (node) => this.deps.nodeNavigator.findNodePosition(document, node)?.line,
      document.lineCount - 1
    );
    for (const [node, span] of spans) {
      const pin = openPins.get(node);
      if (pin) {
        this.spanByNode.set(node, { span, pin });
      }
    }
    this.applyWash(document);
  }

  /**
   * Applies the two-tier wash to every visible editor showing
   * the target document, and clears it everywhere else it was
   * applied before.
   */
  private applyWash(targetDocument: vscode.TextDocument | undefined): void {
    const options = targetDocument ? this.buildOptions() : undefined;
    const editors = new Set<vscode.TextEditor>([
      ...this.visibleEditors(),
      ...this.decoratedEditors,
    ]);
    for (const editor of editors) {
      const show = options !== undefined && editor.document === targetDocument;
      try {
        editor.setDecorations(
          this.headingDecorationType,
          show ? options.heading : []
        );
        editor.setDecorations(
          this.sectionDecorationType,
          show ? options.section : []
        );
      } catch {
        // An editor closed mid-refresh must not break the rest.
        continue;
      }
      if (show) {
        this.decoratedEditors.add(editor);
      } else {
        this.decoratedEditors.delete(editor);
      }
    }
  }

  private buildOptions(): {
    heading: vscode.DecorationOptions[];
    section: vscode.DecorationOptions[];
  } {
    const heading: vscode.DecorationOptions[] = [];
    const section: vscode.DecorationOptions[] = [];
    for (const { span, pin } of this.spanByNode.values()) {
      const hoverMessage = buildPinHoverMessage(pin);
      heading.push({
        range: new vscode.Range(span.startLine, 0, span.startLine, 0),
        hoverMessage,
      });
      if (span.endLine > span.startLine) {
        section.push({
          range: new vscode.Range(span.startLine + 1, 0, span.endLine, 0),
          hoverMessage,
        });
      }
    }
    return { heading, section };
  }

  /**
   * Pulses the section of the given node once — the feedback for
   * jumping to a pinned node from the tree. Nodes without an open
   * pin (or with highlights disabled, which leaves no spans) are
   * a quiet no-op.
   */
  public pulseNode(node: StructNode): void {
    const entry = this.spanByNode.get(node);
    if (!entry || !this.current) {
      return;
    }
    this.applyPulse(this.current.document, entry.span);
  }

  /**
   * Reacts to an agent pin applied through the ops inbox: when
   * the retained tree shows the op's target file, the pin
   * resolution is refreshed from the just-saved ledger and the
   * new pin's section pulses once. Ops for other files are
   * ignored here; their wash appears the next time the tree
   * targets that file.
   */
  public handleAgentPinAdded(target: LedgerTarget, label: string): void {
    const state = this.current;
    if (!state || !state.document.uri) {
      return;
    }
    const targetFsPath = path.join(target.folder.uri.fsPath, target.relativePath);
    if (state.document.uri.fsPath !== targetFsPath) {
      return;
    }
    const nodePins = this.deps.ledgerStore.getNodePins(
      state.document,
      state.tree.root
    );
    this.current = { ...state, nodePins };
    this.refresh();
    for (const { span, pin } of this.spanByNode.values()) {
      if (pin.label === label) {
        this.applyPulse(state.document, span);
        return;
      }
    }
  }

  private applyPulse(document: vscode.TextDocument, span: NodeLineSpan): void {
    const editors = this.visibleEditors().filter(
      (editor) => editor.document === document
    );
    if (editors.length === 0) {
      return;
    }
    this.clearPulse();
    const range = new vscode.Range(span.startLine, 0, span.endLine, 0);
    for (const editor of editors) {
      try {
        editor.setDecorations(this.pulseDecorationType, [{ range }]);
      } catch {
        // Closed mid-pulse; the wash state is unaffected.
      }
    }
    this.pulseEditors = editors;
    const duration = this.deps.pulseDurationMs ?? DEFAULT_PULSE_DURATION_MS;
    this.pulseTimer = setTimeout(() => {
      this.pulseTimer = undefined;
      this.clearPulse();
    }, duration);
  }

  private clearPulse(): void {
    if (this.pulseTimer !== undefined) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = undefined;
    }
    for (const editor of this.pulseEditors) {
      try {
        editor.setDecorations(this.pulseDecorationType, []);
      } catch {
        // The editor is gone; nothing to clear.
      }
    }
    this.pulseEditors = [];
  }
}
