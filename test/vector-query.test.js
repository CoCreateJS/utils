import test from "node:test";
import assert from "node:assert/strict";
import { queryData, compileQuery, sortData } from "../src/modules/object/query.js";
import { vectorDistance } from "../src/modules/object/vector.js";

test("vector metrics and invalid values", () => {
    assert.equal(vectorDistance([1,2,3], [1,2,7]), 4);
    assert.equal(vectorDistance([1,2,3], [2,4,6], "manhattan"), 6);
    assert.ok(Math.abs(vectorDistance([1,0], [0,1], "cosine") - 1) < 1e-12);
    assert.ok(vectorDistance([1,2], [2,4], "cosine") < 1e-12);
    for (const value of [[1], [1,NaN], [1,"2"], [], [0,0]]) {
        assert.ok(Number.isNaN(vectorDistance(value, [1,2], "cosine")));
    }
});

test("distance predicates and compiled parity", () => {
    const query = { $and: [{ v: { $distance: { center: [0,0,0], $gte: 1, $lte: 2 } } }, { active: true }] };
    const compiled = compileQuery(query);
    for (const [v, active, expected] of [[[1,0,0],true,true], [[0,0,0],true,false], [[3,0,0],true,false], [[1,0],true,false], [[1,0,0],false,false]]) {
        assert.equal(queryData({v,active}, query), expected);
        assert.equal(compiled({v,active}), expected);
    }
    assert.equal(queryData({v:[1,2]}, {v:{$distance:{center:[1,2],metric:"unknown",$lte:1}}}), false);
    assert.equal(queryData({v:[1,2]}, {v:{$distance:{center:[1,2]}}}), false);
});

test("vector sorting and legacy geographic sorting", () => {
    const data = [{id:1,v:[3,0,0]}, {id:2,v:[1,0,0]}, {id:3,v:[0]}, {id:4,v:[2,0,0]}];
    for (const [direction, ids] of [["asc",[2,4,1,3]],["desc",[1,4,2,3]]]) {
        assert.deepEqual(sortData([...data], [{key:"v",near:[0,0,0],metric:"euclidean",direction}]).map(x=>x.id),ids);
    }
    assert.deepEqual(sortData([{v:[2,0]},{v:[1,0]}], [{key:"v",near:[0,0]}]).map(x=>x.v),[[1,0],[2,0]]);
});
