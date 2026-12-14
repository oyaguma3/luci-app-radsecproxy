# Changelog

All notable changes to luci-app-radsecproxy are listed here.

## [0.2.0] - 2026-12-14

### Added

- **Quick Setup** page for a common layout: access points send RADIUS over
  UDP to the router, which forwards everything to one or two upstream RadSec
  (TLS) servers. It creates the TLS block, client, servers and realm `*` in
  one step, can generate a random shared secret, checks that the private key
  matches the certificate, and can start radsecproxy with autostart enabled.
  It is offered only while no client, server or realm exists.
- **Certificates**: create a private key (EC P-256 by default, EC P-384,
  RSA 2048/3072/4096) and a certificate signing request on the router, so
  that the key never leaves it. Requests are stored in
  `/etc/radsecproxy/csr/` and listed with their key and, once uploaded, the
  signed certificate.
- **Overview**: the configuration file generated at the last start, with
  shared secrets and key passphrases hidden until shown; the connection
  state of each server and the latest radsecproxy messages from the system
  log; warnings printed by `radsecproxy -p` are highlighted with hints.
- Client and server dialogs note shared secrets of 10 characters or fewer on
  UDP and TCP blocks, which radsecproxy warns about.

### Changed

- The rpcd plugin rejects values containing control characters before
  checking them against patterns.
- New rpcd methods: `getLog` (read), `createKey` and `getKeyJob` (write).
  Existing LuCI sessions can use them after the upgrade; reload open pages.

### Documentation

- README: quick setup, key and CSR creation, upgrading, and the fact that
  entries of list fields cannot be edited in place (LuCI dynamic lists).

## [0.1.0] - 2026-12-14

First release: pages for global options, TLS, certificates, rewrites,
clients, servers and realms; overview with service control and
configuration check; Japanese translation.
