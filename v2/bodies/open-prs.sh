#!/usr/bin/env bash
# Opens the 2.0 pull requests on doctor-io/homeio (base v2.0) from lucasromanomr's branches.
set -euo pipefail
RAW=https://raw.githubusercontent.com/lucasromanomr/homeio/docs/upstream-pr-screenshots/v2/bodies
open_pr() { # branch body title
  if gh pr list -R doctor-io/homeio --head "$1" --state open --json number -q '.[0].number' | grep -q .; then
    echo "already open: $1"; return; fi
  curl -fsSL "$RAW/$2" -o "/tmp/$2"
  gh pr create -R doctor-io/homeio -B v2.0 -H "lucasromanomr:$1" -t "$3" -F "/tmp/$2"
}
open_pr fix/2.0-interface-language     interface-language.md     "feat(i18n): the interface follows the Language setting"
open_pr feature/2.0-typescript-7       typescript-7.md           "build: TypeScript 7 (native compiler)"
open_pr feature/2.0-disk-health-alerts disk-health-alerts.md     "feat(system): notify when a disk fails SMART or runs too hot"
open_pr feature/2.0-process-monitor    process-monitor.md        "feat(system): faster, fuller process list in Monitor"
open_pr feature/2.0-backup-options     backup-options.md         "feat(backups): choose what a backup holds, skip folders, run and cancel in the background"
open_pr fix/2.0-mobile-polish          mobile-polish.md          "fix(shell): fit 2.0 to phones and tablets"
open_pr fix/2.0-upgrade-from-1.12      upgrade-from-1.12.md      "fix(update): keep the accent and back up the database when upgrading from 1.12"
open_pr fix/2.0-appearance-narrow-wrap appearance-narrow-wrap.md "fix(settings): Appearance options wrap on narrow screens"
open_pr fix/2.0-network-shares         network-shares.md         "fix(sharing): shared folders publish, open and survive restarts"
open_pr feature/2.0-squircle           squircle.md               "feat(ui): continuous squircle corners"
open_pr feature/2.0-network-primary    network-primary.md        "feat(network): choose the main connection and manage Wi-Fi from Settings"
open_pr feature/2.0-media-playback     media-playback.md         "feat(files): play any video and song in the page, converting with ffmpeg when needed"
open_pr feature/2.0-copy-network-path  copy-network-path.md      "feat(files): copy the network address of a shared folder"
gh pr list -R doctor-io/homeio --author lucasromanomr --state open
