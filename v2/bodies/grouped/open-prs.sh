#!/usr/bin/env bash
# Opens the grouped 2.0 pull requests on doctor-io/homeio (base main, which is 2.0 now) from lucasromanomr's branches.
set -euo pipefail
RAW=https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/bodies/grouped
open_pr() { # branch body title
  if gh pr list -R doctor-io/homeio --head "$1" --state open --json number -q '.[0].number' | grep -q .; then
    echo "already open: $1"; return; fi
  curl -fsSL "$RAW/$2" -o "/tmp/$2"
  gh pr create -R doctor-io/homeio -B main -H "lucasromanomr:$1" -t "$3" -F "/tmp/$2"
}
open_pr fix/2.0-interface-language            interface-language.md "feat(i18n): the interface follows the Language setting"
open_pr fix/2.0-build-and-upgrade             build-and-upgrade.md  "build: TypeScript 7, and a safer update from 1.12"
open_pr feature/2.0-system-monitor-and-backups system.md            "feat(system): disk health alerts, a fuller process list and backup options"
open_pr fix/2.0-mobile-and-visual             mobile-and-visual.md  "fix(shell): fit 2.0 to phones and tablets, with continuous corners"
open_pr feature/2.0-network-and-files         network-and-files.md  "feat: SMB sharing fixes, main connection and Wi-Fi, network paths and media playback in Files"
gh pr list -R doctor-io/homeio --author lucasromanomr --state open
