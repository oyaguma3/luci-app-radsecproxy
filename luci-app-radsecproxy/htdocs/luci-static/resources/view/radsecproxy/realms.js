// SPDX-License-Identifier: Apache-2.0
'use strict';
'require form';
'require uci';
'require radsecproxy.common as common';

return common.RadsecView.extend({
	load() {
		return uci.load('radsecproxy');
	},

	render() {
		const m = new form.Map('radsecproxy', _('RadSec Proxy'));

		const s = m.section(form.GridSection, 'realm', _('Realms'),
			_('Where requests are forwarded, by the realm of the User-Name. Realms are matched from top to bottom and the first match is used; drag the rows to change the order. Put the realm <code>*</code> last.'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.nodescriptions = true;
		s.modaltitle = (section_id) => _('Realm') + ' » ' + (uci.get('radsecproxy', section_id, 'name') || _('New'));

		let o;

		o = common.blockName(s, 'realm', _('Realm'),
			_('<code>example.com</code> matches the part after @ exactly (ignoring case); <code>*</code> matches everything; a name starting with / is a regular expression on the whole User-Name, e.g. <code>/@example\\.com$/</code>.'));

		o = common.reference(s, null, form.DynamicList, 'server', _('Servers'),
			_('Servers to forward authentication requests to, in order of preference (fail-over). Without a server, requests are rejected.'),
			'server');

		o = common.reference(s, null, form.DynamicList, 'accountingServer', _('Accounting servers'),
			_('Servers to forward accounting requests to. Without one, accounting requests are ignored.'),
			'server');
		o.modalonly = true;

		o = common.triState(s, null, 'accountingResponse', _('Accounting response'),
			_('Reply to accounting requests when there is no accounting server, instead of ignoring them.'),
			_('Default (off)'));
		o.modalonly = true;

		o = common.option(s, null, form.Value, 'replyMessage', _('Reply message'),
			_('Message sent with the Access-Reject when there is no server for this realm.'));
		o.modalonly = true;

		return m.render();
	}
});
