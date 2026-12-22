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
		re: /shared secret should be at least/,
		text: () => _('A shared secret of a UDP or TCP block is shorter than radsecproxy recommends. It works, but use a longer secret on both ends.')
	},
	{
		re: /[Ss]yntax error/,
		text: () => _('The generated file has a syntax error. A value may contain characters that cannot be quoted.')
	}
];

/* Number of log lines shown on the page. */
const LOG_LINES = 100;

/*
 * Number of log lines evaluated. An access point that is ignored retries all
 * the time, and must not push the connection messages out of view.
 */
const LOG_SCAN_LINES = 500;

/* A system log line: time, process id and message. */
const LOG_LINE = /^(\w{3} \w{3} +\d+ [\d:]+ \d{4}) \S+ radsecproxy\[(\d+)\]: (.*)$/;

/*
 * Log messages that change the connection state of a server. The first
 * match wins, so "up" comes before the generic failure patterns.
 */
const LOG_EVENTS = [
	{ re: /^(?:tls|dtls)connect: (?:TLS|DTLS) connection to (.+?) \(.* up$/, state: 'up' },
	{ re: /^tcpconnect: TCP connection to server (.+?) \(.* up$/, state: 'up' },
	{ re: /^replyh: got status server response from (.+)$/, state: 'up' },
	{ re: /^\w+: trying to open (?:TLS|DTLS|TCP) connection to server (.+?) \(/, state: 'connecting' },
	{ re: /^\w+: (?:TLS|DTLS) connection to (.+?) \(.*\) failed/, state: 'failed' },
	{ re: /^tcpconnect: TCP connection to server (.+) failed$/, state: 'failed' },
	{ re: /^\w+: SSL connect to (.+?)(?: \(.*\))? failed/, state: 'failed' },
	{ re: /certificate verification failed for (.+?) \(/, state: 'failed' },
	{ re: /^(.+): connect failed, giving up/, state: 'failed' },
	{ re: /^closeh: connection to server (.+) lost$/, state: 'lost' },
	{ re: /^clientwr: no (?:status )?server response, (.+) dead\?$/, state: 'noresponse' },
	{ re: /^timeouth: server (.+) did not respond to status server/, state: 'noresponse' },
	{ re: /^timeouth: idle timeout for server (.+?) \(/, state: 'idle' }
];

/*
 * Log messages about requests that radsecproxy ignores. The wording of the
 * shared secret messages differs before and since 1.11.3.
 */
const IGNORED_PEERS = [
	/^radudpget: got packet from wrong or unknown (?<via>UDP) peer (?<from>\S+), ignoring$/,
	/^(?:tls|dtls)servernew: ignoring request, no matching (?<via>TLS|DTLS) client for (?<from>\S+)$/
];

const SECRET_MISMATCHES = [
	/^radsrv: ignoring request from (?<from>.+) \((?<via>\S+)\), message-authenticator invalid\.$/,
	/^radsrv: invalid message-authenticator in .+ \(id \d+\) from (?<from>.+) \((?<via>\S+)\)$/,
	/^radsrv: message decode\/validation error \(code \d+, id \d+ \?\) from (?<from>.+) \((?<via>\S+)\)$/
];

/* Number of senders listed in one warning. */
const SENDERS_SHOWN = 10;

const CONNECTION_STATES = {
	up: { label: () => _('Connected', 'connection state'), color: '#2e7d32' },
	connecting: { label: () => _('Connecting', 'connection state'), color: null },
	failed: { label: () => _('Connection failed', 'connection state'), color: '#c62828' },
	lost: { label: () => _('Connection lost', 'connection state'), color: '#c86400' },
	noresponse: { label: () => _('No response', 'connection state'), color: '#c86400' },
	idle: { label: () => _('Closed after idle time', 'connection state'), color: null },
	none: { label: () => _('Not connected yet', 'connection state'), color: null },
	udp: { label: () => _('No connection (UDP)', 'connection state'), color: null },
	unknown: { label: () => _('Unknown', 'connection state'), color: null }
};

/*
 * The connection state of each server, from the log messages of the
 * running process (pid). Returns a Map from server name to its last event.
 */
function connectionEvents(lines, pid) {
	const events = new Map();

	for (const line of lines ?? []) {
		const m = LOG_LINE.exec(line);

		if (!m || +m[2] !== pid)
			continue;

		for (const ev of LOG_EVENTS) {
			const e = ev.re.exec(m[3]);

			if (e) {
				events.set(e[1], { state: ev.state, time: m[1], message: m[3] });
				break;
			}
		}
	}

	return events;
}

/*
 * The senders in the messages of the running process (pid) that match one of
 * the patterns, latest first, with the number of messages and the last time.
 */
function ignoredSenders(lines, pid, patterns) {
	const senders = new Map();

	for (const line of lines ?? []) {
		const m = LOG_LINE.exec(line);

		if (!m || +m[2] !== pid)
			continue;

		for (const re of patterns) {
			const e = re.exec(m[3]);

			if (e) {
				const label = `${e.groups.from} (${e.groups.via})`;
				const count = (senders.get(label)?.count ?? 0) + 1;

				/* Insert again, so that the Map is in the order of the last message. */
				senders.delete(label);
				senders.set(label, { label, count, time: m[1] });
				break;
			}
		}
	}

	return [ ...senders.values() ].reverse();
}

function formatTime(epoch) {
	return epoch ? new Date(epoch * 1000).toLocaleString() : '-';
}

/*
 * Hide the values of shared secrets and key passphrases in configuration
 * text. Quotes around the value are kept.
 */
const SECRET_LINE = /^([ \t]*(?:secret|certificatekeypassword)\b[ \t]*=?[ \t]*)(['"]?).*$/gim;

function maskSecrets(text) {
	return text.replace(SECRET_LINE, (m, head, quote) => head + quote + '********' + quote);
}

/*
 * Configuration text with secrets hidden. When there is something to hide,
 * a checkbox shows the real values for this block only.
 */
function renderConf(content, truncated) {
	const text = String(content ?? '') + (truncated ? '\n…' : '');
	const masked = maskSecrets(text);
	const pre = E('pre', { 'class': 'command-output' }, [ masked ]);

	if (masked === text)
		return [ pre ];

	return [
		E('label', { 'style': 'display:inline-block;margin:.5em 0' }, [
			E('input', {
				'type': 'checkbox',
				'change': (ev) => { pre.textContent = ev.target.checked ? text : masked; }
			}),
			' ', _('Show secrets')
		]),
		pre
	];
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
			L.resolveDefault(common.callGetCertificates(), { files: [] }),
			L.resolveDefault(common.callGetLog(LOG_SCAN_LINES), { lines: [] })
		]);
	},

	/* --- Service ------------------------------------------------------- */

	handleServiceAction(action, ev) {
		const btn = ev?.currentTarget;

		if (btn)
			btn.disabled = true;

		return common.callSetService(action).then((res) => {
			if (res?.error || res?.result === false)
				ui.addNotification(null, E('p', {}, [ _('The action "%s" failed: %s').format(action, res?.error ?? _('exit code %d').format(res?.code)) ]), 'error');
		}).then(() => this.refreshStatus(true)).then(() => this.refreshConnections());
	},

	/*
	 * Re-render the service state. Polling only re-renders when the state
	 * changed, so that the buttons are not replaced under the pointer.
	 */
	refreshStatus(force) {
		return common.callGetStatus().then((status) => {
			const key = JSON.stringify([ status.enabled, status.instance, status.generated?.mtime ]);

			this.pid = status.instance?.running ? status.instance.pid : null;

			if (!force && key === this.statusKey)
				return;

			this.statusKey = key;
			dom.content(document.getElementById('radsecproxy-status'), this.renderStatus(status));

			if (status.generated?.mtime !== this.generatedMtime)
				return this.refreshGenerated();
		});
	},

	/* --- Generated configuration --------------------------------------- */

	/* Reload the generated file after the service regenerated it. */
	refreshGenerated() {
		return Promise.all([ common.callGetGenerated(), uci.changes() ]).then(([ generated, changes ]) => {
			const target = document.getElementById('radsecproxy-generated');
			const open = target.querySelector('details')?.open ?? false;

			this.generatedMtime = generated?.generated?.mtime;
			dom.content(target, this.renderGenerated(generated, changes, open));
		});
	},

	renderGenerated(generated, changes, open) {
		if (!generated?.generated?.exists)
			return E([]);

		const nodes = [
			E('summary', {}, [ _('Show the generated configuration') ]),
			E('p', {}, [ _('The service generates this file from the settings each time radsecproxy starts, and radsecproxy reads it.') ])
		];

		if ((generated.uci?.mtime > generated.generated.mtime) || (changes?.radsecproxy?.length > 0))
			nodes.push(E('div', { 'class': 'alert-message notice' }, [
				_('The settings have changed since this file was generated. The changes are included after they are applied and radsecproxy starts again.')
			]));

		nodes.push(...renderConf(generated.content, generated.truncated));

		return E('details', open ? { 'open': '' } : {}, nodes);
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

	/* --- Connections and log ------------------------------------------- */

	/* Re-render when the log has new radsecproxy lines or the process changed. */
	refreshConnections() {
		return L.resolveDefault(common.callGetLog(LOG_SCAN_LINES), { lines: [] }).then((log) => {
			const lines = log?.lines ?? [];
			const key = JSON.stringify([ this.pid, log?.total, lines[lines.length - 1] ]);

			if (key === this.connectionsKey)
				return;

			const target = document.getElementById('radsecproxy-connections');
			const open = target.querySelector('details')?.open ?? false;

			this.connectionsKey = key;
			dom.content(target, this.renderConnections(log, open));
		});
	},

	/* Requests that radsecproxy ignores, which the server states do not show. */
	renderIgnored(lines) {
		const warning = (senders, cause, action) => E('div', { 'class': 'alert-message warning' }, [
			E('p', {}, [ cause ]),
			E('ul', {}, [
				...senders.slice(0, SENDERS_SHOWN).map(s => E('li', {}, [
					_('%s: %d ignored, last at %s').format(s.label, s.count, s.time)
				])),
				...(senders.length > SENDERS_SHOWN ? [ E('li', {}, [ '…' ]) ] : [])
			]),
			E('p', {}, [
				action, ' ',
				E('a', { 'href': L.url('admin/services/radsecproxy/clients') }, [ _('Open the Clients page') ])
			])
		]);

		const unknown = ignoredSenders(lines, this.pid, IGNORED_PEERS);
		const mismatched = ignoredSenders(lines, this.pid, SECRET_MISMATCHES);
		const nodes = [];

		if (unknown.length)
			nodes.push(warning(unknown,
				_('radsecproxy ignores requests from these addresses, because they do not match the host of any client:'),
				_('If one of them is your access point, correct the host of its client.')));

		if (mismatched.length)
			nodes.push(warning(mismatched,
				_('radsecproxy ignores requests from these clients, because they could not be verified. Usually the shared secret is different:'),
				_('Set the same shared secret on the access point and for the client.')));

		return nodes;
	},

	renderConnections(log, open) {
		const lines = log?.lines ?? [];
		const servers = uci.sections('radsecproxy', 'server').filter(s => s.name);
		const syslog = common.logsToSyslog();
		const nodes = [];

		if (!syslog)
			nodes.push(E('div', { 'class': 'alert-message notice' }, [
				_('The log destination in the global options is not syslog, so the log and the connection states cannot be shown here.')
			]));

		if (this.pid != null)
			nodes.push(...this.renderIgnored(lines));

		if (this.pid == null) {
			nodes.push(E('p', {}, [ _('radsecproxy is not running.') ]));
		}
		else if (!servers.length) {
			nodes.push(E('p', {}, [ _('No server is configured.') ]));
		}
		else {
			const events = connectionEvents(lines, this.pid);

			const rows = servers.map((s) => {
				const type = String(s.type ?? '').toLowerCase();
				const ev = (type === 'udp') ? null : events.get(s.name);
				const state = CONNECTION_STATES[(type === 'udp') ? 'udp' : (ev?.state ?? (syslog ? 'none' : 'unknown'))];

				return E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td left' }, [ s.name ]),
					E('td', { 'class': 'td left' }, [ type.toUpperCase() || '-' ]),
					E('td', { 'class': 'td left' }, [
						E('strong', state.color ? { 'style': `color:${state.color}` } : {}, [ state.label() ])
					]),
					E('td', { 'class': 'td left' }, [ ev ? '%s: %s'.format(ev.time, ev.message) : '-' ])
				]);
			});

			nodes.push(
				E('table', { 'class': 'table' }, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, [ _('Server') ]),
						E('th', { 'class': 'th' }, [ _('Transport') ]),
						E('th', { 'class': 'th' }, [ _('Connection') ]),
						E('th', { 'class': 'th' }, [ _('Last event') ])
					]),
					...rows
				]),
				E('p', { 'class': 'cbi-value-description' }, [
					_('Based on the system log since radsecproxy last started. Without Status-Server, radsecproxy connects to a server when the first request for it arrives. Old messages may have been dropped from the log buffer.')
				])
			);
		}

		const logAttrs = open ? { 'open': '' } : {};

		nodes.push(E('details', logAttrs, [
			E('summary', {}, [ _('Show the log (last %d lines)').format(LOG_LINES) ]),
			E('pre', { 'class': 'command-output' }, [ lines.length ? lines.slice(-LOG_LINES).join('\n') : _('(no output)') ])
		]));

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
		const warnings = (res.output ?? '').split('\n').filter(l => /warning/i.test(l));
		const nodes = [
			E('p', {}, [
				_('Checked %s, generated at %s. Settings applied while the service was stopped are not included until it starts again.')
					.format(res.generated.path, formatTime(res.generated.mtime))
			]),
			!ok
				? E('div', { 'class': 'alert-message error' }, [ _('radsecproxy reported an error (exit code %d).').format(res.code) ])
				: warnings.length
					? E('div', { 'class': 'alert-message warning' }, [
						E('p', {}, [ _('No errors were found, but radsecproxy printed warnings:') ]),
						E('ul', {}, warnings.map(w => E('li', {}, [ w ])))
					])
					: E('div', { 'class': 'alert-message success' }, [ _('No errors were found.') ])
		];

		const hints = HINTS.filter(h => h.re.test(res.output ?? '')).map(h => E('li', {}, [ h.text() ]));

		if ((!ok || warnings.length) && hints.length)
			nodes.push(E('ul', {}, hints));

		if (res.output_hidden)
			nodes.push(E('p', {}, [
				_('The messages of radsecproxy are not shown, because an Include option refers to a file outside of /etc/radsecproxy.conf and /etc/radsecproxy/, and the messages can contain lines of that file. To see them, run "radsecproxy -c %s -p" on the device.').format(res.generated.path)
			]));
		else
			nodes.push(E('pre', { 'class': 'command-output' }, [ res.output || _('(no output)') ]));

		if (res.conf != null)
			nodes.push(E('details', {}, [
				E('summary', {}, [ _('Show the generated configuration') ]),
				...renderConf(res.conf, res.conf_truncated)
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
			ui.addNotification(null, E('p', {}, [ err.message ]), 'error');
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

			if (!files.length && !inc.hidden) {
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
					...renderConf(f.content, f.truncated)
				]));
			}

			if (inc.hidden)
				box.push(E('p', {}, [
					_('Files not shown: %d. Only /etc/radsecproxy.conf and files in /etc/radsecproxy/ are shown here, except private keys and the backup.').format(inc.hidden)
				]));

			if (files.length || inc.hidden)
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
		const crashing = common.crashingRewrites(generated?.version);

		if (crashing.length)
			nodes.push(E('div', { 'class': 'alert-message warning' }, [
				E('p', {}, [ _('A crafted packet can stop radsecproxy %s while these rewrite blocks that modify attributes are in use: %s').format(generated.version, crashing.join(', ')) ]),
				E('p', {}, [ _('radsecproxy 1.11.5 fixes this. Until the package is updated, allow only the addresses of your own devices as client hosts.') ]),
				E('p', {}, [ E('a', { 'href': 'https://github.com/radsecproxy/radsecproxy/security/advisories/GHSA-mf4w-p52g-j253', 'target': '_blank', 'rel': 'noreferrer' }, [ 'GHSA-mf4w-p52g-j253' ]) ])
			]));

		const reported = nodes.length > 0;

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

		if (!ignored.length && !unsupported.length && !reported)
			nodes.push(E('p', {}, [ _('All settings can be edited in this interface.') ]));

		nodes.push(E('p', {}, [
			status.backup?.exists
				? _('The original configuration file was backed up to %s on %s.').format(status.backup.path, formatTime(status.backup.mtime))
				: _('Saving from this interface removes comments from /etc/config/radsecproxy. The original file is backed up to %s before the first save.').format(status.backup?.path)
		]));

		return nodes;
	},

	render([ status, includes, generated, changes, certs, log ]) {
		if (!status?.installed)
			return E('div', { 'class': 'alert-message error' }, [ _('radsecproxy is not installed.') ]);

		this.pid = status.instance?.running ? status.instance.pid : null;

		const view = E([], [
			E('h2', {}, [ _('RadSec Proxy') ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('radsecproxy is a generic RADIUS proxy that supports RADIUS over UDP, TCP, TLS (RadSec) and DTLS.')
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Service') ]),
				E('div', { 'id': 'radsecproxy-status' }, this.renderStatus(status)),
				E('div', { 'id': 'radsecproxy-generated' }, [ this.renderGenerated(generated, changes, false) ]),
				this.renderCertWarnings(certs)
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('Connections and log') ]),
				E('div', { 'id': 'radsecproxy-connections' }, this.renderConnections(log, false))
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
		this.generatedMtime = generated?.generated?.mtime;
		this.connectionsKey = JSON.stringify([ this.pid, log?.total, log?.lines?.[log.lines.length - 1] ]);
		poll.add(() => this.refreshStatus(false).then(() => this.refreshConnections()), 10);

		return view;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
