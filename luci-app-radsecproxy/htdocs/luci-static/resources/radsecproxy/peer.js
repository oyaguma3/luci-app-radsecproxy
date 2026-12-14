// SPDX-License-Identifier: Apache-2.0
'use strict';
'require baseclass';
'require dom';
'require form';
'require uci';
'require radsecproxy.common as common';

/*
 * Options shared by client and server blocks. kind is 'client' or 'server'.
 */

const TRANSPORTS = [ [ 'udp', 'UDP' ], [ 'tcp', 'TCP' ], [ 'tls', 'TLS' ], [ 'dtls', 'DTLS' ] ];

/* Show an option only for TLS/DTLS, but keep its value otherwise. */
function tlsOnly(opt) {
	opt.depends({ type: /^(tls|dtls)$/i });
	opt.retain = true;
	return opt;
}

/*
 * radsecproxy 1.11 warns about secrets of UDP and TCP blocks of up to this
 * length (its message says "at least 10", but 10 characters still warn).
 */
const WEAK_SECRET_LENGTH = 10;

/*
 * The widget of another option of the same section. Edit dialogs are not
 * part of the section's own map, so look the widget up in the document.
 */
function siblingWidget(opt, section_id, name) {
	const node = document.getElementById('cbid.%s.%s.%s'.format(opt.map.config, section_id, name));

	return node ? dom.findClassInstance(node) : null;
}

/*
 * Show a note under the shared secret when radsecproxy would warn about its
 * length. This does not block saving: radsecproxy still accepts the value.
 */
function weakSecretHint(opt) {
	const validate = opt.validate;

	opt.validate = function(section_id, value) {
		/* The field may not be in the document yet while it is rendered. */
		window.setTimeout(() => {
			const input = document.getElementById(opt.cbid(section_id));
			const field = input?.closest('.cbi-value-field');

			if (!field)
				return;

			const widget = siblingWidget(opt, section_id, 'type');
			const type = String(widget ? widget.getValue() : (uci.get(opt.map.config, section_id, 'type') ?? '')).toLowerCase();
			const weak = (type === 'udp' || type === 'tcp') && value != null &&
				value.length > 0 && value.length <= WEAK_SECRET_LENGTH;
			let hint = field.querySelector('.radsecproxy-secret-hint');

			if (weak && !hint) {
				hint = E('div', { 'class': 'cbi-value-description radsecproxy-secret-hint', 'style': 'color:#c86400' }, [
					_('radsecproxy warns about secrets of %d characters or fewer. It accepts this one, but use a longer secret on both ends.').format(WEAK_SECRET_LENGTH)
				]);
				field.appendChild(hint);
			}
			else if (!weak && hint) {
				hint.remove();
			}
		}, 0);

		return validate.call(this, section_id, value);
	};
}

return baseclass.extend({
	/* Columns and basic settings. */
	general(s, kind) {
		let o;

		o = common.option(s, 'general', form.ListValue, 'type', _('Transport'),
			_('UDP and TCP send most RADIUS data unencrypted; use them only in trusted networks.'));
		for (const [ k, v ] of TRANSPORTS)
			o.value(k, v);
		o.rmempty = false;
		/* The note about short secrets depends on the transport. */
		o.onchange = function(ev, section_id) {
			siblingWidget(this, section_id, 'secret')?.triggerValidation();
		};

		o = common.listOption(s, 'general', 'host', _('Host'),
			(kind === 'client')
				? _('Address, prefix (address/length) or host name of the client. Enclose IPv6 addresses in brackets. Without a host, the block name is used.')
				: _('Address or host name of the server, optionally with <code>:port</code>. Enclose IPv6 addresses in brackets. Without a host, the block name is used.'),
			null, null);

		if (kind === 'server') {
			o = common.option(s, 'general', form.Value, 'port', _('Port'),
				_('Default: 1812 for UDP and TCP, 2083 for TLS and DTLS.'));
			o.datatype = 'port';
			o.modalonly = true;
		}

		o = common.option(s, 'general', form.Value, 'secret', _('Shared secret'),
			_('Required for UDP and TCP. For TLS it defaults to <code>radsec</code>, and for DTLS the standard value is <code>radius/dtls</code>.'));
		o.password = true;
		o.modalonly = true;
		weakSecretHint(o);
	},

	/* TLS/DTLS settings. */
	tls(s, kind) {
		let o;

		o = tlsOnly(common.reference(s, 'tls', form.ListValue, 'tls', _('TLS block'),
			(kind === 'client')
				? _('Default: the TLS block named <code>defaultClient</code>, otherwise <code>default</code>.')
				: _('Default: the TLS block named <code>defaultServer</code>, otherwise <code>default</code>.'),
			'tls', _('Default')));
		o.modalonly = true;

		o = tlsOnly(common.triState(s, 'tls', 'certificateNameCheck', _('Certificate name check'),
			_('Check that the certificate CN or subjectAltName matches the host or block name.'),
			_('Default (on)')));
		o.modalonly = true;

		o = tlsOnly(common.listOption(s, 'tls', 'matchCertificateAttribute', _('Match certificate attribute'),
			_('Additional checks on the peer certificate, e.g. <code>CN:/^radius\\.example\\.com$/</code> or <code>SubjectAltName:DNS:/\\.example\\.com$/</code>. All must match.'),
			null, null));
		o.modalonly = true;
	},

	/* Rewrites, TTL, address family. */
	advanced(s, kind) {
		let o;

		o = common.reference(s, 'advanced', form.ListValue, 'rewriteIn', _('Rewrite in'),
			(kind === 'client')
				? _('Rewrite block applied to requests from this client. Default: <code>defaultClient</code>, otherwise <code>default</code>.')
				: _('Rewrite block applied to responses from this server. Default: <code>defaultServer</code>, otherwise <code>default</code>.'),
			'rewrite', _('Default'));
		o.modalonly = true;

		o = common.reference(s, 'advanced', form.ListValue, 'rewriteOut', _('Rewrite out'),
			(kind === 'client')
				? _('Rewrite block applied to responses sent to this client.')
				: _('Rewrite block applied to requests sent to this server.'),
			'rewrite', _('None'));
		o.modalonly = true;

		o = common.reference(s, 'advanced', form.ListValue, 'rewrite', _('Rewrite (deprecated)'),
			_('Deprecated by radsecproxy; use "Rewrite in" instead.'),
			'rewrite', _('None'));
		o.modalonly = true;

		o = common.option(s, 'advanced', form.Value, 'AddTTL', _('Add TTL'),
			(kind === 'client')
				? _('Overrides the global setting for messages sent to this client (1-255).')
				: _('Overrides the global setting for messages sent to this server (1-255).'));
		o.datatype = 'range(1,255)';
		o.modalonly = true;

		o = common.triState(s, 'advanced', 'IPv4Only', _('IPv4 only'),
			_('Resolve host names to IPv4 addresses only.'), _('Default (global setting)'));
		o.modalonly = true;

		o = common.triState(s, 'advanced', 'IPv6Only', _('IPv6 only'),
			_('Resolve host names to IPv6 addresses only.'), _('Default (global setting)'));
		o.modalonly = true;
		o.validate = function(section_id, value) {
			if (value === '1' && this.section.formvalue(section_id, 'IPv4Only') === '1')
				return _('"IPv4 only" and "IPv6 only" cannot both be on.');

			return true;
		};
	},

	/* Grid section with the common setup. */
	section(m, kind, title, description) {
		const s = m.section(form.GridSection, kind, title, description);

		s.anonymous = true;
		s.addremove = true;
		s.nodescriptions = true;
		s.modaltitle = (section_id) => ((kind === 'client') ? _('Client') : _('Server')) +
			' » ' + (uci.get('radsecproxy', section_id, 'name') || _('New'));

		s.tab('general', _('General'));
		s.tab('tls', _('TLS'));
		s.tab('advanced', _('Advanced'));

		return s;
	}
});
