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

 test("Chebyshev and similarity predicates and sorting", () => {
    assert.equal(vectorDistance([10,20,30], [12,25,31], "chebyshev"), 5);
    const query = {v: {$similarity: {center:[1,2], metric:"dot", $gte:5}}};
    for (const [v, expected] of [[[1,2],true], [[0,1],false], [[1],false]]) {
        assert.equal(queryData({v},query),expected);
        assert.equal(compileQuery(query)({v}),expected);
    }
    const cosine = {v: {$similarity: {center:[1,0], $gte:0.9}}};
    assert.equal(queryData({v:[2,0]},cosine),true);
    assert.equal(compileQuery(cosine)({v:[0,1]}),false);
    assert.equal(queryData({v:[1,2]}, {v:{$distance:{center:[1,2],metric:"dot",$gte:0}}}),false);
    const data = [{v:[1,0]}, {v:[3,0]}, {v:[0]}];
    assert.deepEqual(sortData(data,[{key:"v",near:[1,0],metric:"dot"}]).map(x=>x.v),[[3,0],[1,0],[0]]);
});

test("strict distance contract and numerical extremes", () => {
    assert.ok(Number.isNaN(vectorDistance([1,2],[1,2],"dot")));
    assert.equal(vectorDistance([1e200,0],[0,0]),1e200);
    assert.equal(vectorDistance([1e-200,0],[0,0]),1e-200);
    const query = {"nested.v": {$similarity:{center:[1,0],$gte:0.9}}};
    const records = [{nested:{v:[1,0]}},{nested:{v:[0,1]}},{nested:{v:[0,0]}},{}];
    assert.deepEqual(records.map(x=>queryData(x,query)),[true,false,false,false]);
    assert.deepEqual(records.map(compileQuery(query)),[true,false,false,false]);
    const tied = [{id:2,v:[1,0]},{id:1,v:[1,0]},{id:3,v:[0]}];
    assert.deepEqual(sortData(tied,[{key:"v",near:[1,0],metric:"cosine",similarity:true},{key:"id",direction:"asc"}]).map(x=>x.id),[1,2,3]);
});
