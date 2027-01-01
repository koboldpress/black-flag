import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { EquipmentValueData } from "../code/data/advancement/equipment-data.mjs";
import { resetFoundryMock } from "./helpers/foundry-mock.mjs";

describe("EquipmentValueData.migrateData", () => {
	beforeEach(() => {
		resetFoundryMock();
	});

	it("migrates legacy wealth numbers into mode='wealth' and starting currency", () => {
		const source = { wealth: 125 };
		const migrated = EquipmentValueData.migrateData(source);
		assert.equal(migrated.mode, "wealth");
		assert.deepEqual(migrated.currency, { gp: 125 });
		assert.equal("wealth" in migrated, false);
	});

	it("migrates legacy equipment arrays without mode into mode='equipment'", () => {
		const source = { added: [{ document: "item-1" }] };
		const migrated = EquipmentValueData.migrateData(source);
		assert.equal(migrated.mode, "equipment");
	});

	it("leaves already-migrated sources intact", () => {
		const source = { mode: "wealth", currency: { gp: 50 } };
		const migrated = EquipmentValueData.migrateData(source);
		assert.equal(migrated.mode, "wealth");
		assert.deepEqual(migrated.currency, { gp: 50 });
	});

	it("handles null or undefined source gracefully", () => {
		assert.equal(EquipmentValueData.migrateData(null), null);
		assert.equal(EquipmentValueData.migrateData(undefined), undefined);
	});
});
