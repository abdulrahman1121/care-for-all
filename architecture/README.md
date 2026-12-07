# Architecture

This folder shows what CareForAll does with data: where it enters, how it moves, where it is stored, who can read or write it, and what happens when something fails. It is written in [Mermaid](https://mermaid.js.org/) so it renders on GitHub and diffs cleanly in git.

| File | What it covers |
| --- | --- |
| [`data-flow.md`](data-flow.md) | System overview, the key flows as sequence diagrams, the data model (ERD), and the failure answers of the backend. |
| [`changes.md`](changes.md) | Dated log of architecture changes: what changed, why, and the Decisions Log entry in `CLAUDE.md`. |

## Status labels

Every component and flow is marked with one of:

- **built**: on `main`, running.
- **built on branch**: code exists and is tested on a feature branch that is not merged yet. Becomes **built** when the branch merges.
- **planned**: decided or discussed, not written. Drawn with dashed lines, never as if it exists.

## How to update this folder

1. In the same commit or pull request as any change that affects data flow (a new collection, endpoint, rule, or service), update the diagrams and add a line to `changes.md`.
2. Check the diagrams against the real code, `firestore.rules` and the data model, not against memory.
3. When something planned gets built, change its label and its line style.
4. Keep each diagram about one thing. Split a diagram instead of making it huge.
