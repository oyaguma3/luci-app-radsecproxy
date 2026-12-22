// SPDX-License-Identifier: Apache-2.0
'use strict';
'require baseclass';
'require form';
'require rpc';
'require uci';
'require ui';
'require view';

/*
 * Helpers shared by the radsecproxy views.
 *
 * The official init script (/etc/init.d/radsecproxy) reads each option under
 * two spellings only: the one in its own option table (e.g. "LogLevel") and
 * the all-lowercase form ("loglevel"). The table spelling wins; any other
 * spelling (e.g. "Loglevel") is silently ignored.
 *
 * The helpers below therefore:
 *   - display the value from either spelling, preferring the table spelling;
 *   - write only options the user actually changed, always in the table
 *     spelling, and drop the lowercase duplicate at the same time;
 *   - leave untouched options exactly as they are.
 */

const TRUE_VALUES = [ '1', 'yes', 'on', 'true', 'enabled' ];
const FALSE_VALUES = [ '0', 'no', 'off', 'false', 'disabled' ];

/*
 * Options that the OpenWrt 25.12 init script converts, per section type,
 * in the init script's own spelling. "name" is read as is (block name).
 */
const OPTION_TABLE = {
	options: {
		strings: [ 'Include', 'PidFile', 'LogLevel', 'LogDestination', 'FTicksReporting',
			'FTicksMAC', 'FTicksKey', 'FTicksSyslogFacility', 'ListenUDP', 'ListenTCP',
			'ListenTLS', 'ListenDTLS', 'SourceUDP', 'SourceTCP', 'SourceTLS', 'SourceDTLS',
			'TTLAttribute', 'AddTTL' ],
		bools: [ 'LoopPrevention', 'IPv4Only', 'IPv6Only' ]
	},
	tls: {
		strings: [ 'Include', 'CACertificateFile', 'CACertificatePath', 'certificateFile',
			'certificateKeyFile', 'certificateKeyPassword', 'cacheExpiry', 'policyOID' ],
		bools: [ 'CRLCheck' ]
	},
	rewrite: {
		strings: [ 'Include', 'addAttribute', 'addVendorAttribute', 'removeAttribute',
			'removeVendorAttribute', 'modifyAttribute' ],
		bools: []
	},
	client: {
		strings: [ 'Include', 'host', 'type', 'secret', 'tls', 'matchCertificateAttribute',
			'duplicateInterval', 'AddTTL', 'fticksVISCOUNTRY', 'fticksVISINST', 'rewrite',
			'rewriteIn', 'rewriteOut', 'rewriteAttribute' ],
		bools: [ 'IPv4Only', 'IPv6Only', 'certificateNameCheck' ]
	},
	server: {
		strings: [ 'Include', 'host', 'port', 'type', 'secret', 'tls', 'matchCertificateAttribute',
			'AddTTL', 'rewrite', 'rewriteIn', 'rewriteOut', 'retryCount', 'dynamicLookupCommand',
			'retryInterval' ],
		bools: [ 'IPv4Only', 'IPv6Only', 'certificateNameCheck', 'statusServer', 'LoopPrevention' ]
	},
	realm: {
		strings: [ 'Include', 'server', 'accountingServer', 'replyMessage' ],
		bools: [ 'accountingResponse' ]
	}
};

const BLOCK_TYPES = [ 'tls', 'rewrite', 'client', 'server', 'realm' ];

const callGetStatus = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getStatus'
});

const callSetService = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'setService',
	params: [ 'action' ]
});

const callValidate = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'validate'
});

const callGetIncludes = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getIncludes',
	expect: { includes: [] }
});

const callGetGenerated = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getGenerated'
});

const callCreateKey = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'createKey',
	params: [ 'name', 'type', 'cn', 'org', 'san' ]
});

const callGetKeyJob = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getKeyJob'
});

const callGetLog = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getLog',
	params: [ 'lines' ]
});

const callGetCertificates = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'getCertificates'
});

const callImportFile = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'importFile',
	params: [ 'name', 'overwrite' ]
});

const callDiscardUpload = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'discardUpload'
});

const callRemoveFile = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'removeFile',
	params: [ 'path' ]
});

const callBackup = rpc.declare({
	object: 'luci.radsecproxy',
	method: 'backup'
});

function isEmpty(value) {
	return value == null || value === '' ||
		(Array.isArray(value) && value.length === 0);
}

/* Add an option to a tab, or directly to the section when tab is null. */
function addOption(section, tab, cls, name, title, description) {
	return (tab != null)
		? section.taboption(tab, cls, name, title, description)
		: section.option(cls, name, title, description);
}

function uciPath(opt, section_id) {
	return [
		opt.uciconfig ?? opt.section.uciconfig ?? opt.map.config,
		opt.ucisection ?? section_id
	];
}

/* Drop the lowercase spelling of an option if it is present. */
function unsetLowercase(opt, section_id, lower) {
	const [ config, sid ] = uciPath(opt, section_id);

	if (opt.map.data.get(config, sid, lower) != null)
		opt.map.data.unset(config, sid, lower);
}

/*
 * Make a form option read both spellings and normalise the spelling on write.
 * The option must be created with the init script's spelling.
 */
function caseAware(opt) {
	const name = opt.option;
	const lower = name.toLowerCase();

	if (name === lower)
		return opt;

	const origLoad = opt.load;
	const origWrite = opt.write;
	const origRemove = opt.remove;

	opt.load = function(section_id) {
		const value = origLoad.call(this, section_id);

		if (!isEmpty(value))
			return value;

		const [ config, sid ] = uciPath(this, section_id);
		return this.map.data.get(config, sid, lower);
	};

	opt.write = function(section_id, value) {
		unsetLowercase(this, section_id, lower);
		return origWrite.call(this, section_id, value);
	};

	opt.remove = function(section_id) {
		unsetLowercase(this, section_id, lower);
		return origRemove.call(this, section_id);
	};

	return opt;
}

/*
 * Keep a value that is not among the choices of a ListValue selectable, so
 * that saving the form does not silently replace it.
 */
function keepUnknownChoice(opt) {
	const origLoad = opt.load;

	opt.load = function(section_id) {
		const value = origLoad.call(this, section_id);

		if (!isEmpty(value) && !Array.isArray(value) &&
		    !(this.keylist ?? []).includes(String(value)))
			this.value(value, _('%s (unrecognised value)').format(value));

		return value;
	};

	return opt;
}

/*
 * Show a value that differs from a ListValue choice only in letter case
 * (e.g. "UDP" for the choice "udp") as that choice. The stored value is only
 * rewritten when the user picks another choice. Apply before
 * keepUnknownChoice().
 */
function choiceIgnoreCase(opt) {
	const origLoad = opt.load;

	opt.load = function(section_id) {
		const value = origLoad.call(this, section_id);

		if (isEmpty(value) || Array.isArray(value))
			return value;

		const match = (this.keylist ?? []).find(k => k.toLowerCase() === String(value).toLowerCase());
		return match ?? value;
	};

	return opt;
}

/*
 * The init script wraps every value in single quotes without escaping, so a
 * single quote (or a line break) in a value breaks the generated file.
 */
function validateConfValue(section_id, value) {
	if (isEmpty(value))
		return true;

	if (/['\r\n]/.test(value))
		return _('Single quotes and line breaks are not allowed.');

	return true;
}

/*
 * File paths go through unquoted shell expansion in the init script, so a
 * wildcard could be replaced by matching file names.
 */
function validateFilePath(section_id, value) {
	const r = validateConfValue(section_id, value);

	if (r !== true || isEmpty(value))
		return r;

	if (/[*?[]/.test(value))
		return _('Wildcards (*, ? and [) are not allowed in file paths.');

	if (value.charAt(0) !== '/')
		return _('Expecting an absolute path.');

	return true;
}

/* "(address | *)[:port]", where an IPv6 address must be in brackets. */
function validateListenAddress(section_id, value) {
	if (isEmpty(value))
		return true;

	const m = String(value).match(/^(\*|\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]*)(?::(\d{1,5}))?$/);

	if (!m || (m[2] != null && (+m[2] < 1 || +m[2] > 65535)))
		return _('Expecting an address or "*", optionally followed by ":port". Enclose IPv6 addresses in brackets.');

	return true;
}

/*
 * Classify the options of every section of the loaded radsecproxy config:
 *  - ignored:     spelled differently from both spellings the init script
 *                 reads (e.g. "Loopprevention"), so silently ignored;
 *  - unsupported: not converted by the init script at all, or in a section
 *                 of an unknown type; also kept as is but not editable here.
 */
function analyseConfig() {
	const ignored = [];
	const unsupported = [];

	for (const s of uci.sections('radsecproxy')) {
		const stype = s['.type'];
		const table = OPTION_TABLE[stype];
		const label = s.name ? `${stype} "${s.name}"` : stype;

		if (!table) {
			unsupported.push({ section: s['.name'], label, option: null });
			continue;
		}

		const known = [ ...table.strings, ...table.bools ];
		const accepted = new Set([ ...known, ...known.map(k => k.toLowerCase()) ]);
		const byLower = Object.fromEntries(known.map(k => [ k.toLowerCase(), k ]));

		if (stype !== 'options')
			accepted.add('name');

		for (const key of Object.keys(s)) {
			if (key.charAt(0) === '.' || accepted.has(key))
				continue;

			if (byLower[key.toLowerCase()])
				ignored.push({ section: s['.name'], label, option: key, expected: byLower[key.toLowerCase()] });
			else
				unsupported.push({ section: s['.name'], label, option: key });
		}
	}

	return { ignored, unsupported };
}

/*
 * Find values that the init script changed while generating the
 * configuration file. It expands every value unquoted in the shell, so a
 * value containing *, ? or [ is replaced by matching file names, if any.
 * A value is reported when the line the init script would write for it is
 * missing from the generated file. Include is skipped: its patterns are
 * meant to match files. Values with a single quote break the file in any
 * case and are rejected by the input checks.
 */
function findExpandedValues(generatedContent) {
	const lines = new Set(String(generatedContent ?? '').split('\n'));
	const found = [];

	for (const s of uci.sections('radsecproxy')) {
		const table = OPTION_TABLE[s['.type']];

		if (!table)
			continue;

		const label = s.name ? `${s['.type']} "${s.name}"` : s['.type'];

		for (const opt of table.strings) {
			if (opt === 'Include')
				continue;

			/* The spelling the init script uses: table spelling first. */
			let key = opt;
			let value = s[opt];

			if (isEmpty(value)) {
				key = opt.toLowerCase();
				value = s[key];
			}

			for (const v of L.toArray(value)) {
				if (!/[*?[]/.test(v) || v.indexOf("'") >= 0)
					continue;

				if (!lines.has(`    ${key} '${v}'`))
					found.push({ label, option: key, value: v });
			}
		}
	}

	return found;
}

/* Days before expiry from which a certificate is reported as expiring. */
const EXPIRY_WARN_DAYS = 30;

const TLS_FILE_OPTIONS = [ 'CACertificateFile', 'certificateFile', 'certificateKeyFile' ];

/* The value of an option in the spelling the init script reads. */
function effectiveValue(s, opt) {
	return !isEmpty(s[opt]) ? s[opt] : s[opt.toLowerCase()];
}

/*
 * Expiry state of a certificate from its notAfter ("2026-12-23 15:21:40Z").
 * key is one of 'expired', 'expiring', 'valid' or 'unknown'.
 */
function expiryState(notAfter) {
	const t = Date.parse(String(notAfter ?? '').replace(' ', 'T'));

	if (isNaN(t))
		return { key: 'unknown', days: null, date: null };

	const days = Math.floor((t - Date.now()) / 86400000);
	const date = new Date(t);

	if (t <= Date.now())
		return { key: 'expired', days, date };

	return { key: (days < EXPIRY_WARN_DAYS) ? 'expiring' : 'valid', days, date };
}

/* The earliest expiry among the certificates of a file. */
function fileExpiry(file) {
	let first = null;

	for (const c of file?.certs ?? []) {
		const st = expiryState(c.not_after);

		if (st.key !== 'unknown' && (first == null || st.date < first.date))
			first = Object.assign(st, { cert: c });
	}

	return first ?? { key: 'unknown', days: null, date: null };
}

/* Human readable expiry text. */
function expiryText(st) {
	switch (st.key) {
	case 'expired':
		return _('Expired on %s').format(st.date.toLocaleDateString());
	case 'expiring':
		return _('Expires in %d days (%s)').format(st.days, st.date.toLocaleDateString());
	case 'valid':
		return st.date.toLocaleDateString();
	default:
		return '-';
	}
}

/*
 * Files used by tls blocks in the loaded (possibly unsaved) configuration:
 * path -> [ { block, option } ].
 */
function tlsFileUsage() {
	const usage = {};

	for (const s of uci.sections('radsecproxy', 'tls'))
		for (const opt of TLS_FILE_OPTIONS) {
			const path = effectiveValue(s, opt);

			if (!isEmpty(path))
				(usage[path] ??= []).push({ block: s.name, option: opt });
		}

	return usage;
}

/* Values of the Include option of a section, in the spelling the init reads. */
function includeValues(s) {
	const v = !isEmpty(s.Include) ? s.Include : s.include;
	return isEmpty(v) ? [] : L.toArray(v);
}

/* Whether radsecproxy logs to syslog, which the overview page reads. */
function logsToSyslog() {
	return !uci.sections('radsecproxy', 'options').some((s) => {
		const dest = effectiveValue(s, 'LogDestination');

		return !isEmpty(dest) && !/^x-syslog:/i.test(dest);
	});
}

/* Compare dotted version numbers: negative if a is older than b. */
function compareVersions(a, b) {
	const x = String(a).split('.'), y = String(b).split('.');

	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (+x[i] || 0) - (+y[i] || 0);

		if (d)
			return d;
	}

	return 0;
}

/*
 * Rewrite blocks in use that let a crafted packet crash radsecproxy before
 * 1.11.5 (GHSA-mf4w-p52g-j253): blocks that modify attributes. The init
 * script does not convert the other affected options.
 */
function crashingRewrites(version) {
	if (!version || compareVersions(version, '1.11.5') >= 0)
		return [];

	const used = new Set([ 'default', 'defaultClient', 'defaultServer' ]);

	for (const stype of [ 'client', 'server' ])
		for (const s of uci.sections('radsecproxy', stype))
			for (const opt of [ 'rewrite', 'rewriteIn', 'rewriteOut' ])
				used.add(effectiveValue(s, opt));

	return uci.sections('radsecproxy', 'rewrite')
		.filter(s => used.has(s.name) && !isEmpty(effectiveValue(s, 'modifyAttribute')))
		.map(s => s.name);
}

/* Back up /etc/config/radsecproxy once, before the first write from LuCI. */
function backupOnce() {
	return callBackup().then((res) => {
		if (res?.error)
			throw new Error(_('Could not back up the original configuration: %s').format(res.error));

		if (res?.created)
			ui.addTimeLimitedNotification(null, E('p', {}, [ _('The original configuration was backed up to %s.').format(res.backup.path) ]), 10000, 'info');

		return res;
	});
}

/* Names ("option name") of all blocks of the given type, in order. */
function blockNames(stype) {
	return uci.sections('radsecproxy', stype)
		.map(s => s.name)
		.filter(n => !isEmpty(n));
}

/*
 * A view base class: saving first backs up the original UCI file (once).
 */
const RadsecView = view.extend({
	handleSave(ev) {
		return backupOnce().then(() => view.prototype.handleSave.call(this, ev), (err) => {
			ui.addNotification(null, E('p', {}, [ err.message ]), 'error');
			throw err;
		});
	}
});

return baseclass.extend({
	TRUE_VALUES,
	FALSE_VALUES,
	OPTION_TABLE,
	BLOCK_TYPES,

	callGetStatus,
	callSetService,
	callValidate,
	callGetIncludes,
	callGetGenerated,
	callGetLog,
	callCreateKey,
	callGetKeyJob,
	callGetCertificates,
	callImportFile,
	callDiscardUpload,
	callRemoveFile,
	EXPIRY_WARN_DAYS,
	TLS_FILE_OPTIONS,
	effectiveValue,
	expiryState,
	fileExpiry,
	expiryText,
	tlsFileUsage,
	logsToSyslog,
	crashingRewrites,
	backupOnce,
	findExpandedValues,
	analyseConfig,
	includeValues,
	blockNames,
	RadsecView,

	isEmpty,
	caseAware,
	keepUnknownChoice,
	choiceIgnoreCase,
	validateConfValue,
	validateFilePath,
	validateListenAddress,

	/*
	 * Add the mandatory, unique "name" option of a block. The init script
	 * writes it as the block name: tls 'name' { ... }.
	 */
	blockName(section, stype, title, description, tab) {
		const opt = addOption(section, tab ?? null, form.Value, 'name', title ?? _('Name'), description);

		opt.rmempty = false;
		opt.validate = function(section_id, value) {
			if (isEmpty(value))
				return _('A name is required.');

			const r = validateConfValue(section_id, value);

			if (r !== true)
				return r;

			for (const s of uci.sections('radsecproxy', stype))
				if (s['.name'] !== section_id && s.name === value)
					return _('Another %s block already uses this name.').format(stype);

			return true;
		};

		return opt;
	},

	/*
	 * Add a reference to blocks of another type (e.g. client -> tls),
	 * offering the existing block names as choices.
	 */
	reference(section, tab, cls, name, title, description, stype, defaultLabel) {
		const opt = addOption(section, tab, cls, name, title, description);

		if (cls === form.ListValue)
			opt.value('', defaultLabel ?? _('Default'));

		for (const n of blockNames(stype))
			opt.value(n, n);

		caseAware(opt);

		/* Block names are matched exactly, so no case folding here. */
		if (cls === form.ListValue)
			keepUnknownChoice(opt);
		else
			opt.validate = validateConfValue;

		return opt;
	},

	/*
	 * Create a text-like option (Value, DynamicList, ListValue, ...) in a tab,
	 * with spelling handling and value validation applied.
	 */
	option(section, tab, cls, name, title, description) {
		const opt = addOption(section, tab, cls, name, title, description);

		caseAware(opt);

		if (cls === form.ListValue) {
			choiceIgnoreCase(opt);
			keepUnknownChoice(opt);
		}
		else {
			opt.validate = validateConfValue;
		}

		return opt;
	},

	/*
	 * A list option whose items must also match a pattern. The pattern
	 * check runs after the quoting check.
	 */
	listOption(section, tab, name, title, description, re, message) {
		const opt = this.option(section, tab, form.DynamicList, name, title, description);

		opt.validate = function(section_id, value) {
			const r = validateConfValue(section_id, value);

			if (r !== true || isEmpty(value) || re == null)
				return r;

			return re.test(value) ? true : message;
		};

		return opt;
	},

	/*
	 * Create an on/off option as a three-state selector: default (option not
	 * set), on and off. A plain checkbox cannot tell "not set" apart from
	 * "off", and in client/server blocks "not set" means "inherit the global
	 * setting". Existing spellings such as "yes" or "true" are kept as long
	 * as the user does not change the selection.
	 */
	triState(section, tab, name, title, description, defaultLabel) {
		const opt = addOption(section, tab, form.ListValue, name, title, description);

		opt.value('', defaultLabel ?? _('Default'));
		opt.value('1', _('On'));
		opt.value('0', _('Off'));
		caseAware(opt);

		const caseAwareLoad = opt.load;

		opt.load = function(section_id) {
			const value = caseAwareLoad.call(this, section_id);

			if (isEmpty(value))
				return value;

			/* config_get_bool compares case-sensitively; so do we. */
			const v = String(value);

			if (TRUE_VALUES.includes(v))
				return '1';

			if (FALSE_VALUES.includes(v))
				return '0';

			if (!this.keylist.includes(v))
				this.value(v, _('%s (unrecognised value)').format(v));

			return value;
		};

		return opt;
	}
});
