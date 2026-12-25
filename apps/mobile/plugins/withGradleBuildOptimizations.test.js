const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { applyGradleBuildOptimizations } = require("./withGradleBuildOptimizations");

describe("withGradleBuildOptimizations", () => {
  it("appends Gradle caching and parallel properties when missing", () => {
    const initial = [
      { type: "comment", value: "Project-wide Gradle settings." },
      { type: "property", key: "org.gradle.jvmargs", value: "-Xmx2048m" },
    ];

    const result = applyGradleBuildOptimizations(initial);

    assert.deepEqual(result, [
      { type: "comment", value: "Project-wide Gradle settings." },
      { type: "property", key: "org.gradle.jvmargs", value: "-Xmx2048m" },
      { type: "property", key: "org.gradle.caching", value: "true" },
      { type: "property", key: "org.gradle.parallel", value: "true" },
    ]);
    assert.equal(initial.length, 2, "Must not mutate the input array");
  });

  it("updates existing properties in place without duplicating entries", () => {
    const initial = [
      { type: "property", key: "org.gradle.caching", value: "false" },
      { type: "property", key: "org.gradle.parallel", value: "false" },
    ];

    const result = applyGradleBuildOptimizations(initial);

    assert.deepEqual(result, [
      { type: "property", key: "org.gradle.caching", value: "true" },
      { type: "property", key: "org.gradle.parallel", value: "true" },
    ]);
  });

  it("is idempotent across repeated runs", () => {
    const first = applyGradleBuildOptimizations([]);
    const second = applyGradleBuildOptimizations(first);
    assert.deepEqual(second, first);
  });
});
