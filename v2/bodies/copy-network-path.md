> **Depends on** two other PRs to `v2.0`: `fix/2.0-interface-language` (the i18n layer and catalogs) and `fix/2.0-network-shares` (shared folders that actually work, and the share name in the share API). This branch is stacked on both: it starts from `fix/2.0-interface-language` and merges `fix/2.0-network-shares`. **Only the last commit, `feat(files): copy the network address of a shared folder`, is new here.** Once those two are merged, the diff shrinks to that commit.

## What this PR does

Adds two entries to the menu of a folder that is shared on the network, so you can open it from another computer without typing its address:

- **Copy network path**: `smb://<address>/<share>`, for Finder, the iOS/iPadOS Files app and Linux file managers.
- **Copy Windows network path**: `\\<address>\<share>`, for Windows Explorer.

They appear wherever the shared folder is shown in Files (its own place on disk, not only under `Shared/`), on right click or touch and hold. A folder that is not shared does not get them.

**How it works**
- The address is the server's IP address, or its hostname when it has no IP yet. The share is the **share name**, not the folder's path on disk, so a folder `Media/Movies` shared as `Filmes` is copied as `smb://192.168.1.12/Filmes`.
- If the server has neither an IP nor a hostname yet, an error toast says "This server has no network address yet" and nothing is copied.
- `modules/files/components/manager/file-manager-entry-actions.ts`: new `handleCopyNetworkPath(shareName, style)`. The clipboard code (with the `execCommand` fallback for plain HTTP) moved into a small `copyText()` helper. "Copy path" uses the same helper and works as before.
- `modules/files/components/menus/file-manager-overlays.tsx`: the two menu items, shown for a single folder whose share is active.
- `modules/files/components/manager/file-manager-view.tsx` and `file-manager-dialog-layer.tsx`: pass the context folder's share name to the menu.
- Four new strings in all five catalogs (`lib/i18n/messages/*.ts`): "Copy network path", "Copy Windows network path", "Network path copied", "This server has no network address yet".

**Merging the two dependencies**
- The two dependencies both change the "Shared over network" notice in `handleShareFolder`. The merge commit keeps the network-shares wording (`smb://<address>/<share>`, or the share name when there is no address) and puts it through `t()`. The old `Shared over network: /{sharedPath}` string is replaced in the catalogs by the two new ones, translated in all five languages.

No API change, no database migration, no docs change.

## Type of change

- [ ] Bug fix
- [x] New feature
- [ ] Refactor
- [ ] Docs / chore

## Checklist

- [x] `npm run test` passes (1826 tests)
- [x] `npm run lint` passes (0 errors)
- [x] If UI change — screenshot or description of how to verify included below

Also run: `npx tsc --noEmit` and `npm run build`, both clean.

Tests: `components/desktop/__tests__/file-manager-sharing-actions.test.tsx` has two new cases. A folder `Media/Movies` shared as `Filmes` copies `smb://192.168.1.12/Filmes` and `\\192.168.1.12\Filmes`; a folder that is not shared has no "Copy network path" item.

How to verify:
1. In Files, right click a folder (or touch and hold it) and pick **Share on the network**.
2. Right click it again: the menu now has **Copy network path** and **Copy Windows network path**.
3. Pick each one and paste. You get `smb://<server IP>/<share name>` and `\\<server IP>\<share name>`.
4. On a Mac, paste the first one in Finder › Go › Connect to Server; on Windows, paste the second one in the Explorer address bar. The shared folder opens.
5. Right click a folder that is not shared: neither item is there.
6. Switch the language in Settings › General: the two items and the "Network path copied" toast are translated.

## Screenshots (if applicable)

No screenshots; see "How to verify" above.
