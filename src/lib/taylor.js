// Truncated Taylor series arithmetic ("Taylor-mode automatic
// differentiation"), behind exact derivatives of any order.
//
// A series is an array [a0, a1, ..., aN]: the Taylor coefficients of a
// function around the point where a derivative is taken, so f^(k)(x0) is
// k! · a_k. Evaluating an expression with the variable as [x0, 1, 0, ...]
// and every operation done on whole series gives all its derivatives at x0
// at once, exactly up to rounding: no step sizes, no growing formulas, and
// O(N²) work per operation. The recurrences are the standard ones (see
// Griewank & Walther, "Evaluating Derivatives", ch. 13).

export class Unsupported extends Error {}

export const constant = (c, n) => {
    const s = new Array(n + 1).fill(0);
    s[0] = c;
    return s;
};
export const variable = (x0, n) => {
    const s = constant(x0, n);
    if (n >= 1) s[1] = 1;
    return s;
};

export const isConstant = (a) => a.every((v, k) => k === 0 || v === 0);

export const add = (a, b) => a.map((v, k) => v + b[k]);
export const sub = (a, b) => a.map((v, k) => v - b[k]);
export const neg = (a) => a.map((v) => -v);
export const scale = (a, c) => a.map((v) => v * c);

export const mul = (a, b) => {
    const n = a.length - 1;
    const c = new Array(n + 1).fill(0);
    for (let k = 0; k <= n; k++) {
        let total = 0;
        for (let j = 0; j <= k; j++) total += a[j] * b[k - j];
        c[k] = total;
    }
    return c;
};

export const div = (a, b) => {
    if (b[0] === 0) throw new Unsupported("division by zero at the point");
    const n = a.length - 1;
    const c = new Array(n + 1).fill(0);
    for (let k = 0; k <= n; k++) {
        let total = a[k];
        for (let j = 1; j <= k; j++) total -= b[j] * c[k - j];
        c[k] = total / b[0];
    }
    return c;
};

export const exp = (a) => {
    const n = a.length - 1;
    const e = new Array(n + 1).fill(0);
    e[0] = Math.exp(a[0]);
    for (let k = 1; k <= n; k++) {
        let total = 0;
        for (let j = 1; j <= k; j++) total += j * a[j] * e[k - j];
        e[k] = total / k;
    }
    return e;
};

export const log = (a) => {
    if (!(a[0] > 0)) throw new Unsupported("log of a value that isn't positive");
    const n = a.length - 1;
    const l = new Array(n + 1).fill(0);
    l[0] = Math.log(a[0]);
    for (let k = 1; k <= n; k++) {
        let total = 0;
        for (let j = 1; j < k; j++) total += j * l[j] * a[k - j];
        l[k] = (a[k] - total / k) / a[0];
    }
    return l;
};

// a^r for a constant r
const powConstant = (a, r) => {
    const n = a.length - 1;
    if (Number.isInteger(r) && r >= 0 && r <= 64) {
        let result = constant(1, n);
        let base = a;
        let e = r;
        while (e > 0) {
            if (e & 1) result = mul(result, base);
            base = mul(base, base);
            e >>= 1;
        }
        return result;
    }
    if (Number.isInteger(r) && r < 0) return div(constant(1, n), powConstant(a, -r));
    if (!(a[0] > 0)) throw new Unsupported("a power of a value that isn't positive");
    const p = new Array(n + 1).fill(0);
    p[0] = a[0] ** r;
    for (let k = 1; k <= n; k++) {
        let total = 0;
        for (let j = 1; j <= k; j++) total += ((r + 1) * j - k) * a[j] * p[k - j];
        p[k] = total / (k * a[0]);
    }
    return p;
};

export const pow = (a, b) => {
    if (isConstant(b)) return powConstant(a, b[0]);
    if (isConstant(a)) {
        if (!(a[0] > 0)) throw new Unsupported("a power of a value that isn't positive");
        return exp(scale(b, Math.log(a[0])));
    }
    return exp(mul(b, log(a)));
};

// sin and cos (or sinh and cosh) of a series, together.
const sinCos = (a, hyperbolic) => {
    const n = a.length - 1;
    const s = new Array(n + 1).fill(0);
    const c = new Array(n + 1).fill(0);
    s[0] = hyperbolic ? Math.sinh(a[0]) : Math.sin(a[0]);
    c[0] = hyperbolic ? Math.cosh(a[0]) : Math.cos(a[0]);
    for (let k = 1; k <= n; k++) {
        let ts = 0;
        let tc = 0;
        for (let j = 1; j <= k; j++) {
            ts += j * a[j] * c[k - j];
            tc += j * a[j] * s[k - j];
        }
        s[k] = ts / k;
        c[k] = (hyperbolic ? tc : -tc) / k;
    }
    return [s, c];
};

// The series of a function whose derivative is `slope` and value at the
// point is v0 (for arcsin, arctan...).
const integral = (v0, slope) => {
    const n = slope.length - 1;
    const s = new Array(n + 1).fill(0);
    s[0] = v0;
    for (let k = 1; k <= n; k++) s[k] = slope[k - 1] / k;
    return s;
};
const derivativeOf = (a) => [...a.slice(1).map((v, k) => v * (k + 1)), 0];

const one = (a) => constant(1, a.length - 1);

export const FUNCTIONS = {
    sin: (a) => sinCos(a, false)[0],
    cos: (a) => sinCos(a, false)[1],
    tan: (a) => {
        const [s, c] = sinCos(a, false);
        return div(s, c);
    },
    cot: (a) => {
        const [s, c] = sinCos(a, false);
        return div(c, s);
    },
    sec: (a) => div(one(a), sinCos(a, false)[1]),
    csc: (a) => div(one(a), sinCos(a, false)[0]),
    sinh: (a) => sinCos(a, true)[0],
    cosh: (a) => sinCos(a, true)[1],
    tanh: (a) => {
        const [s, c] = sinCos(a, true);
        return div(s, c);
    },
    coth: (a) => {
        const [s, c] = sinCos(a, true);
        return div(c, s);
    },
    sech: (a) => div(one(a), sinCos(a, true)[1]),
    csch: (a) => div(one(a), sinCos(a, true)[0]),
    exp,
    log: (a, base) => (base ? div(log(a), log(base)) : log(a)),
    log10: (a) => scale(log(a), 1 / Math.LN10),
    sqrt: (a) => powConstant(a, 0.5),
    nthRoot: (a, root) => {
        if (!isConstant(root)) throw new Unsupported("a root that changes");
        return powConstant(a, 1 / root[0]);
    },
    asin: (a) => {
        if (!(Math.abs(a[0]) < 1)) throw new Unsupported("arcsin at ±1 or beyond");
        return integral(Math.asin(a[0]), div(derivativeOf(a), powConstant(sub(one(a), mul(a, a)), 0.5)));
    },
    acos: (a) => {
        if (!(Math.abs(a[0]) < 1)) throw new Unsupported("arccos at ±1 or beyond");
        return integral(Math.acos(a[0]), neg(div(derivativeOf(a), powConstant(sub(one(a), mul(a, a)), 0.5))));
    },
    atan: (a) => integral(Math.atan(a[0]), div(derivativeOf(a), add(one(a), mul(a, a)))),
    acot: (a) => integral(Math.PI / 2 - Math.atan(a[0]), neg(div(derivativeOf(a), add(one(a), mul(a, a))))),
    abs: (a) => {
        if (a[0] === 0) throw new Unsupported("|…| where it's 0");
        return a[0] > 0 ? a : neg(a);
    },
};

const FACTORIAL = [1];
for (let k = 1; k <= 170; k++) FACTORIAL[k] = FACTORIAL[k - 1] * k;

// f^(order)(x0) from the series of f around x0.
export const derivativeFrom = (series, order) => series[order] * FACTORIAL[order];
