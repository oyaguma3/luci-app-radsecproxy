// SPDX-License-Identifier: Apache-2.0
'use strict';
'require form';
'require uci';
'require radsecproxy.common as common';

/*
 * Global ("options" section) settings.
 *
 * Only the options that the OpenWrt 25.12 init script converts are offered.
 * "Include" is shown on the overview page and never changed here.
 */

return common.RadsecView.extend({
	load() {
		return uci.load('radsecproxy');
	},

	render() {
		const m = new form.Map('radsecproxy', _('RadSec Proxy'),
			_('radsecproxy is a generic RADIUS proxy that supports RADIUS over UDP, TCP, TLS (RadSec) and DTLS.'));

		const s = m.section(form.TypedSection, 'options', _('Global Options'));
		s.anonymous = true;
		/* Allow creating the section only when there is none. */
		s.addremove = (uci.sections('radsecproxy', 'options').length === 0);

		s.tab('general', _('General'));
		s.tab('listen', _('Listen and Source'));
		s.tab('advanced', _('Advanced'));
		s.tab('fticks', _('F-Ticks'));

		let o;

		/* General */

		o = common.option(s, 'general', form.ListValue, 'LogLevel', _('Log level'));
		o.value('', _('Default (2)'));
		o.value('1', _('1 - Serious errors only'));
		o.value('2', _('2 - Errors, warnings and some information'));
		o.value('3', '3');
		o.value('4', '4');
		o.value('5', _('5 - Everything'));

		o = common.option(s, 'general', form.Value, 'LogDestination', _('Log destination'),
			_('A syslog URL such as <code>x-syslog:///LOG_LOCAL0</code> or a file URL such as <code>file:///tmp/radsecproxy.log</code>. Note that the OpenWrt service runs radsecproxy in the foreground (<code>-f</code>), and the radsecproxy documentation states that this option is ignored in that case. By default, messages go to syslog with the daemon facility.'));
		o.placeholder = 'x-syslog:///';

		/* Listen and Source */

		for (const proto of [ 'UDP', 'TCP', 'TLS', 'DTLS' ]) {
			o = common.option(s, 'listen', form.DynamicList, 'Listen' + proto,
				_('Listen (%s)').format(proto),
				_('Address and port to accept %s connections on, e.g. <code>*:%s</code>, <code>192.0.2.1</code> or <code>[2001:db8::1]:%s</code>. Without this option, radsecproxy listens on the default port if any client uses this transport.')
					.format(proto, (proto === 'UDP' || proto === 'TCP') ? '1812' : '2083', (proto === 'UDP' || proto === 'TCP') ? '1812' : '2083'));
			o.validate = function(section_id, value) {
				const r = common.validateConfValue(section_id, value);
				return (r === true) ? common.validateListenAddress(section_id, value) : r;
			};
		}

		for (const proto of [ 'UDP', 'TCP', 'TLS', 'DTLS' ]) {
			o = common.option(s, 'listen', form.Value, 'Source' + proto,
				_('Source (%s)').format(proto),
				_('Source address and/or port for outgoing %s connections. Same syntax as the listen options.').format(proto));
			o.validate = function(section_id, value) {
				const r = common.validateConfValue(section_id, value);
				return (r === true) ? common.validateListenAddress(section_id, value) : r;
			};
		}

		/* Advanced */

		o = common.triState(s, 'advanced', 'LoopPrevention', _('Loop prevention'),
			_('Never send a request to a server that has the same name as the client it was received from. Can be overridden per server.'),
			_('Default (off)'));

		o = common.triState(s, 'advanced', 'IPv4Only', _('IPv4 only'),
			_('Resolve host names to IPv4 addresses only. Can be overridden per client and server.'),
			_('Default (off)'));

		o = common.triState(s, 'advanced', 'IPv6Only', _('IPv6 only'),
			_('Resolve host names to IPv6 addresses only. Can be overridden per client and server.'),
			_('Default (off)'));
		o.validate = function(section_id, value) {
			if (value === '1' && this.section.formvalue(section_id, 'IPv4Only') === '1')
				return _('"IPv4 only" and "IPv6 only" cannot both be on.');

			return true;
		};

		o = common.option(s, 'advanced', form.Value, 'AddTTL', _('Add TTL'),
			_('When forwarding a message without a TTL attribute, add one with this value (1-255). Can be overridden per client and server.'));
		o.datatype = 'range(1,255)';

		o = common.option(s, 'advanced', form.Value, 'TTLAttribute', _('TTL attribute'),
			_('Change the attribute used as TTL: an attribute number, or <code>vendor:attribute</code>. Only change this if you know what you are doing.'));
		o.validate = function(section_id, value) {
			const r = common.validateConfValue(section_id, value);

			if (r !== true || common.isEmpty(value))
				return r;

			return /^\d+(:\d+)?$/.test(value) ? true : _('Expecting a number or "vendor:attribute".');
		};

		o = common.option(s, 'advanced', form.Value, 'PidFile', _('PID file'),
			_('File to write the process ID to. Usually not needed, because the OpenWrt service manager (procd) supervises the process.'));
		o.placeholder = '/var/run/radsecproxy.pid';
		o.validate = common.validateFilePath;

		/* F-Ticks */

		o = common.option(s, 'fticks', form.ListValue, 'FTicksReporting', _('F-Ticks reporting'),
			_('F-Ticks logging of authentication events, as used in eduroam.'));
		o.value('', _('Default (None)'));
		o.value('None', 'None');
		o.value('Basic', 'Basic');
		o.value('Full', 'Full');

		o = common.option(s, 'fticks', form.ListValue, 'FTicksMAC', _('MAC address in F-Ticks'),
			_('How the MAC address (Calling-Station-Id) is logged. The default, VendorKeyHashed, requires a key. Consider user privacy before choosing Original, VendorHashed or FullyHashed.'));
		o.value('', _('Default (VendorKeyHashed)'));
		for (const v of [ 'Static', 'Original', 'VendorHashed', 'VendorKeyHashed', 'FullyHashed', 'FullyKeyHashed' ])
			o.value(v, v);

		o = common.option(s, 'fticks', form.Value, 'FTicksKey', _('F-Ticks key'),
			_('Key for the HMAC used by VendorKeyHashed and FullyKeyHashed.'));
		o.password = true;

		o = common.option(s, 'fticks', form.Value, 'FTicksSyslogFacility', _('F-Ticks syslog facility'),
			_('Dedicated syslog facility for F-Ticks messages, e.g. <code>x-syslog:///LOG_LOCAL5</code>. File URLs are not supported.'));

		return m.render();
	}
});
