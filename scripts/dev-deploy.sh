#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Copy the package files straight to a test device for quick iteration,
# without building an apk. Do not use this on production devices.
#
# Usage: DEV_HOST=<ssh host> scripts/dev-deploy.sh
#
# htdocs/ is copied to /www and root/ to /. Only regular files are sent, so
# the modes and owners of existing directories on the device are left alone.
set -eu

host="${DEV_HOST:?set DEV_HOST to the SSH host of the test device}"
pkg="$(cd "$(dirname "$0")/../luci-app-radsecproxy" && pwd)"

send() {
	src="$1"
	dst="$2"
	(cd "$src" && find . -type f -print | tar -cf - -T -) |
		ssh "$host" "tar -C '$dst' -xof -"
}

send "$pkg/htdocs" /www
send "$pkg/root" /

# Pick up menu and ACL changes, and drop LuCI's cached menu index and modules.
ssh "$host" 'rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache; service rpcd reload'

echo "Deployed to $host"
