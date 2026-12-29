import assert from "node:assert/strict";
import test from "node:test";
import { createZodContext, jsonSchemaToZod } from "../../dist/json-schema.js";

function convert(schema, schemas = {}) {
  return jsonSchemaToZod(schema, createZodContext(schemas));
}

test("converts primitive constraints", () => {
  const schema = convert({ type: "string", minLength: 2 });
  assert.equal(schema.safeParse("a").success, false);
  assert.equal(schema.safeParse("ab").success, true);
});

test("converts enums and consts", () => {
  const enumSchema = convert({ type: "string", enum: ["A", "B"] });
  assert.equal(enumSchema.safeParse("A").success, true);
  assert.equal(enumSchema.safeParse("C").success, false);

  const constSchema = convert({ const: "fixed" });
  assert.equal(constSchema.safeParse("fixed").success, true);
  assert.equal(constSchema.safeParse("other").success, false);
});

test("supports nullable values", () => {
  const schema = convert({ type: "string", nullable: true });
  assert.equal(schema.safeParse(null).success, true);
  assert.equal(schema.safeParse("x").success, true);
  assert.equal(schema.safeParse(5).success, false);
});

test("handles objects with required and optional properties", () => {
  const schema = convert({
    type: "object",
    properties: { a: { type: "string" }, b: { type: "number" } },
    required: ["a"],
  });
  assert.equal(schema.safeParse({ a: "x" }).success, true);
  assert.equal(schema.safeParse({ a: "x", b: 1 }).success, true);
  assert.equal(schema.safeParse({}).success, false);
});

test("resolves $refs and recursive schemas without hanging", () => {
  const schemas = {
    Node: {
      type: "object",
      properties: {
        name: { type: "string" },
        child: { $ref: "#/components/schemas/Node" },
      },
      required: ["name"],
    },
  };
  const schema = convert({ $ref: "#/components/schemas/Node" }, schemas);
  assert.equal(schema.safeParse({ name: "root" }).success, true);
  assert.equal(schema.safeParse({ name: "root", child: { name: "leaf" } }).success, true);
  assert.equal(schema.safeParse({}).success, false);
});

test("handles unions and arrays", () => {
  const union = convert({ oneOf: [{ type: "string" }, { type: "number" }] });
  assert.equal(union.safeParse("x").success, true);
  assert.equal(union.safeParse(3).success, true);
  assert.equal(union.safeParse(true).success, false);

  const array = convert({ type: "array", items: { type: "string" }, minItems: 1 });
  assert.equal(array.safeParse(["a"]).success, true);
  assert.equal(array.safeParse([]).success, false);
  assert.equal(array.safeParse([1]).success, false);
});

test("falls back to unknown for empty or invalid schemas", () => {
  assert.equal(convert({}).safeParse({ anything: true }).success, true);
  assert.equal(convert(null).safeParse(42).success, true);
});
