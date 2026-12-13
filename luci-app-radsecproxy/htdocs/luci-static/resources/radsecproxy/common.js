'use strict';
'require baseclass';
'require form';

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

function isEmpty(value) {
	return value == null || value === '' ||
		(Array.isArray(value) && value.length === 0);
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

/* "(address | *)[:port]", where an IPv6 address must be in brackets. */
function validateListenAddress(section_id, value) {
	if (isEmpty(value))
		return true;

	const m = String(value).match(/^(\*|\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]*)(?::(\d{1,5}))?$/);

	if (!m || (m[2] != null && (+m[2] < 1 || +m[2] > 65535)))
		return _('Expecting an address or "*", optionally followed by ":port". Enclose IPv6 addresses in brackets.');

	return true;
}

return baseclass.extend({
	TRUE_VALUES,
	FALSE_VALUES,

	isEmpty,
	caseAware,
	keepUnknownChoice,
	validateConfValue,
	validateListenAddress,

	/*
	 * Create a text-like option (Value, DynamicList, ListValue, ...) in a tab,
	 * with spelling handling and value validation applied.
	 */
	option(section, tab, cls, name, title, description) {
		const opt = section.taboption(tab, cls, name, title, description);

		caseAware(opt);

		if (cls === form.ListValue)
			keepUnknownChoice(opt);
		else
			opt.validate = validateConfValue;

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
		const opt = section.taboption(tab, form.ListValue, name, title, description);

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
