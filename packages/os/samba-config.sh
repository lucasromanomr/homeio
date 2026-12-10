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
# It also installs /etc/samba/homeio.conf (shipped next to this script, in
# overlay-common/etc/samba) and makes smb.conf include it as its last line.
# That file holds what shared folders need to open without errors: usershares
# enabled, guest access mapped, and a template that makes every share act as
# the owner of the files. See the comments in it.
#
# In smb.conf the script only renames that one parameter, adds the two
# logging lines when they are missing and appends the include. Anything else
# is left as the user wrote it. It runs from install.sh and update.sh and is
# safe to run again.
#
# Usage: samba-config.sh [path-to-smb.conf] [path-to-installed-homeio.conf]
set -euo pipefail

CONF="${1:-/etc/samba/smb.conf}"
HOMEIO_CONF="${2:-$(dirname "${CONF}")/homeio.conf}"
HOMEIO_CONF_SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/overlay-common/etc/samba/homeio.conf"
INCLUDE_LINE="include = ${HOMEIO_CONF}"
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

# The include goes last: homeio.conf opens with its own [global], so values
# there win over earlier ones, and nothing after it lands in its sections.
if [[ -f "${HOMEIO_CONF_SRC}" ]] && ! sed 's/[[:space:]]//g' "${tmp}" | grep -Fxq "include=${HOMEIO_CONF}"; then
	printf '\n# Added by Home io: settings for folders shared from the Files app.\n%s\n' "${INCLUDE_LINE}" >>"${tmp}"
fi

conf_changed=1
cmp -s "${tmp}" "${CONF}" && conf_changed=0
homeio_changed=0
if [[ -f "${HOMEIO_CONF_SRC}" ]] && ! cmp -s "${HOMEIO_CONF_SRC}" "${HOMEIO_CONF}" 2>/dev/null; then
	homeio_changed=1
fi

if [[ "${conf_changed}" == 0 && "${homeio_changed}" == 0 ]]; then
	exit 0
fi

# Keep the first original around, once; later runs change nothing.
backup="${CONF}.homeio-bak"
if [[ "${conf_changed}" == 1 && ! -e "${backup}" ]]; then
	cp -p "${CONF}" "${backup}"
fi

homeio_previous=""
if [[ "${homeio_changed}" == 1 ]]; then
	if [[ -f "${HOMEIO_CONF}" ]]; then
		homeio_previous="$(mktemp)"
		cp -p "${HOMEIO_CONF}" "${homeio_previous}"
	fi
	install -m 644 "${HOMEIO_CONF_SRC}" "${HOMEIO_CONF}"
fi

if command -v testparm >/dev/null 2>&1 && ! testparm -s "${tmp}" >/dev/null 2>&1; then
	echo "samba-config: the adjusted smb.conf does not load, leaving ${CONF} unchanged" >&2
	if [[ "${homeio_changed}" == 1 ]]; then
		if [[ -n "${homeio_previous}" ]]; then
			mv "${homeio_previous}" "${HOMEIO_CONF}"
		else
			rm -f "${HOMEIO_CONF}"
		fi
	fi
	exit 0
fi
[[ -n "${homeio_previous}" ]] && rm -f "${homeio_previous}"

if [[ "${conf_changed}" == 1 ]]; then
	cat "${tmp}" >"${CONF}"
	echo "samba-config: updated ${CONF} (backup at ${backup})"
fi
if [[ "${homeio_changed}" == 1 ]]; then
	echo "samba-config: installed ${HOMEIO_CONF}"
fi

if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet smbd 2>/dev/null; then
	systemctl reload smbd >/dev/null 2>&1 || true
fi
