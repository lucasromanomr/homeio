#!/usr/bin/env bash
# Keeps the [global] section of /etc/samba/smb.conf sane for shared folders.
#
# Home io shares folders through `net usershare`, so it never owns smb.conf,
# but it is the one that turns Samba on. Two problems found on real servers:
#
# - `guest user = nobody` is not a Samba parameter (the right one is
#   `guest account`). Every rpcd_* helper smbd spawns logs "Unknown parameter"
#   for it, and without `max log size` nothing rotates those files: one server
#   had 121 MB of that line in /var/log/samba.
# - no `max log size` / `log level`, so any repeated message grows forever.
#
# The script only renames that one parameter and adds the two logging lines
# when they are missing. Anything else in the file is left as the user wrote
# it. It runs from install.sh and update.sh and is safe to run again.
#
# Usage: samba-config.sh [path-to-smb.conf]
set -euo pipefail

CONF="${1:-/etc/samba/smb.conf}"
MAX_LOG_SIZE_KB=1000
LOG_LEVEL=1

if [[ ! -f "${CONF}" ]]; then
	exit 0
fi

tmp="$(mktemp)"
trap 'rm -f "${tmp}"' EXIT

awk -v max_log_size="${MAX_LOG_SIZE_KB}" -v log_level="${LOG_LEVEL}" '
	function lower(s) { return tolower(s) }
	function key_of(line,    k) {
		k = line
		sub(/^[ \t]*/, "", k)
		if (k ~ /^[;#]/ || index(k, "=") == 0) return ""
		k = substr(k, 1, index(k, "=") - 1)
		gsub(/[ \t]+/, " ", k)
		sub(/ $/, "", k)
		return lower(k)
	}
	# First pass: what the [global] section already has.
	FNR == NR {
		if ($0 ~ /^[ \t]*\[/) { section = lower($0); gsub(/[ \t\[\]]/, "", section); next }
		if (section == "global") {
			k = key_of($0)
			if (k == "guest account") has_guest_account = 1
			if (k == "max log size") has_max_log = 1
			if (k == "log level" || k == "debuglevel" || k == "debug level") has_log_level = 1
		}
		next
	}
	# Second pass: write it back.
	{
		if ($0 ~ /^[ \t]*\[/) {
			section = lower($0); gsub(/[ \t\[\]]/, "", section)
			print
			if (section == "global" && !added) {
				if (!has_max_log) print "   max log size = " max_log_size
				if (!has_log_level) print "   log level = " log_level
				added = 1
			}
			next
		}
		if (section == "global" && key_of($0) == "guest user") {
			if (has_guest_account) next
			line = $0
			sub(/[Gg][Uu][Ee][Ss][Tt][ \t]+[Uu][Ss][Ee][Rr]/, "guest account", line)
			print line
			has_guest_account = 1
			next
		}
		print
	}
' "${CONF}" "${CONF}" >"${tmp}"

if cmp -s "${tmp}" "${CONF}"; then
	exit 0
fi

# Keep the first original around, once; later runs change nothing.
backup="${CONF}.homeio-bak"
[[ -e "${backup}" ]] || cp -p "${CONF}" "${backup}"

if command -v testparm >/dev/null 2>&1 && ! testparm -s "${tmp}" >/dev/null 2>&1; then
	echo "samba-config: the adjusted smb.conf does not load, leaving ${CONF} unchanged" >&2
	exit 0
fi

cat "${tmp}" >"${CONF}"
echo "samba-config: updated ${CONF} (backup at ${backup})"

if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet smbd 2>/dev/null; then
	systemctl reload smbd >/dev/null 2>&1 || true
fi
