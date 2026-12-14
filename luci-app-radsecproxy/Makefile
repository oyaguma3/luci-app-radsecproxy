# SPDX-License-Identifier: Apache-2.0

include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI support for radsecproxy
LUCI_DESCRIPTION:=Web interface to configure the radsecproxy RADIUS/RadSec proxy \
	through its UCI configuration.
LUCI_DEPENDS:=+luci-base +radsecproxy +openssl-util
LUCI_PKGARCH:=all
LUCI_URL:=https://github.com/oyaguma3/luci-app-radsecproxy
LUCI_MAINTAINER:=luci-app-radsecproxy project

PKG_VERSION:=0.2.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
# Give the translation packages (luci-i18n-radsecproxy-*) the same version
# instead of one derived from the git history of po/.
PKG_PO_VERSION:=$(PKG_VERSION)-r$(PKG_RELEASE)

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
