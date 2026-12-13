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

		const s = peer.section(m, 'client', _('Clients'),
			_('RADIUS clients (NAS or other proxies) that may send requests to this proxy. A request is accepted from the first client whose host matches its source address.'));

		let o;

		o = common.blockName(s, 'client', _('Name'),
			_('A descriptive name, or the client address, prefix or host name when no host is set.'), 'general');

		peer.general(s, 'client');

		o = common.option(s, 'general', form.Value, 'duplicateInterval', _('Duplicate interval'),
			_('Seconds during which a repeated request from this client is treated as a duplicate.'));
		o.datatype = 'uinteger';
		o.modalonly = true;

		peer.tls(s, 'client');
		peer.advanced(s, 'client');

		o = common.option(s, 'advanced', form.Value, 'rewriteAttribute', _('Rewrite User-Name'),
			_('Rewrite the User-Name of forwarded requests and restore it in the reply, e.g. <code>User-Name:/^(.*)@local$/\\1@example.com/</code>.'));
		o.modalonly = true;

		o = common.option(s, 'advanced', form.Value, 'fticksVISCOUNTRY', _('F-Ticks country'),
			_('Two-letter country code to report in F-Ticks logging; makes this client eligible for F-Ticks.'));
		o.validate = function(section_id, value) {
			return (common.isEmpty(value) || /^[A-Za-z]{2}$/.test(value)) ? true : _('Expecting a two-letter country code.');
		};
		o.modalonly = true;

		o = common.option(s, 'advanced', form.Value, 'fticksVISINST', _('F-Ticks institution'),
			_('Institution to report in F-Ticks logging. Default: the client name.'));
		o.modalonly = true;

		return m.render();
	}
});
