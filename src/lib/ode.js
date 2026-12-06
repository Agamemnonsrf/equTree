// Solving systems of differential equations, dy/dt = f(t, y), for rate
// cards (see evaluate.js). Dormand–Prince 5(4): an adaptive Runge–Kutta
// method, the one behind most "ode45"-style solvers. Every accepted step is
// kept, so asking for another time (the next point of a plot) only steps on
// from the nearest step already taken.

const RTOL = 1e-9;
const ATOL = 1e-12;
const MAX_STEPS = 200000;

// Dormand–Prince tableau
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [
    [],
    [1 / 5],
    [3 / 40, 9 / 40],
    [44 / 45, -56 / 15, 32 / 9],
    [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
    [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
    [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

export class OdeError extends Error {}

// the index of the biggest value (the one blowing up)
const largest = (values) => values.reduce((best, v, i) => (Math.abs(v) > Math.abs(values[best]) ? i : best), 0);

const combine = (y, h, ks, weights) =>
    y.map((v, i) => {
        let total = v;
        for (let s = 0; s < weights.length; s++) if (weights[s]) total += h * weights[s] * ks[s][i];
        return total;
    });

// One Dormand–Prince step from (t, y) of size h: the new y and its error.
// A stage whose rates aren't finite makes the step fail (err: Infinity), so
// a smaller one is tried; only at (t, y) itself is that an error.
const step = (f, t, y, h) => {
    const ks = [];
    for (let s = 0; s < 7; s++) {
        const ys = s === 0 ? y : combine(y, h, ks, A[s]);
        const rates = f(t + C[s] * h, ys);
        const bad = rates.findIndex((rate) => !Number.isFinite(rate));
        if (bad >= 0) {
            if (s === 0) {
                throw new OdeError(`${f.names[bad]}′ isn't a number at t = ${Number(t.toPrecision(4))}`);
            }
            return { y: ys, err: Infinity, blown: bad };
        }
        ks.push(rates);
    }
    const y5 = combine(y, h, ks, B5);
    const y4 = combine(y, h, ks, B4);
    let err = 0;
    for (let i = 0; i < y.length; i++) {
        const scale = ATOL + RTOL * Math.max(Math.abs(y[i]), Math.abs(y5[i]));
        err = Math.max(err, Math.abs(y5[i] - y4[i]) / scale);
    }
    return { y: y5, err };
};

/**
 * A solution of dy/dt = f(t, y) with y(t0) = y0, worked out as far as it's
 * asked for. `f` returns an array of rates and throws for values it can't
 * work out. `at(t)` returns y(t), for t before t0 as well as after.
 */
export const createSolution = (f, t0, y0, names) => {
    const checked = (t, y) => f(t, y);
    checked.names = names;
    // the steps taken so far, each way from t0: [{ t, y, h }], t0 first
    const tracks = { 1: [{ t: t0, y: y0, h: null }], [-1]: [{ t: t0, y: y0, h: null }] };
    let steps = 0;

    const advance = (from, to, dir, track) => {
        let { t, y } = from;
        let h = from.h || Math.min(Math.abs(to - t), 0.01 * Math.max(1, Math.abs(to - t0))) || 1e-3;
        while (dir * (to - t) > 0) {
            if (++steps > MAX_STEPS) throw new OdeError("This system is too hard to solve this far (it may be stiff)");
            const last = dir * (to - t) <= h * (1 + 1e-12);
            const size = last ? Math.abs(to - t) : h;
            const { y: next, err, blown } = step(checked, t, y, dir * size);
            if (!next.every(Number.isFinite) || !(err <= 1)) {
                // too big a step: try a smaller one
                h = size * Math.max(0.1, Number.isFinite(err) ? 0.9 * err ** -0.2 : 0.1);
                if (h < 1e-12 * Math.max(1, Math.abs(t))) {
                    const worst = blown !== undefined ? blown : largest(y);
                    throw new OdeError(`${names[worst]} blows up near t = ${Number(t.toPrecision(4))}`);
                }
                continue;
            }
            t = last ? to : t + dir * size;
            y = next;
            h = size * Math.min(5, Math.max(0.2, 0.9 * (err || 1e-10) ** -0.2));
            if (!last && track) track.push({ t, y, h });
        }
        return y;
    };

    return {
        at(t) {
            if (t === t0) return y0;
            const dir = t > t0 ? 1 : -1;
            const track = tracks[dir];
            const end = track[track.length - 1];
            if (dir * (t - end.t) > 0) {
                // beyond the steps taken so far: carry on (keeping the steps)
                return advance(end, t, dir, track);
            }
            // within them: step from the last one before t
            let lo = 0;
            let hi = track.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (dir * (track[mid].t - t) <= 0) lo = mid;
                else hi = mid - 1;
            }
            return advance(track[lo], t, dir, null);
        },
    };
};
