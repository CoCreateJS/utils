import test from "node:test";
import assert from "node:assert/strict";
import { Density, Spatial, Statistics, Vector, createCentroidAccumulator } from "../src/server.js";

test("Statistics preserves descriptive and weighted results", () => {
    assert.deepEqual(Statistics.statistics([1, 2, 3]), {
        count: 3, sum: 6, mean: 2, min: 1, max: 3, variance: 2 / 3,
        standardDeviation: Math.sqrt(2 / 3)
    });
    assert.equal(Statistics.weightedMean([1, 3], [1, 3]), 2.5);
});

test("Vector operations share Utils distance primitives", () => {
    assert.deepEqual(Vector.add([1, 2], [3, 4]), [4, 6]);
    assert.deepEqual(Vector.subtract([3, 4], [1, 2]), [2, 2]);
    assert.equal(Vector.dot([1, 2], [3, 4]), 11);
    assert.equal(Vector.euclidean([0, 0], [3, 4]), 5);
    assert.equal(Vector.manhattan([0, 0], [3, 4]), 7);
    assert.equal(Vector.cosineDistance([1, 0], [0, 1]), 1);
    assert.equal(Vector.cosineDistance([0, 0], [1, 0]), null);
    assert.deepEqual(Vector.centroid([[0, 2], [2, 4]]), [1, 3]);
});

test("Spatial and Density use shared geo and vector distance implementations", () => {
    assert.ok(Math.abs(Spatial.distance([179, 0], [-179, 0]) - 222390.160467) < 1e-3);
    assert.ok(Math.abs(Spatial.distance([0, 0], [90, 0], 1) - Math.PI / 2) < 1e-12);
    assert.deepEqual(Density.cluster([[0], [1], [10]], { radius: 1, minPoints: 2 }), {
        labels: [0, 0, -1], count: 1
    });
});

test("centroid accumulator is streaming and weighted", () => {
    const accumulator = createCentroidAccumulator();
    accumulator.add([0, 2], 1);
    accumulator.add([2, 4], 3);
    assert.deepEqual(accumulator.result(), { count: 2, totalWeight: 4, centroid: [1.5, 3.5] });
});
