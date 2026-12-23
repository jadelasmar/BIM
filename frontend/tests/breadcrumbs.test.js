// Unit tests for components/layout/Breadcrumbs.jsx's trail (`node --test frontend/tests/breadcrumbs.test.js`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { breadcrumbTrail } from "../src/utils/breadcrumbTrail.js";

test("a list page is Operations > Deliveries with the last crumb current", () => {
  const trail = breadcrumbTrail("/operations/deliveries/");
  assert.deepEqual(trail.map((c) => c.label), ["Operations", "Deliveries"]);
  assert.deepEqual(trail.map((c) => c.href), ["/operations/", "/operations/deliveries/"]);
  assert.deepEqual(trail.map((c) => c.current), [false, true]);
});

test("record ids are left out and new/edit are named", () => {
  assert.deepEqual(breadcrumbTrail("/operations/deliveries/12/").map((c) => c.label), ["Operations", "Deliveries"]);
  assert.deepEqual(breadcrumbTrail("/inventory/products/5/edit/").map((c) => c.label), ["Inventory", "Products", "Edit"]);
  assert.deepEqual(breadcrumbTrail("/clients/new/").map((c) => c.label), ["Clients", "New"]);
});

test("the Command Center has no trail", () => {
  assert.deepEqual(breadcrumbTrail("/"), []);
});
