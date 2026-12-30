# CoCreate-utils

A simple utils component in vanilla javascript. Easily configured using HTML5 attributes and/or JavaScript API. Take it for a spin in our [playground!](https://CoCreateJS.com/docs/utils)

![minified](https://img.badgesize.io/https://cdn.CoCreateJS.com/utils/latest/CoCreate-utils.min.js?style=flat-square&label=minified&color=orange)
![gzip](https://img.badgesize.io/https://cdn.CoCreateJS.com/utils/latest/CoCreate-utils.min.js?compression=gzip&style=flat-square&label=gzip&color=yellow)
![brotli](https://img.badgesize.io/https://cdn.CoCreateJS.com/utils/latest/CoCreate-utils.min.js?compression=brotli&style=flat-square&label=brotli)
![GitHub latest release](https://img.shields.io/github/v/release/CoCreateJS/utils?style=flat-square)
![License](https://img.shields.io/github/license/CoCreateJS/utils?style=flat-square)
![Hiring](https://img.shields.io/static/v1?style=flat-square&label=&message=Hiring&color=blueviolet)

![CoCreate-utils](https://cdn.CoCreateJS.com/docs/CoCreate-utils.gif)

## [Docs & Demo](https://CoCreateJS.com/docs/utils)

For a complete guide and working demo refer to the [doumentation](https://CoCreateJS.com/docs/utils)

## CDN

```html
<script src="https://cdn.CoCreateJS.com/utils/latest/CoCreate-utils.min.js"></script>
```

```html
<script src="https://cdn.CoCreateJS.com/utils/latest/CoCreate-utils.min.css"></script>
```

## NPM

```shell
$ npm i @cocreate/utils
```

## yarn

```shell
$ yarn install @cocreate/utils
```

## Module Usage

### ESM (tree-shaking)

```js
import { uid, ObjectId } from "@cocreate/utils";
```

### ESM subpath imports

```js
import { getValueFromObject } from "@cocreate/utils/getValueFromObject";
import { queryElements } from "@cocreate/utils/queryElements";
```

### CommonJS (Node)

```js
const { uid, ObjectId } = require("@cocreate/utils");
const { getValueFromObject } = require("@cocreate/utils/getValueFromObject");
```

## Location and deployment discovery

### `getLocation(options = {})`

Available in browsers and Node.js. Resolves IP-based geographic and network
metadata for the current runtime.

```js
import { getLocation } from "@cocreate/utils";

const location = await getLocation();
const refreshed = await getLocation({ bypassCache: true, timeout: 3000 });
```

The normalized location object includes:

| Fields | Description |
| --- | --- |
| `ip` | Discovered IP address, or local fallback |
| `city`, `region`, `country`, `countryCode`, `continent` | Geographic metadata |
| `latitude`, `longitude` | Approximate geographic coordinates |
| `timezone`, `org` | Time zone and network organization |
| `source`, `timestamp` | Discovery source and timestamp |
| `isPartial`, `isLocal` | Partial-result and local-fallback indicators |

The default timeout is 3000 milliseconds per provider request. Results are
cached in memory, and browsers also reuse sessionStorage and refresh on network
reconnection. Set `bypassCache: true` to request fresh data. Unavailable
providers are tried in sequence before falling back to a local or loopback IP.
IP-derived location is approximate and fields may be unavailable.

### `getDeployment(fallbackId, existing = {})`

Available only in Node.js. Discovers the hosting environment and internally
calls `getLocation()` concurrently with infrastructure discovery. Consumers
do not need to call both functions to construct a deployment.

```js
import { getDeployment } from "@cocreate/utils";

const deployment = await getDeployment(server.id, server.deployment);
server.deployment = deployment;
server.ip = deployment.location.ip;
```

The returned object contains `provider`, `region`, `zone`, `id`, `type`,
and the nested `location` object described above, alongside existing
deployment metadata. The top-level region identifies the hosting provider's
region; the nested region describes geographic location. The deployment ID
identifies the provider resource when available, with `fallbackId` used for
local or configured fallback identity.

Discovery probes supported cloud metadata services, then bare-metal identity,
environment configuration and local fallback. Known discovered values enrich
the existing deployment without dropping configured cloud, DNS or capacity
metadata. A local or bare-metal fallback does not replace a saved deployment
from a different provider. Location fields are merged with existing location
metadata, with newly returned fields taking precedence.

CoCreate Server owns deployment initialization and worker inheritance.
CoCreate Cluster consumes that context; Socket Client uses `getLocation()`
independently.

## Dot notation arrays

`dotNotationToObject(data, target)` merges dotted paths into `target` and
updates existing arrays in place.

| Selector | Behavior |
| --- | --- |
| `items[]` | Append a value or the elements of an array. |
| `items[-]` | Prepend a value or the elements of an array in their supplied order. |
| `items[0]` | Assign an index, or remove the entry with `undefined` and shift subsequent entries. |
| `items[a]` | Collect fields such as `items[a].name` into the same entry during a conversion. |

```js
import { dotNotationToObject } from "@cocreate/utils";

dotNotationToObject({
    "items[-]": [1, 2],
    "items[]": [5, 6]
}, { items: [3, 4] });
// { items: [1, 2, 3, 4, 5, 6] }
```

## Rendering values in strings

`renderValue` resolves CoCreate double-curly values and AST expressions. Pass
the evaluator from `@cocreate/evaluate` in the final options object. It can
run without a DOM node when the expression reads from the supplied data. It
resolves nested values from the innermost placeholder outward, while callers
with their own nested scopes can pass a custom `resolveValue` callback.

```js
import { renderValue } from "@cocreate/utils";
import { evaluate } from "@cocreate/evaluate";

const html = await renderValue(
	undefined,
	{
		data: { ready: "<ready>" },
		object: { status: "ready" },
		module: { name: "utils" }
	},
	"<p>{{data.{{object.status}}}} {{$data.module.name}}</p>",
	undefined,
	undefined,
	undefined,
	undefined,
	{ escapeOutput: true, evaluate }
);
```

The optional `escapeOutput` option escapes resolved values for HTML string
output. DOM renderers can omit it because the DOM handles text and attribute
escaping when values are assigned.

## Querying and Sorting

CoCreate exposes one data-object API across MongoDB, IndexedDB, MySQL, and
other storage providers. MongoDB query and sort behavior is the canonical
contract. A storage wrapper may use its native query engine or indexes as an
optimization, but it must return the same logical result.

The shared helpers are available from `@cocreate/utils`:

```js
import { queryData, compileQuery, searchData, sortData, geoDistance } from "@cocreate/utils";
```

### Querying

`queryData(object, query)` evaluates a MongoDB-style query against one object.
It returns a boolean. Keys may use dot notation and explicit array indices
to address nested values. Range operators use JavaScript relational comparisons.
`$includes` calls native string or array `includes()`. `$in` checks whether the
field value, or any member of an array field, is included in the choices.
`$nin` negates that result. `$eq` and `$ne` retain structural equality for
arrays and objects.

```js
const matches = queryData(
    {
        status: "active",
        profile: { score: 82 },
        tags: ["customer", "priority"]
    },
    {
        status: "active",
        "profile.score": { $gte: 80 },
        tags: { $in: ["priority"] }
    }
);
```

Queries can combine conditions using `$and`, `$or`, and `$nor`. Supported
field operators include equality and inequality comparisons, membership,
array matching, existence, regular expressions, type checks, and modulus
checks. Storage wrappers should translate these conditions to their native
query language when equivalent behavior is available and use the shared
helper as the compatibility fallback.

### Geospatial querying

Coordinates accept `{ latitude, longitude }`, `{ lat, lng }`, GeoJSON Point
objects, or GeoJSON coordinate pairs `[longitude, latitude]`. Invalid and
missing coordinates never match. Distances use the mean Earth radius and are
returned in kilometers. Box edges and polygon boundaries are included; boxes
whose west longitude exceeds their east longitude cross the international date
line.

`$geoWithin` accepts one of `$box: [[west, south], [east, north]]`,
`$radius: { center, radiusKm }`, or `$polygon: [[longitude, latitude], ...]`.
The same operator works in `queryData` and the reusable `compileQuery`
predicate. For ordering, add `near` to a sort descriptor; distance is calculated
from the value at `key`, and `direction` can be `asc` or `desc`:

```js
const nearby = sortData(records, [{
    key: "location",
    near: { latitude: 37.77, longitude: -122.42 },
    direction: "asc"
}]);
```
Records with invalid or missing coordinates sort after valid coordinates in
either direction.

`searchData(object, search)` performs text-oriented matching across an object.
It is separate from structured `queryData` filtering and can be applied after
a record satisfies the structured query.

### Vector querying and sorting

Vectors are nonempty arrays of finite numbers with matching dimensions.
The CoCreate-specific `$distance` and `$similarity` operators compare one
field against a supplied `center` using one or more numeric comparison
operators (`$eq`, `$ne`, `$lt`, `$lte`, `$gt`, `$gte`).
Both work with `queryData` and `compileQuery`.

```js
const filter = {
    embedding: {
        $similarity: { center: [1, 2, 3], metric: "cosine", $gte: 0.85 }
    }
};
const matches = compileQuery(filter);
const sorted = sortData(records.filter(matches), [{
    key: "embedding", near: [1, 2, 3], metric: "cosine", similarity: true
}]);
```

Distance metrics: `euclidean` (filter default), `manhattan`, `chebyshev`,
`cosine` (one minus cosine similarity), and `haversine` (kilometers).
Similarity metrics: `cosine` (default, -1 to 1) and `dot` (dot product).
Dot product is not a distance metric. Zero vectors are invalid for cosine.
Invalid inputs do not match positive distance or similarity predicates and
sort last in proximity sorts in either direction.

For sorting, `near` without a metric retains geographic Haversine behavior.
Set a vector metric explicitly, or set `similarity: true` for cosine
similarity by default. Dot product selects similarity automatically.
Distance defaults to ascending and similarity to descending; explicit
direction overrides the default. Secondary sort fields break ties.

These are exact pairwise comparisons, not vector indexes or aggregation.
Storage adapters must preserve these semantics before pagination.

### Multi-field sorting

`sortData(data, sort)` applies sort fields in their declared order:

```js
const sorted = sortData(records, [
    { key: "status", direction: "asc" },
    { key: "updated.on", direction: "desc" },
    { key: "_id", direction: "desc" }
]);
```

The function sorts the input array in place and returns that same array.
The first field is the primary sort. The second field is compared only when
the primary values are equal, and each later field breaks ties left by all
preceding fields. A missing secondary or tertiary value does not exclude the
record.

Sorting follows MongoDB conventions:

- Keys support dot notation, including nested values such as `updated.on`.
- A missing field is treated as `null` for comparison.
- Null and missing values sort before ordinary values in ascending order and
  after them in descending order.
- Values of different types follow MongoDB's BSON comparison order.
- Array and object comparisons should follow MongoDB behavior where the
  corresponding JavaScript representation permits it.
- Equal keys retain their input order in JavaScript. Include `_id` as the final
  field for deterministic pagination across storage adapters.

### Storage-native sorting

Storage wrappers should prefer native sorting when it produces the canonical
result:

- MongoDB can use its native sort directly.
- IndexedDB can use one cursor over a compound index when every indexed field
  is present and all fields use the same direction.
- SQL wrappers can translate the sort to `ORDER BY` while explicitly matching
  MongoDB's null ordering.
- Mixed directions, optional IndexedDB index fields, or incompatible native
  type ordering must use the shared comparator as a fallback.

IndexedDB compound indexes omit records that do not contain every indexed
field. Therefore, an optional secondary or tertiary field must not be placed
in the only cursor used to collect results unless the wrapper also collects
the omitted records. Falling back to `sortData` preserves the unified
behavior.

### Pagination

Filtering and the complete canonical ordering must be established before
`index` and `limit` are applied. Paginating an incompletely sorted result set
can return different records across storage providers.

For cursor pagination, include `_id` as the final sort key and build the next
range from all sort-key values plus `_id`. This provides a deterministic
boundary when multiple records share the same preceding values.

## Build

```shell
# Build UMD + ESM + CJS
npm run build

# Build only module outputs
npm run build:modules

# Build only UMD bundle
npm run build:umd
```

# Table of Contents

-   [Table of Contents](#table-of-contents)
-   [Location and deployment discovery](#location-and-deployment-discovery)
-   [Querying and Sorting](#querying-and-sorting)
-   [Announcements](#announcements)
-   [Roadmap](#roadmap)
-   [How to Contribute](#how-to-contribute)
-   [About](#about)
-   [License](#license)

<a name="announcements"></a>

# Announcements

All updates to this library are documented in our [CHANGELOG](https://github.com/CoCreateJS/utils/blob/master/CHANGELOG.md) and [releases](https://github.com/CoCreateJS/utils/releases). You may also subscribe to email for releases and breaking changes.

<a name="roadmap"></a>

# Roadmap

If you are interested in the future direction of this project, please take a look at our open [issues](https://github.com/CoCreateJS/utils/issues) and [pull requests](https://github.com/CoCreateJS/utils/pulls). We would love to hear your feedback.

<a name="about"></a>

# About

CoCreate-utils is guided and supported by the CoCreate Developer Experience Team.

Please Email the Developer Experience Team [here](mailto:develop@CoCreateJS.com) in case of any queries.

CoCreate-utils is maintained and funded by CoCreate. The names and logos for CoCreate are trademarks of CoCreate, LLC.

<a name="contribute"></a>

# How to Contribute

We encourage contribution to our libraries (you might even score some nifty swag), please see our [CONTRIBUTING](https://github.com/CoCreateJS/utils/blob/master/CONTRIBUTING.md) guide for details.

We want this library to be community-driven, and CoCreate led. We need your help to realize this goal. To help make sure we are building the right things in the right order, we ask that you create [issues](https://github.com/CoCreateJS/utils/issues) and [pull requests](https://github.com/CoCreateJS/utils/pulls) or merely upvote or comment on existing issues or pull requests.

We appreciate your continued support, thank you!

<a name="license"></a>

# License

This software is dual-licensed under the GNU Affero General Public License version 3 (AGPLv3) and a commercial license.

-   **Open Source Use**: For open-source projects and non-commercial use, this software is available under the AGPLv3. The AGPLv3 allows you to freely use, modify, and distribute this software, provided that all modifications and derivative works are also licensed under the AGPLv3. For the full license text, see the [LICENSE file](https://github.com/CoCreateJS/utils/blob/master/LICENSE).

-   **Commercial Use**: For-profit companies and individuals intending to use this software for commercial purposes must obtain a commercial license. The commercial license is available when you sign up for an API key on our [website](https://CoCreateJS.com). This license permits proprietary use and modification of the software without the copyleft requirements of the AGPLv3. It is ideal for integrating this software into proprietary commercial products and applications.

If you have not purchased a commercial license and intend to use this software for commercial purposes, you are required to sign up for an API key on our website.

### Leading `$this` selector

Start a query branch with `$this` to return the current element, or attach a
CSS selector to test that element with `matches()` before continuing:

```html
click-query="$this:checked $closest .api-type-filter input:checked[]"
click-query="$this.active[aria-pressed='true'] $parent .target"
```

`$this#id`, `$this.class`, `$this[attribute]`, and pseudo-classes all match the
current element, rather than descendants. A failed match stops only that
comma-separated branch. Bare `$this` returns the current element without a
test. Whitespace after the attached selector starts the remaining query;
whitespace inside quoted attributes or parentheses remains part of the test.
`$this` is supported only at the beginning of a branch. Existing traversal
operators and descendant selectors continue normally after it.

### Resolve property names

```js
import { resolveProperty } from "@cocreate/utils";

const key = resolveProperty(element, "textcontent"); // "textContent"
if (key !== undefined) element[key] = "Updated";
```

`resolveProperty(object, name)` returns the original string key matching a name
without case sensitivity, or `undefined` when no match exists. It searches own
and inherited properties, including non-enumerable properties, without reading
getters. Distinct keys must be unique ignoring case: `myMethod` and `mymethod`
on the same object or its prototype chain cause a `TypeError`, even if one is
an exact match. Overrides using the same spelling are allowed. The caller
chooses whether to read, assign, or invoke the resolved member.

AST evaluation is provided by [`@cocreate/evaluate`](../evaluate/README.md).

## Query and update operator contracts

The executable operator suites are `test/query-operators.test.js` and `test/createUpdate.test.js`.

Query coverage includes `$eq`, `$ne`, `$not`, `$lt`, `$lte`, `$gt`, `$gte`, `$in`, `$nin`, `$all`, `$elemMatch`, `$size`, `$exists`, `$regex`/`$options`, `$type` (including aliases), `$mod`, `$where`, and `$and`/`$or`/`$nor`. Tests cover missing/null values, scalar types, arrays and objects, nested logical conditions, dot/bracket paths, and repeated regular-expression evaluation. Dotted traversal keeps actual leaf values separate: `$size` and `$type` inspect stored values, not a synthetic array of traversal results. Positive predicates can match a leaf; `$ne`, `$nin`, and `$not` exclude matching leaves across the path. Relational operators retain native JavaScript coercion.

Update coverage includes `$set`, `$rename`, `$inc`, `$push`, `$each`, `$splice`, `$unset`, `$delete`, `$slice`, `$pop`, `$shift`, `$addToSet`, and `$pull`, plus flat operator keys, bracket shorthand, and global operators. `createUpdate` mutates its target, returning the target on success or `false` on invalid operations. It is not a transaction; callers requiring rollback must apply updates to a detached copy, as CoCreateDB does.

Plain bracket assignments insert, while `$set` replaces an array position. `$push` appends one value and `$each` appends or inserts multiple values. `$splice` takes the native `Array.prototype.splice` argument list and mutates an Array in place; for example, `{ $splice: { items: [1, 0, "new"] } }` inserts at index 1, and `{ "$splice.items": [1, 2] }` deletes two elements from that index. Native negative indexes, omitted `deleteCount`, and boundary handling apply. `$splice` requires an existing Array target and an argument array.

`$slice` takes the native `slice` argument list and replaces the targeted property with the returned value; for example, `{ $slice: { items: [1, 3] } }` assigns `items.slice(1, 3)` back to `items`. It supports Arrays, Strings, TypedArrays, ArrayBuffers, Blobs, and Files through `Blob.slice()`. Native exclusive ends, negative indexes, omitted arguments, and each type's native addressing units and return type apply. Missing properties are unchanged; unsupported target types and non-array argument lists fail. `$delete` and `$unset` remove a property or selected array position, `$pop` removes the last element, and `$shift` removes the first. `$addToSet` and `$pull` compare whole array/object values by deep equality. MongoDB-style update modifiers and query predicates inside `$pull` are not implicitly supported. Rename destinations are root-relative dot/bracket paths. Use `$set` to store a literal string that is itself a recognized operator name, such as `$pop`.

Unknown update operators, unsafe prototype paths, nonnumeric increments, and array operations on non-arrays fail. Existing exported helper APIs remain available.

`$addToSet` accepts `{ $each: [...] }` to add multiple distinct values in one update; a literal array without `$each` remains one set element.

### Final-value update changes

`createUpdateChanges(before, after)` returns a JSON-safe `$set`/`$unset` patch of
actual differences, using dotted paths for nested objects and whole values for
changed arrays. Unchanged keys are omitted. Reapplying the resulting patch does
not repeat increments or insertions. `mergeUpdateChanges(previous, next)` coalesces
resolved patches while preserving changed-and-reverted paths and parent/child
replacement semantics. Both helpers are exported alongside `createUpdate` from
the browser and server entries. `createUpdate` still mutates/returns the complete
target document; storage callers keep their existing contract.
# Event registration and dispatch are provided by Utils. Import `on`, `once`, `off`, and `emit` from `@cocreate/utils`; declarative DOM event handling is initialized through `@cocreate/elements`.



## Group selection and property projection

Both helpers are available through the browser and server Utils entry points.

```js
import { groupData, keyData, sortData } from "@cocreate/utils";

const selected = groupData(
    sortData([...servers], [{ key: "load", direction: "asc" }]),
    [{ key: "clusterId", limit: 1 }]
);
const result = selected.map(object => keyData(object, ["uuid", "host"]));
```

- `groupData(data, group)` accepts a descriptor or an ordered array of descriptors.
  Each descriptor selects the first `limit` objects per key value, preserving
  input order and object references. The default limit is 1; 0 is unlimited.
  Multiple descriptors apply sequentially. Keys support dotted and numeric
  bracket paths. Group equality uses JavaScript Map semantics (object keys
  compare by identity; missing and undefined share a group).
- `keyData(object, key)` accepts a path, array of paths, or an object mapping paths to numeric
  inclusion (1) or exclusion (0). Object projections must use one mode; mixed
  modes and other values are rejected. An empty projection object returns the
  input unchanged. Exclusion copies only affected containers. It returns a
  projected object preserving nested structure and numeric array positions.
  Missing paths are omitted; an empty path list returns an empty object for
  object inputs. Selecting a parent includes its entire value and supersedes
  descendant selections. Selected complete values are shared references, not
  deep clones. Neither helper modifies the input. Omitted or null configuration
  returns the input unchanged.

These helpers do not depend on DB or perform pagination, persistence or
replication.

### DOM prefixes

`getData` and `setData` accept an unseparated namespace, such as `prefix: "state"`. `getData` collects JSON objects from `state`, string values from `state.*`, and explicit keys from `state-key` using `getValue()`, in that precedence order. `setData` writes only to `state-key` destinations. Unprefixed `key` remains supported. Configuration attributes such as `state-on` are not data declarations. `queryElements` and `queryElement` retain literal prefix semantics (for example `prefix: "render-"` for `render-query`).

### Data declaration contract

Pass the namespace without a separator, for example `prefix: "state"`. The utility constructs the dash and dot separators.

```html
<div state='{"enabled":true}' state.user.name="Frankie"></div>
<input state-key="firstName" state-value="Frankie">
```

`getData({ form, elements, prefix, normalize: true })` collects JSON objects, dotted attributes and explicit keys in ascending precedence, across the entire scope. Explicit elements override form discovery. Form discovery includes the root, associated controls and descendants. Template controls and `state-get-data="false"` are excluded. JSON preserves types; dotted attributes are strings; explicit keys use the element value API. Invalid JSON is ignored. Unsafe paths are rejected. Array keys accumulate values, and `{}` merges whole-object controls. Use `normalize: false` for flat mutation paths.

`setData({ form, prefix, data })` writes only explicit keys and honors `state-set-data="false"`. Dotted and JSON declarations are not write destinations.

Collection is intended not to mutate control-owned values. Validate the contract with `node --test test/getData.test.js` and run the complete Utils regression suite with `node --test test/*.test.js`. Include grouped array conflicts and large array accumulation in regression and performance checks.

## Explicit element assignment

`setData({ form, prefix, data })` retains synchronous key-based form binding.
`setData({ elements, data })` targets only the supplied iterable, without descendant discovery. Await this path for asynchronous methods.

```js
await setData({ elements: [element], data: {
    title: "a,b",
    "$style.color": "red",
    hidden: false
} });
```

Ordinary keys address HTML attributes; dollar-prefixed keys address JavaScript properties or methods, including nested paths. Literal assignments do not split comma-separated strings or advance through array values. With an explicit prefix, a matching namespaced key binding takes precedence over direct operations. Template exclusions and setter opt-outs apply.

Events enables `toggle: true` for toggling values, with optional `deactivate`, `dispatch` and `isActive` execution context. Only trusted operation objects should be used for direct assignment: property and method access can have side effects. Form data binding does not use this operation interpreter.
