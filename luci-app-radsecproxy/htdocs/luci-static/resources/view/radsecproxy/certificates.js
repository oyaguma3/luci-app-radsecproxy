// SPDX-License-Identifier: Apache-2.0
'use strict';
'require dom';
'require ui';
'require uci';
'require radsecproxy.common as common';

/*
 * Certificates: upload and delete certificate, CRL and private key files,
 * and show their expiry, which tls block uses them and whether keys match
 * certificates. Uploads go to one temporary file; the plugin then moves the
 * file to the certificate or private key directory depending on its contents.
 */

const STATE_STYLE = {
	expired: 'color:#c00;font-weight:bold',
	expiring: 'color:#b36b00;font-weight:bold',
	valid: '',
	unknown: ''
};

const OPTION_LABELS = {
	CACertificateFile: () => _('CA certificate file'),
	certificateFile: () => _('Certificate file'),
	certificateKeyFile: () => _('Private key file')
};

/* Make an uploaded file name safe for the managed directories. */
function sanitizeName(name) {
	let n = String(name ?? '').replace(/^.*[\\/]/, '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[^A-Za-z0-9]+/, '');

	return n.substring(0, 64) || 'upload.pem';
}

/* A secondary line of text (without the help icon of cbi-value-description). */
function note(children) {
	return E('div', { 'style': 'font-size:90%;opacity:.8' }, children);
}

function expiryNode(st) {
	return E('span', { 'style': STATE_STYLE[st.key] }, [ common.expiryText(st) ]);
}

/* Certificate files whose (first) public key matches the given key file. */
function matchingCerts(files, key) {
	if (!key?.key?.pubkey)
		return [];

	return files.filter(f => f.kind === 'cert' && f.certs?.[0]?.pubkey === key.key.pubkey);
}

function describeFile(file, files) {
	switch (file.kind) {
	case 'cert': {
		const first = file.certs?.[0] ?? {};
		const nodes = [ E('div', {}, [ first.subject ?? _('Unreadable certificate') ]) ];

		if (first.issuer && first.issuer !== first.subject)
			nodes.push(note([ _('Issued by %s').format(first.issuer) ]));
		else if (first.issuer)
			nodes.push(note([ _('Self-signed') ]));

		if (file.certs.length > 1)
			nodes.push(note([ _('and %d more certificates in this file').format(file.certs.length - 1) ]));

		if (file.crls > 0)
			nodes.push(note([ _('%d CRLs').format(file.crls) ]));

		return nodes;
	}

	case 'key': {
		if (file.key?.encrypted)
			return [ _('Private key (encrypted)') ];

		if (file.key?.error)
			return [ _('Private key (unreadable)') ];

		const certs = matchingCerts(files, file);

		return [
			E('div', {}, [ '%s %s'.format(_('Private key'), file.key?.description ?? '') ]),
			note([
				certs.length
					? _('Matches %s').format(certs.map(c => c.name ?? c.path).join(', '))
					: _('No stored certificate matches this key')
			])
		];
	}

	case 'crl':
		return [ _('%d CRLs').format(file.crls) ];

	default:
		return [ _('Unknown contents') ];
	}
}

return common.RadsecView.extend({
	load() {
		return Promise.all([
			common.callGetCertificates(),
			uci.load('radsecproxy')
		]);
	},

	refresh() {
		return common.callGetCertificates().then((data) => {
			this.data = data;
			dom.content(document.getElementById('radsecproxy-certs'), this.renderContents(data));
		});
	},

	/* --- Upload -------------------------------------------------------- */

	handleUpload(ev) {
		return ui.uploadFile(this.data.upload_file).then((reply) => {
			return this.importUpload(sanitizeName(reply.name), false);
		}).catch((err) => {
			/* ui.uploadFile rejects when the dialog is cancelled. */
			if (err?.message && err.message !== _('Upload has been cancelled'))
				ui.addNotification(null, E('p', err.message), 'error');
		});
	},

	importUpload(name, overwrite) {
		return common.callImportFile(name, overwrite).then((res) => {
			if (res?.exists) {
				if (confirm(_('A file named "%s" already exists. Replace it?').format(res.path)))
					return this.importUpload(name, true);

				return common.callDiscardUpload();
			}

			if (res?.error) {
				ui.addNotification(null, E('p', _('The file was not stored: %s').format(res.error)), 'error');
				return;
			}

			const used = common.tlsFileUsage()[res.path];
			const msgs = [ E('p', {}, [
				(res.kind === 'key')
					? _('The private key was stored as %s.').format(res.path)
					: _('The file was stored as %s.').format(res.path)
			]) ];

			if (overwrite && used)
				msgs.push(E('p', {}, [ _('This file is in use. Restart radsecproxy on the overview page to load it.') ]));

			ui.addTimeLimitedNotification(null, msgs, 10000, 'info');
		}).then(() => this.refresh());
	},

	/* --- Delete -------------------------------------------------------- */

	handleRemove(path, ev) {
		if (!confirm(_('Delete %s?').format(path)))
			return;

		return common.callRemoveFile(path).then((res) => {
			if (res?.error)
				ui.addNotification(null, E('p', _('The file was not deleted: %s').format(res.error)), 'error');
		}).then(() => this.refresh());
	},

	/* --- Rendering ----------------------------------------------------- */

	renderFiles(data) {
		const files = data.files.filter(f => f.managed);
		const usage = common.tlsFileUsage();

		if (!files.length)
			return E('p', {}, [ _('No files stored yet.') ]);

		const rows = files.map((f) => {
			const users = [ ...(usage[f.path] ?? []) ];

			/* Also count users from the applied configuration. */
			for (const u of f.used_by ?? [])
				if (!users.some(x => x.block === u.block && x.option === u.option))
					users.push(u);

			const expiry = (f.kind === 'cert') ? expiryNode(common.fileExpiry(f)) : '-';

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, [
					E('div', {}, [ f.name ]),
					note([ f.path ])
				]),
				E('td', { 'class': 'td left' }, describeFile(f, data.files)),
				E('td', { 'class': 'td left' }, [ expiry ]),
				E('td', { 'class': 'td left' }, users.length
					? users.map(u => E('div', {}, [ 'tls "%s": %s'.format(u.block ?? '?', OPTION_LABELS[u.option]?.() ?? u.option) ]))
					: [ '-' ]),
				E('td', { 'class': 'td right' }, [
					E('button', {
						'class': 'cbi-button cbi-button-remove',
						'disabled': users.length ? true : null,
						'style': users.length ? 'opacity:.4;cursor:not-allowed' : null,
						'title': users.length ? _('Used by a TLS block') : _('Delete'),
						'click': ui.createHandlerFn(this, 'handleRemove', f.path)
					}, [ _('Delete') ])
				])
			]);
		});

		return E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, [ _('File') ]),
				E('th', { 'class': 'th' }, [ _('Contents') ]),
				E('th', { 'class': 'th' }, [ _('Valid until') ]),
				E('th', { 'class': 'th' }, [ _('Used by') ]),
				E('th', { 'class': 'th' }, [ ' ' ])
			]),
			...rows
		]);
	},

	/* Per tls block: the referenced files and whether key and cert match. */
	renderTlsBlocks(data) {
		const blocks = uci.sections('radsecproxy', 'tls');

		if (!blocks.length)
			return E('p', {}, [ _('No TLS block is defined.') ]);

		const byPath = Object.fromEntries(data.files.map(f => [ f.path, f ]));

		return blocks.map((s) => {
			const rows = [];
			let certFile = null, keyFile = null;

			for (const opt of common.TLS_FILE_OPTIONS) {
				const path = common.effectiveValue(s, opt);
				let state;

				if (common.isEmpty(path)) {
					state = [ _('Not set') ];
				}
				else if (!byPath[path]) {
					state = [ _('Not checked: the setting is not applied yet.') ];
				}
				else if (!byPath[path].exists) {
					state = [ E('span', { 'style': STATE_STYLE.expired }, [ _('The file does not exist.') ]) ];
				}
				else {
					const f = byPath[path];

					if (opt === 'certificateKeyFile') {
						keyFile = f;
						state = (f.kind === 'key') ? describeFile(f, data.files).slice(0, 1) : [ E('span', { 'style': STATE_STYLE.expired }, [ _('Not a private key') ]) ];
					}
					else if (f.kind === 'cert') {
						if (opt === 'certificateFile')
							certFile = f;

						state = [ f.certs[0]?.subject ?? '', ' — ', expiryNode(common.fileExpiry(f)) ];
					}
					else {
						state = [ E('span', { 'style': STATE_STYLE.expired }, [ _('Not a certificate file') ]) ];
					}
				}

				rows.push(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td left', 'width': '25%' }, [ OPTION_LABELS[opt]() ]),
					E('td', { 'class': 'td left' }, [
						E('div', {}, [ common.isEmpty(path) ? '' : path ]),
						note(state)
					])
				]));
			}

			const capath = common.effectiveValue(s, 'CACertificatePath');

			if (!common.isEmpty(capath))
				rows.push(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td left' }, [ _('CA certificate directory') ]),
					E('td', { 'class': 'td left' }, [ capath, note([ _('Directories are not checked.') ]) ])
				]));

			const nodes = [ E('h4', {}, [ 'tls "%s"'.format(s.name ?? s['.name']) ]), E('table', { 'class': 'table' }, rows) ];

			if (certFile && keyFile?.key?.pubkey && certFile.certs?.[0]?.pubkey) {
				const ok = (certFile.certs[0].pubkey === keyFile.key.pubkey);

				nodes.push(E('div', { 'class': ok ? 'alert-message success' : 'alert-message error' }, [
					ok ? _('The private key matches the certificate.') : _('The private key does not match the certificate.')
				]));
			}

			return E('div', { 'style': 'margin-bottom:1.5em' }, nodes);
		});
	},

	renderContents(data) {
		return [
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Stored files') ]),
				E('p', {}, [
					_('Upload certificates, CA certificates, CRLs and private keys in PEM format. Certificates are stored in %s and private keys in %s, which is readable by root only. Private keys are never shown here.')
						.format(data.cert_dir, data.key_dir)
				]),
				E('div', {}, [
					E('button', {
						'class': 'cbi-button cbi-button-add',
						'click': ui.createHandlerFn(this, 'handleUpload')
					}, [ _('Upload file…') ])
				]),
				E('div', { 'style': 'margin-top:1em' }, [ this.renderFiles(data) ]),
				E('p', { 'style': 'font-size:90%;opacity:.8' }, [
					_('A file used by a TLS block cannot be deleted. Certificates expiring within %d days are highlighted.').format(common.EXPIRY_WARN_DAYS)
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('TLS blocks') ]),
				E('div', {}, this.renderTlsBlocks(data))
			])
		];
	},

	render([ data ]) {
		this.data = data;

		return E([], [
			E('h2', {}, [ _('RadSec Proxy') ]),
			E('div', { 'id': 'radsecproxy-certs' }, this.renderContents(data))
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
