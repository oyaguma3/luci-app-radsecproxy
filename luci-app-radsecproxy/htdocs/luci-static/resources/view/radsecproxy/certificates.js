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
 * A private key and a certificate signing request (CSR) can also be created
 * on the device, so that the key never leaves it.
 */

/* Key types for new keys (the plugin maps them to openssl options). */
const KEY_TYPES = [
	[ 'ec-p256', 'EC P-256', () => _('EC P-256 (recommended)') ],
	[ 'ec-p384', 'EC P-384', () => 'EC P-384' ],
	[ 'rsa-2048', 'RSA 2048', () => 'RSA 2048' ],
	[ 'rsa-3072', 'RSA 3072', () => 'RSA 3072' ],
	[ 'rsa-4096', 'RSA 4096', () => _('RSA 4096 (can take minutes on slow devices)') ]
];

/* The same patterns as in the plugin, which checks them again. */
const BASE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
const CN_RE = /^[A-Za-z0-9*]([A-Za-z0-9 ._:@*-]{0,62}[A-Za-z0-9._*-])?$/;
const ORG_RE = /^[A-Za-z0-9]([A-Za-z0-9 .,_&()-]{0,62}[A-Za-z0-9.)])?$/;
const DNS_RE = /^(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const IPV4_RE = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const MAX_SAN = 16;

/* Subject alternative names typed by the user: separated by spaces or commas. */
function splitSan(value) {
	return String(value ?? '').split(/[\s,]+/).filter(v => v !== '');
}

function validSan(v) {
	if (v.includes(':'))
		return /^[0-9A-Fa-f:.]+$/.test(v);

	return IPV4_RE.test(v) || (v.length <= 253 && DNS_RE.test(v) && !/^[\d.]+$/.test(v));
}

/* Key type of a CSR as a short text, e.g. "EC P-256" or "RSA 4096". */
function csrKeyType(csr) {
	if (csr.curve)
		return 'EC %s'.format(csr.curve);

	if (csr.algorithm === 'rsaEncryption' && csr.bits)
		return 'RSA %d'.format(csr.bits);

	return csr.algorithm ?? '?';
}

/* Save text as a file in the browser. */
function download(name, text) {
	const url = URL.createObjectURL(new Blob([ text ], { type: 'application/pkcs10' }));
	const a = E('a', { 'href': url, 'download': name, 'style': 'display:none' });

	document.body.appendChild(a);
	a.click();
	a.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sleep(ms) {
	return new Promise(resolve => window.setTimeout(resolve, ms));
}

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
		/* Collect a finished key job first, so that its files are listed. */
		return L.resolveDefault(common.callGetKeyJob(), { state: 'none' }).then(job => Promise.all([
			common.callGetCertificates(),
			uci.load('radsecproxy'),
			job
		]));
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
				ui.addNotification(null, E('p', {}, [ err.message ]), 'error');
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
				ui.addNotification(null, E('p', {}, [ _('The file was not stored: %s').format(res.error) ]), 'error');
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

	/* --- Create a key and CSR ------------------------------------------ */

	nameInUse(name) {
		return this.data.files.some(f => f.managed && f.name === name + '.key') ||
			(this.data.csrs ?? []).some(c => c.name === name + '.csr');
	},

	handleCreateKey(ev) {
		const host = this.data.hostname ?? '';
		const fields = {
			name: new ui.Textfield(sanitizeName(host || 'radsecproxy').replace(/\.pem$/, ''), {
				validate: (v) => {
					if (!BASE_NAME_RE.test(v))
						return _('Use letters, digits, ".", "_" and "-" (up to 60 characters).');

					return this.nameInUse(v) ? _('A key or request with this name already exists.') : true;
				}
			}),
			type: new ui.Select('ec-p256', Object.fromEntries(KEY_TYPES.map(([ k, , l ]) => [ k, l() ])), { sort: false }),
			cn: new ui.Textfield(CN_RE.test(host) ? host : '', {
				validate: v => CN_RE.test(v) || _('Use letters, digits, spaces and . _ : @ * - (up to 64 characters).')
			}),
			org: new ui.Textfield('', {
				optional: true,
				validate: v => v === '' || ORG_RE.test(v) || _('Use letters, digits, spaces and . , _ & ( ) - (up to 64 characters).')
			}),
			san: new ui.Textfield('', {
				optional: true,
				placeholder: 'radsec.example.org 192.0.2.1',
				validate: (v) => {
					const list = splitSan(v);

					if (list.length > MAX_SAN)
						return _('Up to %d names.').format(MAX_SAN);

					const bad = list.find(x => !validSan(x));

					return bad ? _('Not a host name or IP address: %s').format(bad) : true;
				}
			})
		};

		const row = (label, widget, description) => E('div', { 'class': 'cbi-value' }, [
			E('label', { 'class': 'cbi-value-title' }, [ label ]),
			E('div', { 'class': 'cbi-value-field' }, [
				widget.render(),
				description ? note([ description ]) : E([])
			])
		]);

		ui.showModal(_('Create a private key and CSR'), [
			E('p', {}, [
				_('The private key is created on this device and stored in %s; it never leaves the device. Send the certificate signing request (CSR) to your certificate authority.').format(this.data.key_dir)
			]),
			row(_('File name'), fields.name, _('The files are named <name>.key and <name>.csr.')),
			row(_('Key type'), fields.type),
			row(_('Common name (CN)'), fields.cn, _('Usually the host name of this device, or the name your certificate authority asks for.')),
			row(_('Organization (O)'), fields.org, _('Optional.')),
			row(_('Subject alternative names'), fields.san, _('Optional. Host names and IP addresses, separated by spaces or commas.')),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, [ _('Cancel') ]),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-positive',
					'click': ui.createHandlerFn(this, 'handleCreateSubmit', fields)
				}, [ _('Create') ])
			])
		]);
	},

	handleCreateSubmit(fields, ev) {
		for (const w of Object.values(fields))
			w.triggerValidation?.();

		if (Object.values(fields).some(w => w.isValid && !w.isValid()))
			return;

		const type = fields.type.getValue();
		const label = KEY_TYPES.find(([ k ]) => k === type)?.[1] ?? type;

		this.showCreating(_('Creating a %s key and a CSR. This page shows the request when it is ready.').format(label));

		return common.callCreateKey(fields.name.getValue(), type, fields.cn.getValue(),
			fields.org.getValue() ?? '', splitSan(fields.san.getValue())).then((res) => {
			if (res?.error)
				return { state: 'failed', error: res.error };

			return this.waitKeyJob();
		}).then(job => this.showJobResult(job)).catch((err) => {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, [ _('The key was not created: %s').format(err.message) ]), 'error');
		}).then(() => this.refresh());
	},

	showCreating(text) {
		ui.showModal(_('Creating the key…'), [ E('p', { 'class': 'spinning' }, [ text ]) ]);
	},

	/* Wait until the key job is no longer running. */
	waitKeyJob() {
		return common.callGetKeyJob().then((job) => {
			if (job?.state === 'running')
				return sleep(1000).then(() => this.waitKeyJob());

			return job;
		});
	},

	showJobResult(job) {
		if (job?.state === 'done') {
			this.showCsr(job.csr, job.key);
			return;
		}

		ui.hideModal();

		if (job?.state === 'failed')
			ui.addNotification(null, E('p', {}, [ _('The key was not created: %s').format(job.error) ]), 'error');
	},

	/* Show a CSR with download; key is the new key's path after creation. */
	showCsr(csr, key) {
		const pem = csr?.pem ?? '';

		ui.showModal(_('Certificate signing request'), [
			key
				? E('p', {}, [ _('The private key was stored as %s and the request as %s.').format(key, csr.path) ])
				: E('p', {}, [ csr.path ]),
			E('p', {}, [
				_('Send this request to your certificate authority. When you receive the signed certificate, upload it on this page; it is matched with the private key automatically. Then select both files in the TLS settings.')
			]),
			E('textarea', {
				'class': 'cbi-input-textarea',
				'readonly': '',
				'rows': 12,
				'style': 'width:100%;font-family:monospace;font-size:85%',
				'click': ev => ev.target.select()
			}, [ pem ]),
			E('div', { 'class': 'right' }, [
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': () => download(csr.name ?? 'request.csr', pem)
				}, [ _('Download') ]),
				' ',
				E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, [ _('Close') ])
			])
		]);
	},

	/* --- Delete -------------------------------------------------------- */

	handleRemove(path, ev) {
		if (!confirm(_('Delete %s?').format(path)))
			return;

		return common.callRemoveFile(path).then((res) => {
			if (res?.error)
				ui.addNotification(null, E('p', {}, [ _('The file was not deleted: %s').format(res.error) ]), 'error');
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

	/* CSRs created here, with their key and any signed certificate. */
	renderCsrs(data) {
		const csrs = data.csrs ?? [];

		if (!csrs.length)
			return E('p', {}, [ _('No request created yet.') ]);

		const rows = csrs.map((c) => {
			const keys = c.pubkey ? data.files.filter(f => f.managed && f.kind === 'key' && f.key?.pubkey === c.pubkey) : [];
			const certs = c.pubkey ? data.files.filter(f => f.managed && f.kind === 'cert' && f.certs?.[0]?.pubkey === c.pubkey) : [];
			const request = c.error
				? [ _('Unreadable request') ]
				: [
					E('div', {}, [ c.subject ?? '' ]),
					c.san ? note([ c.san ]) : E([]),
					note([ csrKeyType(c) ])
				];

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, [ E('div', {}, [ c.name ]), note([ c.path ]) ]),
				E('td', { 'class': 'td left' }, request),
				E('td', { 'class': 'td left' }, [ keys.length ? keys.map(k => k.name).join(', ') : _('No stored key matches') ]),
				E('td', { 'class': 'td left' }, [ certs.length ? certs.map(k => k.name).join(', ') : _('Not stored yet') ]),
				E('td', { 'class': 'td right' }, [
					E('button', {
						'class': 'cbi-button cbi-button-action',
						'disabled': c.pem ? null : true,
						'click': () => this.showCsr(c, null)
					}, [ _('Show') ]),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-remove',
						'title': _('Deleting a request does not delete its private key.'),
						'click': ui.createHandlerFn(this, 'handleRemove', c.path)
					}, [ _('Delete') ])
				])
			]);
		});

		return E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, [ _('File') ]),
				E('th', { 'class': 'th' }, [ _('Request') ]),
				E('th', { 'class': 'th' }, [ _('Private key') ]),
				E('th', { 'class': 'th' }, [ _('Signed certificate') ]),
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
					}, [ _('Upload file…') ]),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-action',
						'click': ui.createHandlerFn(this, 'handleCreateKey')
					}, [ _('Create key and CSR…') ])
				]),
				E('div', { 'style': 'margin-top:1em' }, [ this.renderFiles(data) ]),
				E('p', { 'style': 'font-size:90%;opacity:.8' }, [
					_('A file used by a TLS block cannot be deleted. Certificates expiring within %d days are highlighted.').format(common.EXPIRY_WARN_DAYS)
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Certificate signing requests') ]),
				E('p', {}, [
					_('Requests created on this device are stored in %s. Their private keys are listed above.').format(data.csr_dir)
				]),
				E('div', {}, [ this.renderCsrs(data) ])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('TLS blocks') ]),
				E('div', {}, this.renderTlsBlocks(data))
			])
		];
	},

	render([ data, , job ]) {
		this.data = data;

		/* A key job started earlier: show its result when it is ready. */
		if (job?.state === 'running') {
			window.setTimeout(() => this.showCreating(_('A key is being created. This page shows the request when it is ready.')), 0);
			this.waitKeyJob().then(j => this.showJobResult(j)).then(() => this.refresh());
		}
		else if (job?.state === 'done' || job?.state === 'failed')
			window.setTimeout(() => this.showJobResult(job), 0);

		return E([], [
			E('h2', {}, [ _('RadSec Proxy') ]),
			E('div', { 'id': 'radsecproxy-certs' }, this.renderContents(data))
		]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
