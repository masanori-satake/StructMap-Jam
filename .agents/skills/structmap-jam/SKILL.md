---
name: structmap-jam
description: Read StructMap-Jam's labelled structure tree and exchange pins with the user. Use when the user refers to StructMap pins or labels (like "pin B"), or asks you to review, discuss, or point at parts of a document's structure (Markdown headings, YAML/JSON keys, XML, TOML, NDJSON, Env).
---

# StructMap Jam — share a document's structure by labels

The user views a document's structure (Markdown headings, YAML/JSON keys, and other formats) as a tree in the StructMap-Jam VS Code extension. Both of you can pin nodes in that tree. Every pin carries a label (A, B, C…), an owner (`human` or `agent`), a status, and an optional note, so the conversation can point at structure by label instead of describing locations in words.

The extension is the only writer of the pin data. You read a snapshot it publishes, and you request changes through operation files; you never edit the pin data directly.

## Reading the snapshot

For each structured file the user works with, the extension writes a snapshot to `.structmap/snapshot/` in the workspace root. The file name is `<hash>-<file base name>.md`; identify the right one by the `- File:` line in its header, not by the file name.

```text
# StructMap snapshot

- File: docs/spec.md
- Format: markdown
- Generated: 2026-12-03T00:00:00.000Z
- Source modified: 2026-12-03T00:00:00.000Z

## Tree

```
spec.md
├─ [A] Content (Markdown) (pin: human, open)
│     note: Please rework this section
├─ [B] Frontmatter (YAML) (pin: agent, open)
└─ Design : object
```

## Pins

- A: path=["docs/spec.md", "Content (Markdown)"], occurrence=0, owner=human, status=open
  note: Please rework this section
- B: path=["docs/spec.md", "Frontmatter (YAML)"], occurrence=0, owner=agent, status=open

## Retired labels

- C: anchor-gone (2026-12-03T00:00:00.000Z)
```

How to read it:

- **Freshness**: compare `Source modified` with the source file's current modification time, and `Generated` with now. The extension regenerates the snapshot whenever the tree is rebuilt (edits, pin changes, applied operations). If the source file is newer than the snapshot, the snapshot may be stale: say so instead of acting on it, and re-read it after the extension catches up.
- **Tree**: the diagram sits in a fenced code block under the heading (the fence is one backtick longer than any backtick run inside the tree, so node names cannot close it early). A pin shows as a `[A]` prefix on its node, with a `(pin: <owner>, <status>)` suffix. A `note:` line under a node is that pin's note — the reason it was pinned. Node names for objects, arrays, and values carry a ` : <type>` suffix for readability; that suffix is display only, not part of the name.
- **Statuses**: `open` is an active pin. `resolvedDeclared` means you declared the pin handled earlier; the pin itself stays until the human removes it.
- **Pins section**: every active pin with its full anchor — `path` (a JSON array whose first element is the workspace-relative file path) and `occurrence` (which node, when several share the same path). This is the exact data you copy into operations. A pin marked `(anchor not found in the current tree)` no longer resolves; do not act on it.
- **Retired labels**: labels whose node disappeared (for example through an edit). A retired label is never reused within the same file. Do not refer to retired labels as if they still pointed at something.

In conversation, refer to nodes by their labels ("pin B", "the section labelled C"), and expect the user to do the same.

## Requesting changes: operation files

To add your own pin, remove your own pin, or declare a human's pin handled, drop one JSON file per operation into `.structmap/ops/` in the workspace root.

Write the file under a temporary name that starts with a dot (for example `.tmp-op-<unique>.json`) and then rename it to its final name (`op-<unique>.json`). Files whose name starts with a dot are ignored, so the extension never reads a half-written operation. Give every file a unique name; operations are applied in file-name order and each file is deleted after it is processed.

Write the file as UTF-8. A leading byte order mark (BOM) is accepted, but leaving it off is cleaner. Beware on Windows: PowerShell's `Set-Content -Encoding UTF8` always adds a BOM, so prefer `Set-Content -Encoding utf8NoBOM` (PowerShell 7) or `[IO.File]::WriteAllText($path, $json, (New-Object Text.UTF8Encoding $false))` (Windows PowerShell 5.1; give `$path` as an absolute path — .NET resolves relative paths against the process working directory, not PowerShell's current location).

### pin.add — pin a node yourself

The label is issued by the extension; never specify one.

```json
{ "op": "pin.add", "file": "docs/spec.md", "path": ["docs/spec.md", "Content (Markdown)", "Design"], "occurrence": 0, "note": "This split looks wrong" }
```

- `file` is the workspace-relative path of the target file, and `path[0]` must equal it.
- Build `path` from the snapshot: the `File:` value, then the name of each ancestor from the top level down to the target node, using the plain names (drop the ` : <type>` display suffix). When the node already has a pin, copy its `path` from the Pins section instead of rebuilding it.
- `occurrence` is the 0-based index among nodes that share the identical full path, in tree order (usually 0; it matters for repeated sibling headings or tags).
- The root node and range summary nodes (such as `[50 .. 999]`) cannot be pinned.
- `note` is optional; it is how the user understands why you pointed there, so make it count.

### pin.removeOwn — remove your own pin

```json
{ "op": "pin.removeOwn", "file": "docs/spec.md", "label": "B" }
```

Only pins you placed (`owner: agent`). There is no operation that removes a human's pin.

### pin.declareResolved — declare a human's pin handled

```json
{ "op": "pin.declareResolved", "file": "docs/spec.md", "label": "A" }
```

Use this after you have done what a human's pin asked for. It only changes the pin's status to `resolvedDeclared`; the pin stays on the board until the human reviews it and removes it.

### Checking the outcome

Every processed operation appends one JSON line to `.structmap/ops-result.jsonl` in the workspace root. Find the line whose `opFile` is your file's final name:

- `"result": "applied"` — done; for `pin.add`, the `label` field tells you the label you were issued. Re-read the snapshot to see the new state.
- `"result": "failed"` — the request could not be carried out. Reasons include `invalid-op` (the file could not be read as a well-formed operation — invalid JSON or the wrong shape; rewrite the file rather than resending it as-is), `anchor-not-found` (the node is not in the current tree — re-read the snapshot rather than guessing), `not-pinnable`, `already-pinned`, `pin-not-found`, `label-exhausted`, `pin-limit` (the file's ledger already holds the maximum number of pins), and `ledger-unreadable` (the file's ledger exists but cannot be read; it is preserved untouched — do not retry, and mention it to the user).
- `"result": "rejected"` — the request broke the ownership rules (see below).

## Ownership rules

- A pin belongs to whoever placed it. The human's pins are the human's requests and record; you cannot remove them, and no operation exists for that. The extension enforces this even if an operation file asks.
- Your own pins are yours: add them when you want the user to look at a node, remove them when they are done.
- When a human's pin is handled, declare it resolved. Removing it afterwards is the human's decision.

## Scope boundary

Editing the document itself is not part of this skill's operations. When a pin asks for a change, edit the file directly with your usual tools, then declare the pin resolved. Be aware that if an edit removes or renames a pinned node, that pin's label is retired (and listed under Retired labels in the next snapshot); mention it if it affects the conversation.

## Language

Always respond in the language the user is using, regardless of the language of these instructions or of any file contents. Write pin notes in the user's language too.
