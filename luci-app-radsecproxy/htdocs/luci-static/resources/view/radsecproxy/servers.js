// SPDX-License-Identifier: Apache-2.0
'use strict';
'require form';
'require uci';
'require radsecproxy.common as common';
'require radsecproxy.peer as peer';

return common.RadsecView.extend({
	load() {
		return uci.load('radsecproxy');
	},

	render() {
		const m = new form.Map('radsecproxy', _('RadSec Proxy'));

		const s = peer.section(m, 'server', _('Servers'),
			_('RADIUS servers or proxies that requests are forwarded to. Realms select them by name.'));

		let o;

		o = common.blockName(s, 'server', _('Name'),
			_('A descriptive name, or the server address or host name when no host is set.'), 'general');

		peer.general(s, 'server');

		o = common.triState(s, 'general', 'statusServer', _('Status-Server'),
			_('Send Status-Server messages to check that the server is alive. Only use this if the server supports it. The OpenWrt service only supports on and off for this option.'),
			_('Default (off)'));
		o.modalonly = true;

		o = common.option(s, 'general', form.Value, 'retryCount', _('Retry count'),
			_('Retries for UDP and DTLS (default 2). TCP and TLS do not retry.'));
		o.datatype = 'uinteger';
		o.modalonly = true;

		o = common.option(s, 'general', form.Value, 'retryInterval', _('Retry interval'),
			_('Seconds between retries (default 5).'));
		o.datatype = 'uinteger';
		o.modalonly = true;

		o = common.option(s, 'general', form.Value, 'dynamicLookupCommand', _('Dynamic lookup'),
			_('Find the server for a realm at run time: <code>naptr:service</code>, <code>srv:prefix</code>, or the full path of an executable. This block is then used as a template.'));
		o.modalonly = true;

		peer.tls(s, 'server');
		peer.advanced(s, 'server');

		o = common.triState(s, 'advanced', 'LoopPrevention', _('Loop prevention'),
			_('Never send a request to this server if it came from a client with the same name.'),
			_('Default (global setting)'));
		o.modalonly = true;

		return m.render();
	}
});
