// SPDX-License-Identifier: Apache-2.0
'use strict';
'require form';
'require uci';
'require radsecproxy.common as common';

return common.RadsecView.extend({
	load() {
		return Promise.all([
			uci.load('radsecproxy'),
			L.resolveDefault(common.callGetCertificates(), { files: [] })
		]);
	},

	/* Offer the stored files as choices; any other path can still be typed. */
	addFileChoices(opt, files, kind) {
		for (const f of files) {
			if (!f.managed || f.kind !== kind)
				continue;

			let label = f.path;

			if (kind === 'cert') {
				const st = common.fileExpiry(f);
				label = '%s (%s, %s)'.format(f.path, f.certs?.[0]?.subject ?? '?', common.expiryText(st));
			}

			opt.value(f.path, label);
		}
	},

	render([ , certs ]) {
		const files = certs?.files ?? [];

		const m = new form.Map('radsecproxy', _('RadSec Proxy'));

		const s = m.section(form.GridSection, 'tls', _('TLS'),
			_('Certificates and keys for TLS and DTLS clients and servers. A client or server without a TLS setting uses the block named <code>defaultClient</code> or <code>defaultServer</code> if defined, otherwise <code>default</code>.'));
		s.anonymous = true;
		s.addremove = true;
		s.nodescriptions = true;
		s.modaltitle = (section_id) => _('TLS block') + ' » ' + (uci.get('radsecproxy', section_id, 'name') || _('New'));

		let o;

		o = common.blockName(s, 'tls', _('Name'),
			_('Use <code>default</code> to apply this block to all TLS/DTLS clients and servers that do not select one.'));

		o = common.option(s, null, form.Value, 'CACertificateFile', _('CA certificate file'),
			_('CA certificates (and optionally CRLs) used to verify the peer certificate. Upload files on the Certificates page.'));
		o.validate = common.validateFilePath;
		this.addFileChoices(o, files, 'cert');

		o = common.option(s, null, form.Value, 'certificateFile', _('Certificate file'),
			_('The certificate this proxy presents. The file may also contain the certificate chain.'));
		o.validate = common.validateFilePath;
		this.addFileChoices(o, files, 'cert');

		o = common.option(s, null, form.Value, 'certificateKeyFile', _('Private key file'),
			_('The private key of the certificate.'));
		o.validate = common.validateFilePath;
		this.addFileChoices(o, files, 'key');
		o.modalonly = true;

		o = common.option(s, null, form.Value, 'certificateKeyPassword', _('Private key password'),
			_('Password to decrypt the private key, if it is encrypted.'));
		o.password = true;
		o.modalonly = true;

		o = common.option(s, null, form.Value, 'CACertificatePath', _('CA certificate directory'),
			_('Directory to search for CA certificates and CRLs. The files need hashed symbolic links (see openssl-rehash). The CA certificate file is usually simpler.'));
		o.validate = common.validateFilePath;
		o.modalonly = true;

		o = common.triState(s, null, 'CRLCheck', _('CRL check'),
			_('Check peer certificates against CRLs. When on, every CA must provide a CRL; radsecproxy does not download CRLs itself.'),
			_('Default (off)'));
		o.modalonly = true;

		o = common.option(s, null, form.Value, 'cacheExpiry', _('CA cache expiry'),
			_('Seconds after which the CA and CRL files are read again. By default they are read once at startup. 0 disables caching (slow); a negative value disables expiry.'));
		o.validate = function(section_id, value) {
			return (common.isEmpty(value) || /^-?\d+$/.test(value)) ? true : _('Expecting an integer.');
		};
		o.modalonly = true;

		o = common.listOption(s, null, 'policyOID', _('Policy OIDs'),
			_('Require the peer certificate to have at least one of these certificate policies.'),
			/^\d+(\.\d+)+$/, _('Expecting an OID such as 1.3.6.1.4.1.25178.3.1.1.'));
		o.modalonly = true;

		return m.render();
	}
});
