// SPDX-License-Identifier: Apache-2.0
'use strict';
'require dom';
'require ui';
'require uci';
'require radsecproxy.common as common';

/*
 * Quick setup for one common layout: access points send RADIUS over UDP to
 * this device, which forwards everything to one or two upstream servers
 * over RadSec (TLS).
 *
 * It only creates a new configuration: when clients, servers or realms
 * already exist, it points to the regular pages instead. Nothing existing
 * is changed, except the listen ports of the global options and, when the
 * user agrees, the Include of the global options.
 */

/* Block names, as checked here; the regular pages accept more. */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SECRET_RE = /^[^'\n\r]+$/;
const SECRET_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const SECRET_LENGTH = 24;
/* radsecproxy warns about secrets of UDP and TCP blocks of up to this length. */
const WEAK_SECRET_LENGTH = 10;
/* After applying, the page reloads; this flag asks it to start the service. */
const START_FLAG = 'radsecproxy-quicksetup-start';

function randomSecret() {
	const bytes = new Uint8Array(SECRET_LENGTH);

	window.crypto.getRandomValues(bytes);

	return Array.from(bytes, b => SECRET_CHARS.charAt(b % SECRET_CHARS.length)).join('');
}

function note(children) {
	return E('div', { 'class': 'cbi-value-description' }, children);
}

function row(label, node, description) {
	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, [ label ]),
		E('div', { 'class': 'cbi-value-field' }, [ node, description ? note([ description ]) : E([]) ])
	]);
}

function required(validate) {
	return (v) => (v == null || v === '') ? _('This field is required.') : validate(v);
}

/* A free block name: base, base2, base3, ... */
function freeName(stype, base) {
	const used = common.blockNames(stype);

	for (let i = 1; ; i++) {
		const n = (i === 1) ? base : base + i;

		if (!used.includes(n))
			return n;
	}
}

return common.RadsecView.extend({
	load() {
		return Promise.all([
			uci.load('radsecproxy'),
			L.resolveDefault(common.callGetCertificates(), { files: [] })
		]);
	},

	/* --- After applying: start the service ----------------------------- */

	startService() {
		window.sessionStorage.removeItem(START_FLAG);

		return common.callSetService('enable')
			.then(() => common.callSetService('restart'))
			.then((res) => (res?.error || res?.result === false)
				? E('div', { 'class': 'alert-message warning' }, [
					_('The configuration was applied, but radsecproxy could not be started. Check the overview page.')
				])
				: E('div', { 'class': 'alert-message success' }, [
					_('The configuration was applied and radsecproxy was started with autostart enabled.')
				]));
	},

	/* --- Existing configuration ---------------------------------------- */

	renderConfigured(result) {
		const link = (path, label) => E('a', { 'href': L.url('admin/services/radsecproxy', path) }, [ label ]);

		return E([], [
			result ?? E([]),
			E('p', {}, [
				result
					? _('Check the connections to the upstream servers on the overview page. Later changes are made on the regular pages.')
					: _('Quick setup only creates a new configuration. This configuration already has clients, servers or realms; change them on the regular pages.')
			]),
			E('ul', {}, [
				E('li', {}, [ link('overview', _('Overview')), ': ', _('service state, connections and configuration check') ]),
				E('li', {}, [ link('clients', _('Clients')), ', ', link('servers', _('Servers')), ', ', link('realms', _('Realms')) ])
			])
		]);
	},

	/* --- Form ---------------------------------------------------------- */

	buildWidgets(certs) {
		const files = (certs?.files ?? []).filter(f => f.managed);
		const certFiles = files.filter(f => f.kind === 'cert');
		const keyFiles = files.filter(f => f.kind === 'key' && !f.key?.encrypted && !f.key?.error);
		const fileChoices = list => Object.fromEntries([ [ '', _('-- Please choose --') ], ...list.map(f => [ f.path, f.name ]) ]);
		const tlsNames = common.blockNames('tls');
		/* Include values of the global options, as loaded (with pending changes). */
		const globalIncludes = uci.sections('radsecproxy', 'options').flatMap(s => common.includeValues(s));

		const w = {
			listen1812: new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' }),
			listen1813: new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' }),

			clientName: new ui.Textfield(freeName('client', 'ap'), {
				validate: required(v => NAME_RE.test(v) || _('Use letters, digits, ".", "_" and "-".'))
			}),
			clientHosts: new ui.DynamicList([], null, { datatype: 'or(cidr,host)', placeholder: '192.0.2.0/24' }),
			clientSecret: new ui.Textfield('', {
				validate: required(v => SECRET_RE.test(v) || _('Single quotes and line breaks are not allowed.'))
			}),

			server1Name: new ui.Textfield(freeName('server', 'upstream'), {
				validate: required(v => NAME_RE.test(v) || _('Use letters, digits, ".", "_" and "-".'))
			}),
			server1Host: new ui.Textfield('', { datatype: 'host', placeholder: 'radsec.example.org', validate: required(() => true) }),
			server1Port: new ui.Textfield('2083', { datatype: 'port', validate: required(() => true) }),
			server1Status: new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' }),

			server2Enable: new ui.Checkbox('0', { value_enabled: '1', value_disabled: '0' }),
			server2Name: new ui.Textfield(freeName('server', 'upstream2'), {
				validate: v => !this.useServer2() || (v !== '' && NAME_RE.test(v)) || _('Use letters, digits, ".", "_" and "-".')
			}),
			server2Host: new ui.Textfield('', {
				datatype: 'host', placeholder: 'radsec2.example.org',
				validate: v => !this.useServer2() || v !== '' || _('This field is required.')
			}),
			server2Port: new ui.Textfield('2083', { datatype: 'port', optional: true }),
			server2Status: new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' }),

			serverSecret: new ui.Textfield('', {
				optional: true, placeholder: 'radsec',
				validate: v => v === '' || SECRET_RE.test(v) || _('Single quotes and line breaks are not allowed.')
			}),

			tlsBlock: new ui.Select('', Object.fromEntries([ [ '', _('Create a new TLS block') ], ...tlsNames.map(n => [ n, _('Use the TLS block "%s"').format(n) ]) ]), { sort: false }),
			caFile: new ui.Select('', fileChoices(certFiles), { sort: false }),
			certFile: new ui.Select('', fileChoices(certFiles), { sort: false }),
			keyFile: new ui.Select('', fileChoices(keyFiles), { sort: false }),

			dropInclude: globalIncludes.length ? new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' }) : null,
			start: new ui.Checkbox('1', { value_enabled: '1', value_disabled: '0' })
		};

		this.files = files;
		this.globalIncludes = globalIncludes;

		return w;
	},

	useServer2() {
		return this.w?.server2Enable.getValue() === '1';
	},

	newTls() {
		return this.w.tlsBlock.getValue() === '';
	},

	/* Whether the chosen key belongs to the chosen certificate. */
	keyMatch() {
		const cert = this.files.find(f => f.path === this.w.certFile.getValue());
		const key = this.files.find(f => f.path === this.w.keyFile.getValue());

		if (!cert?.certs?.[0]?.pubkey || !key?.key?.pubkey)
			return null;

		return cert.certs[0].pubkey === key.key.pubkey;
	},

	updateDynamic() {
		const w = this.w;
		const secret = w.clientSecret.getValue() ?? '';
		const weak = secret.length > 0 && secret.length <= WEAK_SECRET_LENGTH;
		const match = this.keyMatch();

		this.nodes.server2.style.display = this.useServer2() ? '' : 'none';
		this.nodes.tlsFiles.style.display = this.newTls() ? '' : 'none';

		dom.content(this.nodes.secretHint, weak
			? E('span', { 'style': 'color:#c86400' }, [ _('radsecproxy warns about secrets of %d characters or fewer. It accepts this one, but use a longer secret on both ends.').format(WEAK_SECRET_LENGTH) ])
			: '');

		dom.content(this.nodes.keyMatch, (match == null) ? '' : E('span', {
			'style': match ? 'color:#2e7d32' : 'color:#c62828'
		}, [ match ? _('The private key matches the certificate.') : _('The private key does not match the certificate.') ]));
	},

	handleGenerateSecret(ev) {
		this.w.clientSecret.setValue(randomSecret());
		this.w.clientSecret.triggerValidation();
		this.updateDynamic();
	},

	/* --- Collect and check --------------------------------------------- */

	collect() {
		const w = this.w;
		const errors = [];
		const widgets = [ w.clientName, w.clientSecret, w.server1Name, w.server1Host, w.server1Port, w.serverSecret ];

		if (this.useServer2())
			widgets.push(w.server2Name, w.server2Host, w.server2Port);

		for (const x of widgets)
			x.triggerValidation();

		if (widgets.some(x => !x.isValid()))
			errors.push(_('Some fields are not valid. Check the fields marked in red.'));

		const listen = [];

		if (w.listen1812.getValue() === '1')
			listen.push('*:1812');

		if (w.listen1813.getValue() === '1')
			listen.push('*:1813');

		if (!listen.length)
			errors.push(_('Select at least one listen port.'));

		const hosts = L.toArray(w.clientHosts.getValue());

		if (!hosts.length)
			errors.push(_('Add the address or prefix of at least one access point.'));

		const servers = [ {
			name: w.server1Name.getValue(), host: w.server1Host.getValue(),
			port: w.server1Port.getValue(), status: w.server1Status.getValue() === '1'
		} ];

		if (this.useServer2())
			servers.push({
				name: w.server2Name.getValue(), host: w.server2Host.getValue(),
				port: w.server2Port.getValue() || '2083', status: w.server2Status.getValue() === '1'
			});

		if (servers.length === 2 && servers[0].name === servers[1].name)
			errors.push(_('The two servers need different names.'));

		let tls;

		if (this.newTls()) {
			tls = {
				create: true,
				name: freeName('tls', 'default'),
				ca: w.caFile.getValue(),
				cert: w.certFile.getValue(),
				key: w.keyFile.getValue()
			};

			if (!tls.ca || !tls.cert || !tls.key)
				errors.push(_('Choose the CA certificate, the certificate and the private key.'));
			else if (this.keyMatch() === false)
				errors.push(_('The private key does not match the certificate.'));
		}
		else {
			tls = { create: false, name: w.tlsBlock.getValue() };
		}

		return {
			errors,
			listen,
			dropInclude: w.dropInclude?.getValue() === '1',
			client: { name: w.clientName.getValue(), hosts, secret: w.clientSecret.getValue() },
			servers,
			serverSecret: w.serverSecret.getValue() ?? '',
			tls,
			start: w.start.getValue() === '1'
		};
	},

	/* The planned configuration in the format of radsecproxy.conf. */
	preview(c) {
		const q = v => "'%s'".format(v);
		const lines = [];

		lines.push(...c.listen.map(l => '    ListenUDP %s'.format(q(l))));

		if (c.tls.create)
			lines.push('tls %s {'.format(q(c.tls.name)),
				'    CACertificateFile %s'.format(q(c.tls.ca)),
				'    certificateFile %s'.format(q(c.tls.cert)),
				'    certificateKeyFile %s'.format(q(c.tls.key)),
				'}');

		lines.push('client %s {'.format(q(c.client.name)),
			...c.client.hosts.map(h => '    host %s'.format(q(h))),
			"    type 'udp'",
			"    secret '********'",
			'}');

		for (const s of c.servers)
			lines.push('server %s {'.format(q(s.name)),
				'    host %s'.format(q(s.host)),
				'    port %s'.format(q(s.port)),
				"    type 'tls'",
				...(c.serverSecret ? [ "    secret '********'" ] : []),
				'    tls %s'.format(q(c.tls.name)),
				...(s.status ? [ '    statusServer on' ] : []),
				'}');

		lines.push("realm '*' {",
			...c.servers.map(s => '    server %s'.format(q(s.name))),
			...c.servers.map(s => '    accountingServer %s'.format(q(s.name))),
			'}');

		return lines.join('\n');
	},

	handleReview(ev) {
		const c = this.collect();

		if (c.errors.length) {
			ui.addTimeLimitedNotification(null, E('ul', {}, c.errors.map(e => E('li', {}, [ e ]))), 8000, 'warning');
			return;
		}

		const nodes = [
			E('p', {}, [ _('These settings will be added and applied:') ]),
			E('pre', { 'class': 'command-output' }, [ this.preview(c) ])
		];

		if (c.dropInclude)
			nodes.push(E('p', {}, [
				_('The global options stop reading %s. No file is deleted.').format(this.globalIncludes.join(', '))
			]));

		nodes.push(
			E('p', {}, [ c.start
				? _('After applying, radsecproxy is started and autostart is enabled.')
				: _('radsecproxy is not started. Start it on the overview page.') ]),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, [ _('Back') ]),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-positive important',
					'click': ui.createHandlerFn(this, 'handleCreate', c)
				}, [ _('Save & Apply') ])
			])
		);

		ui.showModal(_('Quick setup'), nodes);
	},

	/* --- Create -------------------------------------------------------- */

	handleCreate(c, ev) {
		return common.backupOnce().then(() => {
			/* Global options: listen ports and, if agreed, no Include. */
			let opts = uci.sections('radsecproxy', 'options')[0]?.['.name'];

			if (!opts)
				opts = uci.add('radsecproxy', 'options');

			uci.set('radsecproxy', opts, 'ListenUDP', c.listen);
			uci.unset('radsecproxy', opts, 'listenudp');

			if (c.dropInclude) {
				uci.unset('radsecproxy', opts, 'Include');
				uci.unset('radsecproxy', opts, 'include');
			}

			if (c.tls.create) {
				const t = uci.add('radsecproxy', 'tls');

				uci.set('radsecproxy', t, 'name', c.tls.name);
				uci.set('radsecproxy', t, 'CACertificateFile', c.tls.ca);
				uci.set('radsecproxy', t, 'certificateFile', c.tls.cert);
				uci.set('radsecproxy', t, 'certificateKeyFile', c.tls.key);
			}

			const cl = uci.add('radsecproxy', 'client');

			uci.set('radsecproxy', cl, 'name', c.client.name);
			uci.set('radsecproxy', cl, 'type', 'udp');
			uci.set('radsecproxy', cl, 'host', c.client.hosts);
			uci.set('radsecproxy', cl, 'secret', c.client.secret);

			for (const s of c.servers) {
				const sv = uci.add('radsecproxy', 'server');

				uci.set('radsecproxy', sv, 'name', s.name);
				uci.set('radsecproxy', sv, 'type', 'tls');
				uci.set('radsecproxy', sv, 'host', s.host);
				uci.set('radsecproxy', sv, 'port', s.port);
				uci.set('radsecproxy', sv, 'tls', c.tls.name);

				if (c.serverSecret)
					uci.set('radsecproxy', sv, 'secret', c.serverSecret);

				if (s.status)
					uci.set('radsecproxy', sv, 'statusServer', '1');
			}

			const r = uci.add('radsecproxy', 'realm');

			uci.set('radsecproxy', r, 'name', '*');
			uci.set('radsecproxy', r, 'server', c.servers.map(s => s.name));
			uci.set('radsecproxy', r, 'accountingServer', c.servers.map(s => s.name));

			return uci.save();
		}).then(() => {
			if (c.start)
				window.sessionStorage.setItem(START_FLAG, '1');

			ui.hideModal();
			ui.changes.apply(true);
		}).catch((err) => {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, [ _('The configuration was not created: %s').format(err.message) ]), 'error');
		});
	},

	/* --- Page ---------------------------------------------------------- */

	render([ , certs ]) {
		const header = [
			E('h2', {}, [ _('RadSec Proxy') ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('Quick setup for access points that send RADIUS over UDP to this device, which forwards the requests to upstream RadSec (RADIUS over TLS) servers.')
			])
		];
		const existing = [ 'client', 'server', 'realm' ].some(t => uci.sections('radsecproxy', t).length > 0);
		const pendingStart = window.sessionStorage.getItem(START_FLAG) === '1';

		if (existing) {
			const target = E('div', {}, [ pendingStart ? E('p', { 'class': 'spinning' }, [ _('Starting radsecproxy…') ]) : E([]) ]);

			if (pendingStart)
				this.startService().then(res => dom.content(target, this.renderConfigured(res)));
			else
				dom.content(target, this.renderConfigured(null));

			return E([], [ ...header, target ]);
		}

		window.sessionStorage.removeItem(START_FLAG);

		const w = this.w = this.buildWidgets(certs);
		const n = this.nodes = {
			secretHint: E('div', { 'class': 'cbi-value-description' }),
			keyMatch: E('div', { 'class': 'cbi-value-description' })
		};
		const hasFiles = this.files.some(f => f.kind === 'cert') && this.files.some(f => f.kind === 'key');
		const certLink = E('a', { 'href': L.url('admin/services/radsecproxy/certificates') }, [ _('Open the Certificates page') ]);

		n.server2 = E('div', {}, [
			row(_('Name'), w.server2Name.render()),
			row(_('Host'), w.server2Host.render()),
			row(_('Port'), w.server2Port.render()),
			row(_('Status-Server'), w.server2Status.render())
		]);

		n.tlsFiles = E('div', {}, [
			hasFiles ? E([]) : E('div', { 'class': 'alert-message notice' }, [
				E('p', {}, [ _('No certificate or private key is stored yet. Upload them, or create a key and a CSR, on the Certificates page.') ]),
				E('p', {}, [ certLink ])
			]),
			row(_('CA certificate file'), w.caFile.render(), _('The CA that issued the certificates of the upstream servers.')),
			row(_('Certificate file'), w.certFile.render(), _('The client certificate of this device.')),
			row(_('Private key file'), w.keyFile.render()),
			n.keyMatch
		]);

		const secretField = E('div', {}, [
			w.clientSecret.render(),
			' ',
			E('button', { 'class': 'cbi-button cbi-button-neutral', 'click': ui.createHandlerFn(this, 'handleGenerateSecret') }, [ _('Generate') ])
		]);

		const sections = [
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('1. Listen') ]),
				row(_('UDP 1812 (authentication)'), w.listen1812.render()),
				row(_('UDP 1813 (accounting)'), w.listen1813.render(), _('radsecproxy listens on all addresses. The firewall is not changed; if the access points are not in the LAN zone, allow UDP 1812 and 1813 from them.')),
				w.dropInclude ? row(_('External configuration file'), w.dropInclude.render(),
					_('Stop reading %s (recommended for the default configuration). No file is deleted.').format(this.globalIncludes.join(', '))) : E([])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('2. Access points (RADIUS over UDP)') ]),
				row(_('Name'), w.clientName.render()),
				row(_('Addresses'), w.clientHosts.render(), _('IP addresses, prefixes such as 192.0.2.0/24, or host names of the access points.')),
				row(_('Shared secret'), secretField, _('Set the same secret on the access points.')),
				n.secretHint
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('3. Upstream servers (RadSec)') ]),
				row(_('Name'), w.server1Name.render()),
				row(_('Host'), w.server1Host.render(), _('Use the host name in the certificate of the server (CN or subjectAltName); radsecproxy checks it.')),
				row(_('Port'), w.server1Port.render(), _('The standard RadSec port is 2083. Use the port your provider gives.')),
				row(_('Status-Server'), w.server1Status.render(), _('Turn off if the server does not support Status-Server.')),
				row(_('Second server'), w.server2Enable.render(), _('Requests go to the second server when the first one does not respond.')),
				n.server2,
				row(_('Shared secret'), w.serverSecret.render(), _('Leave empty to use the RadSec default "radsec", unless your provider gives another secret. Used for both servers.'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('4. TLS') ]),
				row(_('TLS block'), w.tlsBlock.render()),
				n.tlsFiles
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ _('5. Create') ]),
				row(_('Start radsecproxy'), w.start.render(), _('Start radsecproxy after applying, and enable autostart.')),
				E('p', {}, [ _('A realm "*" is created that sends all authentication and accounting requests to the upstream servers.') ]),
				E('button', { 'class': 'cbi-button cbi-button-action important', 'click': ui.createHandlerFn(this, 'handleReview') }, [ _('Review…') ])
			])
		];

		/* A real element (not a fragment), so that it receives the events below. */
		const view = E('div', {}, [ ...header, ...sections ]);

		/* Update the dependent parts whenever a field changes. */
		view.addEventListener('widget-change', () => this.updateDynamic());
		view.addEventListener('keyup', () => this.updateDynamic());
		window.setTimeout(() => this.updateDynamic(), 0);

		return view;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
