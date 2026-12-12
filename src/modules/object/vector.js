// Pairwise distance primitives. Invalid inputs return NaN.
import { geoDistance } from "./geo.js";

function prepareMeasure(center, metric) {
    if (metric === "haversine") return value => geoDistance(value, center);
    if (!["euclidean", "manhattan", "cosine", "chebyshev", "dot"].includes(metric) ||
        !Array.isArray(center) || !center.length) return () => NaN;
    const reference = center.slice();
    let scale = 0;
    for (let i = 0; i < reference.length; i++) {
        if (!Number.isFinite(reference[i])) return () => NaN;
        scale = Math.max(scale, Math.abs(reference[i]));
    }
    let norm = 0;
    if (metric === "cosine") {
        if (!scale) return () => NaN;
        for (let i = 0; i < reference.length; i++) {
            reference[i] /= scale;
            norm += reference[i] * reference[i];
        }
        norm = Math.sqrt(norm);
    }
    return value => {
        if (!Array.isArray(value) || value.length !== reference.length) return NaN;
        let sum = 0, magnitude = 0, valueScale = 0;
        for (let i = 0; i < value.length; i++) {
            if (!Number.isFinite(value[i])) return NaN;
            if (metric === "dot") sum += value[i] * reference[i];
            else if (metric === "cosine") valueScale = Math.max(valueScale, Math.abs(value[i]));
            else {
                const delta = Math.abs(value[i] - reference[i]);
                if (metric === "manhattan") sum += delta;
                else if (metric === "chebyshev") sum = Math.max(sum, delta);
                else sum += delta * delta;
            }
        }
        if (metric === "euclidean") {
            if (Number.isFinite(sum) && sum > 0) return Math.sqrt(sum);
            // Recover from overflow or underflow in squared differences.
            let distance = 0;
            for (let i = 0; i < value.length; i++) distance = Math.hypot(distance, value[i] - reference[i]);
            return distance;
        }
        if (metric !== "cosine") return Number.isFinite(sum) ? sum : NaN;
        if (!valueScale) return NaN;
        for (let i = 0; i < value.length; i++) {
            const component = value[i] / valueScale;
            sum += component * reference[i];
            magnitude += component * component;
        }
        return 1 - Math.max(-1, Math.min(1, sum / (Math.sqrt(magnitude) * norm)));
    };
}

export function prepareDistance(center, metric = "euclidean") {
    return metric === "dot" ? () => NaN : prepareMeasure(center, metric);
}

export function vectorDistance(value, center, metric = "euclidean") {
    return prepareDistance(center, metric)(value);
}

// Similarity scores increase with relevance; distance decreases.
export function prepareSimilarity(center, metric = "cosine") {
    if (metric !== "cosine" && metric !== "dot") return () => NaN;
    const measure = prepareMeasure(center, metric);
    return metric === "dot" ? measure : value => 1 - measure(value);
}
