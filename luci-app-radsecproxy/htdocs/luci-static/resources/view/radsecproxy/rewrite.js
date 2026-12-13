// SPDX-License-Identifier: Apache-2.0
'use strict';
'require form';
'require uci';
'require radsecproxy.common as common';

const REWRITE_OPTIONS = [ 'removeAttribute', 'removeVendorAttribute', 'modifyAttribute', 'addAttribute', 'addVendorAttribute' ];

return common.RadsecView.extend({
	load() {
		return uci.load('radsecproxy');
	},

	render() {
		const m = new form.Map('radsecproxy', _('RadSec Proxy'));

		const s = m.section(form.GridSection, 'rewrite', _('Rewrites'),
			_('Rules that add, remove or modify RADIUS attributes. Clients and servers select them with "Rewrite in" and "Rewrite out". On input, a client without a setting uses the block named <code>defaultClient</code>, a server <code>defaultServer</code>, otherwise <code>default</code>. Attributes are given by number. The actions run in this order: remove, modify, add.'));
		s.anonymous = true;
		s.addremove = true;
		s.nodescriptions = true;
		s.modaltitle = (section_id) => _('Rewrite block') + ' » ' + (uci.get('radsecproxy', section_id, 'name') || _('New'));

		let o;

		o = common.blockName(s, 'rewrite');

		o = s.option(form.DummyValue, '_rules', _('Rules'));
		o.modalonly = false;
		o.textvalue = function(section_id) {
			let n = 0;

			for (const opt of REWRITE_OPTIONS)
				n += L.toArray(uci.get('radsecproxy', section_id, opt) ?? uci.get('radsecproxy', section_id, opt.toLowerCase())).length;

			return _('%d rules').format(n);
		};

		o = common.listOption(s, null, 'removeAttribute', _('Remove attribute'),
			_('Attribute number, e.g. <code>25</code>.'),
			/^\d+$/, _('Expecting an attribute number.'));
		o.modalonly = true;

		o = common.listOption(s, null, 'removeVendorAttribute', _('Remove vendor attribute'),
			_('<code>vendor</code> or <code>vendor:subattribute</code>, e.g. <code>311:16</code>.'),
			/^\d+(:\d+)?$/, _('Expecting "vendor" or "vendor:subattribute".'));
		o.modalonly = true;

		o = common.listOption(s, null, 'modifyAttribute', _('Modify attribute'),
			_('<code>attribute:/regex/replacement/</code>, e.g. <code>1:/^(.*)@local$/\\1@example.com/</code>.'),
			/^\d+:\/.*\/.*\/$/, _('Expecting "attribute:/regex/replacement/".'));
		o.modalonly = true;

		o = common.listOption(s, null, 'addAttribute', _('Add attribute'),
			_('<code>attribute:value</code>. A value starting with a digit is taken as a number. Values cannot contain single quotes here, so the quote prefix that forces a string cannot be used.'),
			/^\d+:.+$/, _('Expecting "attribute:value".'));
		o.modalonly = true;

		o = common.listOption(s, null, 'addVendorAttribute', _('Add vendor attribute'),
			_('<code>vendor:subattribute:value</code>.'),
			/^\d+:\d+:.+$/, _('Expecting "vendor:subattribute:value".'));
		o.modalonly = true;

		return m.render();
	}
});
