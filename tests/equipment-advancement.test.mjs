import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import EquipmentFlow from "../code/applications/advancement/equipment-flow.mjs";
import EquipmentAdvancement from "../code/documents/advancement/equipment-advancement.mjs";
import { resetFoundryMock, setUuidRegistry } from "./helpers/foundry-mock.mjs";

function makeAdvancement({ value = {}, actor, itemType = "background" } = {}) {
	const adv = Object.create(EquipmentAdvancement.prototype);
	Object.defineProperties(adv, {
		value: { value, writable: true, configurable: true },
		actor: { value: actor, writable: true, configurable: true },
		item: { value: { type: itemType }, writable: true, configurable: true },
		valueKeyPath: { value: `system.progression.advancement.${itemType}.equip`, writable: true, configurable: true }
	});
	return adv;
}

function makeMockActor({ existingItems = [], classEquipmentAdv = null } = {}) {
	const created = [];
	const updatedItems = [];
	const actorUpdates = [];
	const actor = {
		items: existingItems,
		system: {
			progression: {
				levels: {
					1: classEquipmentAdv
						? {
								class: {
									system: {
										advancement: {
											byType: type => (type === "equipment" ? [classEquipmentAdv] : [])
										}
									}
								}
							}
						: undefined
				}
			}
		},
		createEmbeddedDocuments: async (_type, docs) => {
			created.push(...docs);
			return docs;
		},
		updateEmbeddedDocuments: async (_type, updates) => {
			updatedItems.push(...updates);
			return updates;
		},
		deleteEmbeddedDocuments: async (_type, ids) => ids,
		update: async patch => {
			actorUpdates.push(patch);
			return patch;
		},
		sheet: {
			_renderChild: () => {}
		}
	};
	return { actor, created, updatedItems, actorUpdates };
}

describe("EquipmentAdvancement.configuredForLevel", () => {
	beforeEach(() => {
		resetFoundryMock();
	});

	it("marks background equipment as configured when class chose starting wealth (mode='wealth')", () => {
		const classAdv = { value: { mode: "wealth", currency: { gp: 125 } } };
		const { actor } = makeMockActor({ classEquipmentAdv: classAdv });
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		assert.equal(Boolean(bgAdv.configuredForLevel({ character: 1, class: 0 })), true);
	});

	it("returns false for background when class chose equipment mode (background still unconfigured)", () => {
		const classAdv = { value: { mode: "equipment", added: [] } };
		const { actor } = makeMockActor({ classEquipmentAdv: classAdv });
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		assert.equal(Boolean(bgAdv.configuredForLevel({ character: 1, class: 0 })), false);
	});

	it("returns true when advancement itself is configured with equipment or wealth mode", () => {
		const { actor } = makeMockActor();
		const eqAdv = makeAdvancement({ value: { mode: "equipment" }, actor, itemType: "class" });
		const wAdv = makeAdvancement({ value: { mode: "wealth", currency: { gp: 100 } }, actor, itemType: "class" });

		assert.equal(Boolean(eqAdv.configuredForLevel({ character: 1, class: 1 })), true);
		assert.equal(Boolean(wAdv.configuredForLevel({ character: 1, class: 1 })), true);
	});

	it("returns false when neither background nor class has configured equipment", () => {
		const classAdv = { value: {} };
		const { actor } = makeMockActor({ classEquipmentAdv: classAdv });
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		assert.equal(Boolean(bgAdv.configuredForLevel({ character: 1, class: 0 })), false);
	});
});

describe("EquipmentAdvancement.apply currency handling", () => {
	beforeEach(() => {
		resetFoundryMock();
		setUuidRegistry({
			"Compendium.black-flag.currencies.Item.gp": {
				toObject: () => ({ name: "Gold", type: "currency", system: { quantity: 1 } })
			},
			"Compendium.black-flag.currencies.Item.sp": {
				toObject: () => ({ name: "Silver", type: "currency", system: { quantity: 1 } })
			}
		});
	});

	it("sets newly created currency quantity to assigned amount (not data.wealth) during equipment selection", async () => {
		const { actor, created, actorUpdates } = makeMockActor({ existingItems: [] });
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		await bgAdv.apply(
			{ character: 1, class: 0 },
			{
				assignments: [
					{ count: 15, currency: "gp" },
					{ count: 25, currency: "sp" }
				]
			}
		);

		assert.equal(created.length, 2);
		const gpItem = created.find(d => d.name === "Gold");
		const spItem = created.find(d => d.name === "Silver");
		assert.equal(gpItem?.system?.quantity, 15);
		assert.equal(spItem?.system?.quantity, 25);
		assert.equal(actorUpdates.length, 1);
		assert.deepEqual(Object.values(actorUpdates[0])[0].currency, { gp: 15, sp: 25 });
	});

	it("increments existing currency items instead of creating duplicates", async () => {
		const { actor, created, updatedItems } = makeMockActor({
			existingItems: [{ id: "cur-gp", type: "currency", identifier: "gp", system: { quantity: 10 } }]
		});
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		await bgAdv.apply({ character: 1, class: 0 }, { assignments: [{ count: 15, currency: "gp" }] });

		assert.equal(created.length, 0);
		assert.deepEqual(updatedItems, [{ _id: "cur-gp", "system.quantity": 25 }]);
	});

	it("creates currency with exact starting wealth quantity when wealth mode is chosen", async () => {
		const { actor, created, actorUpdates } = makeMockActor({ existingItems: [] });
		const classAdv = makeAdvancement({ value: {}, actor, itemType: "class" });

		await classAdv.apply({ character: 1, class: 1 }, { wealth: 125 });

		assert.equal(created.length, 1);
		assert.equal(created[0].system.quantity, 125);
		assert.deepEqual(Object.values(actorUpdates[0])[0], { currency: { gp: 125 }, mode: "wealth" });
	});

	it("gracefully skips unknown currency keys without throwing", async () => {
		const { actor, created } = makeMockActor({ existingItems: [] });
		const bgAdv = makeAdvancement({ value: {}, actor, itemType: "background" });

		await bgAdv.apply({ character: 1, class: 0 }, { assignments: [{ count: 5, currency: "unknownCoin" }] });
		assert.equal(created.length, 0);
	});
});

describe("EquipmentFlow._handleForm", () => {
	beforeEach(() => {
		resetFoundryMock();
	});

	it("awaits class advancement apply() when starting wealth is selected", async () => {
		let applyFinished = false;
		const classAdv = {
			apply: async () => {
				await new Promise(resolve => setTimeout(resolve, 25));
				applyFinished = true;
			}
		};

		const { actor } = makeMockActor();
		actor.sheet._renderChild = dialog => {
			Object.defineProperty(dialog, "wealth", { value: 125, configurable: true });
			Object.defineProperty(dialog, "advancements", { value: { class: classAdv }, configurable: true });
			queueMicrotask(() => dialog.dispatchEvent({ type: "close" }));
		};

		const flow = Object.create(EquipmentFlow.prototype);
		Object.defineProperties(flow, {
			actor: { value: actor, configurable: true },
			levels: { value: { character: 1, class: 1 }, configurable: true }
		});

		await flow._handleForm({ submitter: { dataset: { action: "selectEquipment" } } }, null, null);
		assert.equal(applyFinished, true, "Expected _handleForm to await classAdv.apply() before resolving");
	});
});

describe("EquipmentAdvancement.reverse", () => {
	beforeEach(() => {
		resetFoundryMock();
	});

	it("resets mode to empty string so equipment/wealth can be re-selected after reversal", async () => {
		const { actor, updatedItems, actorUpdates } = makeMockActor({
			existingItems: [{ id: "cur-gp", type: "currency", identifier: "gp", system: { quantity: 125 } }]
		});
		actor.items.has = id => actor.items.some(i => i.id === id);
		const classAdv = makeAdvancement({
			value: { added: [], contained: [], currency: { gp: 125 }, mode: "wealth" },
			actor,
			itemType: "class"
		});

		await classAdv.reverse({ character: 1, class: 1 });

		assert.deepEqual(updatedItems, [{ _id: "cur-gp", "system.quantity": 0 }]);
		assert.equal(actorUpdates.length, 1);
		const resetVal = Object.values(actorUpdates[0])[0];
		assert.equal(resetVal.mode, "");
		classAdv.value = resetVal;
		assert.equal(classAdv.configuredForLevel({ character: 1, class: 1 }), false);
	});
});
