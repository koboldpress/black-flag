/**
 * Minimal, zero-dependency Foundry VTT global shim for Node's built-in test runner.
 * Loaded via `node --import ./tests/helpers/foundry-mock.mjs --test ...` before ES imports execute.
 */

let idCounter = 0;

function deepClone(obj) {
	if (obj === null || typeof obj !== "object") return obj;
	if (obj instanceof Set) return new Set(Array.from(obj, deepClone));
	if (obj instanceof Map) return new Map(Array.from(obj, ([k, v]) => [deepClone(k), deepClone(v)]));
	if (Array.isArray(obj)) return obj.map(deepClone);
	const out = {};
	for (const [k, v] of Object.entries(obj)) out[k] = deepClone(v);
	return out;
}

function mergeObject(original = {}, other = {}, { inplace = true } = {}) {
	const target = inplace ? original : deepClone(original);
	for (const [k, v] of Object.entries(other ?? {})) {
		if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Set) && !(v instanceof Map)) {
			target[k] = mergeObject(
				target[k] && typeof target[k] === "object" && !Array.isArray(target[k]) ? target[k] : {},
				v,
				{ inplace: true }
			);
		} else {
			target[k] = v;
		}
	}
	return target;
}

function setProperty(obj, key, value) {
	const parts = String(key).split(".");
	let cur = obj;
	for (let i = 0; i < parts.length - 1; i++) {
		const p = parts[i];
		if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
		cur = cur[p];
	}
	cur[parts[parts.length - 1]] = value;
	return true;
}

function getProperty(obj, key) {
	let cur = obj;
	for (const p of String(key).split(".")) {
		if (cur == null) return undefined;
		cur = cur[p];
	}
	return cur;
}

function randomID(length = 16) {
	idCounter += 1;
	return `mockid${String(idCounter).padStart(Math.max(1, length - 6), "0")}`.slice(0, length);
}

class MockField {
	constructor(options = {}, context = {}) {
		this.options = options;
		this.context = context;
	}
}

const fieldsProxy = new Proxy(
	{
		DataField: MockField,
		SchemaField: class SchemaField extends MockField {
			constructor(fields = {}, options = {}) {
				super(options);
				this.fields = fields;
			}
		},
		ArrayField: class ArrayField extends MockField {
			constructor(element, options = {}) {
				super(options);
				this.element = element;
			}
		},
		SetField: class SetField extends MockField {
			constructor(element, options = {}) {
				super(options);
				this.element = element;
			}
		},
		EmbeddedDataField: class EmbeddedDataField extends MockField {
			constructor(model, options = {}) {
				super(options);
				this.model = model;
			}
		},
		TypedObjectField: class TypedObjectField extends MockField {
			constructor(element, options = {}) {
				super(options);
				this.element = element;
			}
		}
	},
	{
		get(target, prop) {
			if (prop in target) return target[prop];
			return class GenericField extends MockField {};
		}
	}
);

class MockDataModel {
	constructor(data = {}, options = {}) {
		Object.assign(this, data);
		this._options = options;
	}

	static defineSchema() {
		return {};
	}

	static migrateData(source) {
		return source;
	}

	static cleanData(source) {
		return source;
	}

	updateSource(changes = {}) {
		mergeObject(this, changes, { inplace: true });
		return changes;
	}

	toObject() {
		return deepClone(this);
	}
}

class MockDocument extends MockDataModel {
	static metadata = Object.freeze({});
}

class MockApplication {
	static DEFAULT_OPTIONS = {};
	static PARTS = {};

	constructor(options = {}) {
		this.options = options;
	}

	render() {
		return this;
	}

	addEventListener(type, listener) {
		this._listeners ??= new Map();
		if (!this._listeners.has(type)) this._listeners.set(type, new Set());
		this._listeners.get(type).add(listener);
	}

	dispatchEvent(event) {
		for (const listener of this._listeners?.get(event?.type) ?? []) listener(event);
		return true;
	}
}

function makeClassProxy(Base = MockApplication) {
	return new Proxy(
		{},
		{
			get(target, prop) {
				if (prop in target) return target[prop];
				if (prop === "HandlebarsApplicationMixin" || prop === "DialogV2") {
					if (prop === "HandlebarsApplicationMixin") return Cls => class extends Cls {};
				}
				return class extends Base {};
			}
		}
	);
}

class MockCollection extends Map {
	get contents() {
		return Array.from(this.values());
	}

	find(fn) {
		for (const v of this.values()) if (fn(v)) return v;
		return undefined;
	}

	filter(fn) {
		return this.contents.filter(fn);
	}

	map(fn) {
		return this.contents.map(fn);
	}
}

const uuidRegistry = new Map();

export function setUuidRegistry(entries = {}) {
	uuidRegistry.clear();
	for (const [k, v] of Object.entries(entries)) uuidRegistry.set(k, v);
}

export function resetFoundryMock() {
	uuidRegistry.clear();
	idCounter = 0;
	globalThis.CONFIG.BlackFlag = {
		startingWealth: { currency: "gp" },
		currencies: {
			gp: { uuid: "Compendium.black-flag.currencies.Item.gp", default: true },
			sp: { uuid: "Compendium.black-flag.currencies.Item.sp", default: true },
			cp: { uuid: "Compendium.black-flag.currencies.Item.cp" },
			ep: { uuid: "Compendium.black-flag.currencies.Item.ep" },
			pp: { uuid: "Compendium.black-flag.currencies.Item.pp" }
		}
	};
}

globalThis.foundry = {
	abstract: {
		DataModel: MockDataModel,
		TypeDataModel: MockDataModel,
		Document: MockDocument,
		EmbeddedCollection: MockCollection
	},
	applications: {
		api: makeClassProxy(MockApplication),
		apps: makeClassProxy(MockApplication),
		elements: makeClassProxy(class {}),
		fields: makeClassProxy(class {}),
		handlebars: {
			loadTemplates: async () => [],
			renderTemplate: async () => ""
		},
		sheets: makeClassProxy(MockApplication),
		sidebar: { tabs: makeClassProxy(MockApplication) },
		ui: makeClassProxy(MockApplication),
		ux: makeClassProxy(class {})
	},
	canvas: {
		placeables: makeClassProxy(class {}),
		layers: makeClassProxy(class {})
	},
	data: {
		fields: fieldsProxy
	},
	dice: {
		Roll: class MockRoll {},
		terms: makeClassProxy(class {})
	},
	helpers: {
		interaction: {
			KeyboardManager: {
				MODIFIER_CODES: {
					Alt: ["AltLeft", "AltRight"],
					Control: ["ControlLeft", "ControlRight"],
					Shift: ["ShiftLeft", "ShiftRight"]
				},
				MODIFIER_KEYS: { ALT: "Alt", CONTROL: "Control", SHIFT: "Shift" }
			}
		}
	},
	documents: {
		BaseActor: MockDocument,
		BaseItem: MockDocument,
		BaseActiveEffect: MockDocument,
		BaseChatMessage: MockDocument,
		BaseJournalEntryPage: MockDocument,
		BaseToken: MockDocument,
		collections: makeClassProxy(MockCollection)
	},
	utils: {
		Collection: MockCollection,
		deepClone,
		mergeObject,
		setProperty,
		getProperty,
		randomID,
		isEmpty: obj => !obj || (typeof obj === "object" && Object.keys(obj).length === 0),
		flattenObject: obj => obj,
		expandObject: obj => obj,
		hasProperty: (obj, key) => getProperty(obj, key) !== undefined,
		invertObject: obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [v, k]))
	}
};

globalThis.CONFIG = {
	ActiveEffect: { legacyTransferral: false },
	Actor: { dataModels: {}, documentClass: MockDocument },
	Item: { dataModels: {}, documentClass: MockDocument },
	BlackFlag: {}
};
resetFoundryMock();

globalThis.CONST = {
	DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 },
	ACTIVE_EFFECT_MODES: { CUSTOM: 0, MULTIPLY: 1, ADD: 2, DOWNGRADE: 3, UPGRADE: 4, OVERRIDE: 5 }
};

globalThis.Hooks = {
	on: () => 0,
	once: () => 0,
	off: () => {},
	call: () => true,
	callAll: () => true
};

globalThis.Collection = MockCollection;
globalThis.Item = MockDocument;
globalThis.Actor = MockDocument;
globalThis.ActiveEffect = MockDocument;
globalThis.ChatMessage = MockDocument;
globalThis.Combat = MockDocument;
globalThis.Combatant = MockDocument;
globalThis.JournalEntryPage = MockDocument;
globalThis.TokenDocument = MockDocument;
globalThis.Roll = globalThis.foundry.dice.Roll;
globalThis.FormApplication = MockApplication;
globalThis.Application = MockApplication;
globalThis.DocumentSheet = MockApplication;
globalThis.HTMLElement = globalThis.HTMLElement ?? class MockHTMLElement {};
globalThis.customElements = globalThis.customElements ?? { define: () => {}, get: () => undefined };
globalThis._loc = key => String(key);
globalThis._replace = value => value;
globalThis.fromUuid = async uuid => uuidRegistry.get(uuid) ?? null;
globalThis.fromUuidSync = uuid => uuidRegistry.get(uuid) ?? null;
globalThis.game = {
	i18n: {
		localize: key => String(key),
		format: key => String(key),
		has: () => false
	},
	settings: {
		get: () => undefined,
		set: async () => undefined
	},
	user: { id: "gm-user", isGM: true }
};
globalThis.ui = {
	notifications: {
		info: () => {},
		warn: () => {},
		error: () => {}
	}
};
