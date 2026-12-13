// SPDX-License-Identifier: Apache-2.0
'use strict';
'require dom';
'require poll';
'require ui';
'require uci';
'require radsecproxy.common as common';

/*
 * Overview: service state and control, a check of the applied configuration,
 * external files pulled in with Include, and settings this interface keeps
 * but does not edit.
 */

/* Hints for messages that radsecproxy -p commonly prints. */
const HINTS = [
	{
		re: /could not glob|failed to include config file/,
		text: () => _('A file referenced by an Include option does not exist. See "External configuration files" below.')
	},
	{
		re: /Error (reading certificate|loading CAs)/,
		text: () => _('A certificate or CA file could not be read. Check the file paths in the TLS settings.')
	},
	{
		re: /key values mismatch|Error reading privatekey/,
		text: () => _('The private key does not match the certificate, or could not be read. Check the TLS settings.')
	},
	{
		re: /no server named/,
		text: () => _('A realm refers to a server name that is not defined. Check the realm and server settings.')
	},
	{
		re: /No clients configured/,
		text: () => _('No client is configured. radsecproxy needs at least one client and one realm.')
	},
	{
		re: /unknown option/,
		text: () => _('radsecproxy does not know an option. If it is in an external file, edit that file; otherwise check the option spelling.')
	},
	{
		re: /[Ss]yntax error/,
		text: () => _('The generated file has a syntax error. A value may contain characters that cannot be quoted.')
	}
];

function formatTime(epoch) {
	return epoch ? new Date(epoch * 1000).toLocaleString() : '-';
}

/* Classify the service state into one of four states. */
function serviceState(status) {
	const inst = status.instance;

	if (inst?.running)
		return { key: 'running', label: _('Running (PID %d)').format(inst.pid) };

	if (inst && inst.exit_code != null && inst.exit_code !== 0)
		return { key: 'error', label: _('Stopped because of an error (exit code %d)').format(inst.exit_code) };

	if (!status.enabled)
		return { key: 'disabled', label: _('Disabled (not running)') };

	return { key: 'stopped', label: _('Not running') };
}

return common.RadsecView.extend({
	load() {
		return Promise.all([
			common.callGetStatus(),
			common.callGetIncludes(),
			common.callGetGenerated(),
			uci.load('radsecproxy').then(() => uci.changes()),
			L.resolveDefault(common.callGetCertificates(), { files: [] })
		]);
	},

	/* --- Service ------------------------------------------------------- */

	handleServiceAction(action, ev) {
		const btn = ev?.currentTarget;

		if (btn)
			btn.disabled = true;

		return common.callSetService(action).then((res) => {
			if (res?.error || res?.result === false)
				ui.addNotification(null, E('p', _('The action "%s" failed: %s').format(action, res?.error ?? _('exit code %d').format(res?.code))), 'error');
		}).then(() => this.refreshStatus(true));
	},

	/*
	 * Re-render the service state. Polling only re-renders when the state
	 * changed, so that the buttons are not replaced under the pointer.
	 */
	refreshStatus(force) {
		return common.callGetStatus().then((status) => {
			const key = JSON.stringify([ status.enabled, status.instance, status.generated?.mtime ]);

			if (!force && key === this.statusKey)
				return;

			this.statusKey = key;
			dom.content(document.getElementById('radsecproxy-status'), this.renderStatus(status));
		});
	},

	renderStatus(status) {
		const state = serviceState(status);
		const running = status.instance?.running;
		const buttons = [];

		const btn = (action, label, style) => E('button', {
			'class': `cbi-button cbi-button-${style}`,
			'click': ui.createHandlerFn(this, 'handleServiceAction', action)
		}, [ label ]);

		buttons.push(running ? btn('restart', _('Restart'), 'action') : btn('start', _('Start'), 'apply'));

		if (running)
			buttons.push(' ', btn('stop', _('Stop'), 'reset'));

		buttons.push(' ', status.enabled
			? btn('disable', _('Disable autostart'), 'negative')
			: btn('enable', _('Enable autostart'), 'positive'));

		const rows = [
			[ _('Status'), E('strong', { 'class': `radsecproxy-state-${state.key}` }, [ state.label ]) ],
			[ _('Autostart'), status.enabled ? _('Enabled') : _('Disabled') ],
			[ _('Generated configuration'), status.generated?.exists
				? _('%s (generated at %s)').format(status.generated.path, formatTime(status.generated.mtime))
				: _('Not generated yet') ]
		];

		const nodes = [
			E('table', { 'class': 'table' }, rows.map(([ k, v ]) =>
				E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td left', 'width': '33%' }, [ k ]), E('td', { 'class': 'td left' }, [ v ]) ])))
		];

		if (state.key === 'error')
			nodes.push(E('div', { 'class': 'alert-message warning' }, [
				_('radsecproxy stopped because of an error. Its configuration errors are not written to the system log; use "Check configuration" below to see them.')
			]));

		if (state.key === 'disabled' || state.key === 'stopped')
			nodes.push(E('p', {}, [
				_('radsecproxy is not running. Applying configuration changes does not start it and does not regenerate its configuration file; use "Start".')
			]));

		nodes.push(E('div', { 'class': 'cbi-page-actions', 'style': 'text-align:left' }, buttons));

		return nodes;
	},

	/* --- Configuration check ------------------------------------------- */

	handleValidate(ev) {
		const target = document.getElementById('radsecproxy-validate');

		dom.content(target, E('p', { 'class': 'spinning' }, [ _('Checking…') ]));

		return common.callValidate().then((res) => {
			dom.content(target, this.renderValidation(res));
		});
	},

	renderValidation(res) {
		if (!res?.generated?.exists)
			return E('div', { 'class': 'alert-message notice' }, [
				_('There is no generated configuration yet. The service generates it from the settings each time it starts; start radsecproxy once, then check again.')
			]);

		if (res.error)
			return E('div', { 'class': 'alert-message error' }, [ res.error ]);

		const ok = (res.code === 0);
		const nodes = [
			E('p', {}, [
				_('Checked %s, generated at %s. Settings applied while the service was stopped are not included until it starts again.')
					.format(res.generated.path, formatTime(res.generated.mtime))
			]),
			E('div', { 'class': ok ? 'alert-message success' : 'alert-message error' }, [
				ok ? _('No errors were found.') : _('radsecproxy reported an error (exit code %d).').format(res.code)
			])
		];

		const hints = HINTS.filter(h => h.re.test(res.output ?? '')).map(h => E('li', {}, [ h.text() ]));

		if (!ok && hints.length)
			nodes.push(E('ul', {}, hints));

		nodes.push(E('pre', { 'class': 'command-output' }, [ res.output || _('(no output)') ]));

		if (res.conf != null)
			nodes.push(E('details', {}, [
				E('summary', {}, [ _('Show the generated configuration') ]),
				E('pre', { 'class': 'command-output' }, [ res.conf + (res.conf_truncated ? '\n…' : '') ])
			]));

		return nodes;
	},

	/* --- Include ------------------------------------------------------- */

	/* Remove one Include value from a section (explicit user action). */
	handleRemoveInclude(section_id, pattern, ev) {
		return common.backupOnce().then(() => {
			for (const key of [ 'Include', 'include' ]) {
				const values = L.toArray(uci.get('radsecproxy', section_id, key));

				if (!values.includes(pattern))
					continue;

				const rest = values.filter(v => v !== pattern);

				if (rest.length === 0)
					uci.unset('radsecproxy', section_id, key);
				else
					uci.set('radsecproxy', section_id, key, Array.isArray(uci.get('radsecproxy', section_id, key)) ? rest : rest[0]);
			}

			return uci.save();
		}).then(() => uci.changes()).then((changes) => {
			ui.changes.renderChangeIndicator(changes);
			ui.changes.displayChanges();
		}).catch((err) => {
			ui.addNotification(null, E('p', err.message), 'error');
		});
	},

	renderIncludes(includes) {
		if (!includes.length)
			return E('p', {}, [ _('No external configuration file is used. All settings are managed here.') ]);

		const nodes = [];
		const global = includes.filter(i => i.section_type === 'options');
		const realms = uci.sections('radsecproxy', 'realm');

		if (global.length)
			nodes.push(E('div', { 'class': 'alert-message notice' }, [
				_('radsecproxy also reads external configuration files. Their contents are shown read-only; this interface never changes or converts them.')
			]));

		if (global.length && realms.length)
			nodes.push(E('div', { 'class': 'alert-message warning' }, [
				_('Blocks in the external files are read before the blocks defined here. Realms are matched in order, so a realm in an external file (for example "*") can catch requests before the realms defined here.')
			]));

		for (const inc of includes) {
			const where = (inc.section_type === 'options')
				? _('Global options')
				: '%s "%s"'.format(inc.section_type, inc.block_name ?? inc.section);
			const files = inc.files ?? [];
			const box = [ E('h4', {}, [ '%s: %s'.format(where, inc.pattern) ]) ];

			if (!files.length) {
				box.push(E('div', { 'class': 'alert-message warning' }, [
					E('p', {}, [ _('The file does not exist, so radsecproxy cannot start with this setting.') ]),
					(inc.section_type === 'options')
						? E('p', {}, [ _('Stop reading this file and manage the configuration here? Only the Include setting is removed; no file is deleted. The change is applied after you confirm it.') ])
						: E([]),
					E('button', {
						'class': 'cbi-button cbi-button-negative',
						'click': ui.createHandlerFn(this, 'handleRemoveInclude', inc.section, inc.pattern)
					}, [ _('Stop reading this file') ])
				]));
			}

			for (const f of files) {
				if (f.content == null) {
					box.push(E('p', {}, [ _('%s (not shown)').format(f.path) ]));
					continue;
				}

				box.push(E('details', {}, [
					E('summary', {}, [ _('%s (%d bytes)').format(f.path, f.size) ]),
					E('pre', { 'class': 'command-output' }, [ f.content + (f.truncated ? '\n…' : '') ])
				]));
			}

			if (files.length)
				box.push(E('button', {
					'class': 'cbi-button cbi-button-negative',
					'click': ui.createHandlerFn(this, 'handleRemoveInclude', inc.section, inc.pattern)
				}, [ _('Stop reading this file') ]));

			nodes.push(E('div', { 'class': 'cbi-section-node', 'style': 'margin-bottom:1em' }, box));
		}

		return nodes;
	},

	/* --- Certificates -------------------------------------------------- */

	/* Warn about expired or expiring certificates used by tls blocks. */
	renderCertWarnings(certs) {
		const usage = common.tlsFileUsage();
		const items = [];

		for (const f of certs?.files ?? []) {
			if (f.kind !== 'cert' || !(usage[f.path] || f.used_by?.length))
				continue;

			const st = common.fileExpiry(f);

			if (st.key === 'expired' || st.key === 'expiring')
				items.push(E('li', {}, [ '%s (%s): %s'.format(f.path, st.cert?.subject ?? '?', common.expiryText(st)) ]));
		}

		if (!items.length)
			return E([]);

		return E('div', { 'class': 'alert-message warning' }, [
			E('p', {}, [ _('Certificates used by TLS blocks have expired or expire soon:') ]),
			E('ul', {}, items),
			E('p', {}, [ _('Replace them on the Certificates page, then restart radsecproxy.') ])
		]);
	},

	/* --- Values changed by shell expansion ----------------------------- */

	renderExpanded(generated, changes) {
		const nodes = [];

		if (!generated?.generated?.exists || generated.truncated)
			return nodes;

		/* Compare only when the generated file reflects the current UCI file. */
		const stale = (generated.uci?.mtime > generated.generated.mtime) ||
			(changes?.radsecproxy?.length > 0);

		if (stale) {
			const candidates = uci.sections('radsecproxy').some(s =>
				Object.keys(s).some(k => k.charAt(0) !== '.' && L.toArray(s[k]).some(v => /[*?[]/.test(v))));

			if (candidates)
				nodes.push(E('p', {}, [
					_('Values with *, ? or [ could not be compared with the generated configuration, because the settings changed after the service last started.')
				]));

			return nodes;
		}

		const found = common.findExpandedValues(generated.content);

		if (found.length)
			nodes.push(E('div', { 'class': 'alert-message warning' }, [
				E('p', {}, [ _('The OpenWrt service changed these values when it generated the configuration. A value containing *, ? or [ is replaced by the names of matching files. Change the value so that it does not match any file name:') ]),
				E('ul', {}, found.map(f => E('li', {}, [
					'%s: %s \'%s\''.format(f.label, f.option, f.value)
				])))
			]));

		return nodes;
	},

	/* --- Settings kept but not editable -------------------------------- */

	renderUnmanaged(status, generated, changes) {
		const { ignored, unsupported } = common.analyseConfig();
		const nodes = this.renderExpanded(generated, changes);
		const expanded = nodes.length > 0;

		if (ignored.length)
			nodes.push(E('div', { 'class': 'alert-message warning' }, [
				E('p', {}, [ _('These options are ignored by the OpenWrt service because of their spelling:') ]),
				E('ul', {}, ignored.map(i => E('li', {}, [
					(i.expected === i.expected.toLowerCase())
						? _('%s: "%s" (expected "%s")').format(i.label, i.option, i.expected)
						: _('%s: "%s" (expected "%s" or "%s")').format(i.label, i.option, i.expected, i.expected.toLowerCase())
				])))
			]));

		if (unsupported.length)
			nodes.push(E('details', {}, [
				E('summary', {}, [ _('There are %d settings that this interface does not support. They are kept as they are.').format(unsupported.length) ]),
				E('ul', {}, unsupported.map(u => E('li', {}, [
					u.option ? '%s: %s'.format(u.label, u.option) : _('%s section').format(u.label)
				])))
			]));

		if (!ignored.length && !unsupported.length && !expanded)
			nodes.push(E('p', {}, [ _('All settings can be edited in this interface.') ]));

		nodes.push(E('p', {}, [
			status.backup?.exists
				? _('The original configuration file was backed up to %s on %s.').format(status.backup.path, formatTime(status.backup.mtime))
				: _('Saving from this interface removes comments from /etc/config/radsecproxy. The original file is backed up to %s before the first save.').format(status.backup?.path)
		]));

		return nodes;
	},

	render([ status, includes, generated, changes, certs ]) {
		if (!status?.installed)
			return E('div', { 'class': 'alert-message error' }, [ _('radsecproxy is not installed.') ]);

		const view = E([], [
			E('h2', {}, [ _('RadSec Proxy') ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('radsecproxy is a generic RADIUS proxy that supports RADIUS over UDP, TCP, TLS (RadSec) and DTLS.')
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Service') ]),
				E('div', { 'id': 'radsecproxy-status' }, this.renderStatus(status)),
				this.renderCertWarnings(certs)
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Configuration check') ]),
				E('p', {}, [ _('Checks the configuration that the service generated at its last start, with "radsecproxy -p". This also loads the certificates and keys.') ]),
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': ui.createHandlerFn(this, 'handleValidate')
				}, [ _('Check configuration') ]),
				E('div', { 'id': 'radsecproxy-validate', 'style': 'margin-top:1em' })
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('External configuration files') ]),
				E('div', {}, this.renderIncludes(includes))
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Settings to review') ]),
				E('div', {}, this.renderUnmanaged(status, generated, changes))
			])
		]);

		this.statusKey = JSON.stringify([ status.enabled, status.instance, status.generated?.mtime ]);
		poll.add(() => this.refreshStatus(false), 10);

		return view;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
