import { evaluateAll, evaluateSubtree, rateSystem } from "./evaluate";
import { buildPlot, defaultPlotFor } from "./plot";

// cards: { id: { variable, latex, children: [ids], links: [{ id, variable }], rate } }
const doc = (cards, rootId = "root") => {
    const nodes = {};
    Object.entries(cards).forEach(([id, card]) => {
        nodes[id] = { id, parent: null, variable: null, latex: "", children: [], links: [], ...card };
    });
    Object.values(nodes).forEach((node) => node.children.forEach((c) => (nodes[c].parent = node.id)));
    return { trees: [{ id: "t", rootId }], nodes };
};

const oscillator = (extra = {}) =>
    doc({
        root: { latex: "x", children: ["x"] },
        x: { variable: "x", latex: "-y", children: ["y", "t"], rate: { time: "t", start: 0, initial: "1" } },
        y: { variable: "y", latex: "x", links: [{ id: "x", variable: "x" }], rate: { time: "t", start: 0, initial: "0" } },
        t: { variable: "t", latex: "2" },
        ...extra,
    });

describe("rate cards", () => {
    test("x′ = −y, y′ = x is a circle", () => {
        const r = evaluateAll(oscillator());
        expect(r.x.value).toBeCloseTo(Math.cos(2), 8);
        expect(r.y.value).toBeCloseTo(Math.sin(2), 8);
        expect(r.root.value).toBeCloseTo(Math.cos(2), 8);
        expect(r.x.rateAt).toBe("t = 2");
        expect(r.x.ok && r.y.ok && r.t.ok).toBe(true);
    });

    test("the system is found from either card", () => {
        const { nodes } = oscillator();
        expect(rateSystem(nodes, "y").members).toEqual(["x", "y"]);
        expect(rateSystem(nodes, "x").timeId).toBe("t");
    });

    test("plots sweep t through the solution, backwards too", () => {
        const { nodes } = oscillator();
        [0, 1, 4, -3].forEach((t) => {
            expect(evaluateSubtree(nodes, "root", { t })["root"]).toBeCloseTo(Math.cos(t), 8);
        });
    });

    test("parameters, t in the rule, and cards in between", () => {
        // x′ = k·x with k = 0.5: x = e^{0.5 t}
        const growth = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "k\\cdot x", children: ["k", "t"], rate: { start: 0, initial: "2" } },
            k: { variable: "k", latex: "0.5" },
            t: { variable: "t", latex: "3" },
        });
        expect(evaluateAll(growth).x.value).toBeCloseTo(2 * Math.exp(1.5), 7);
        // x′ = t: x = t²/2
        const ramp = doc({
            x: { variable: "x", latex: "t", children: ["t"], rate: {} },
            t: { variable: "t", latex: "4" },
            root: { latex: "x", children: ["x"] },
        });
        expect(evaluateAll(ramp).x.value).toBeCloseTo(1 + 8, 8);
        // x′ = −z with z = 2x (an ordinary card that changes with x)
        const through = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "-z", children: ["z", "t"], rate: { initial: "1" } },
            z: { variable: "z", latex: "2w", links: [{ id: "x", variable: "w" }] },
            t: { variable: "t", latex: "1" },
        });
        expect(evaluateAll(through).x.value).toBeCloseTo(Math.exp(-2), 8);
    });

    test("a card's own name in its rule is itself", () => {
        const decay = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "-x", children: ["t"], rate: { initial: "1" } },
            t: { variable: "t", latex: "1" },
        });
        expect(evaluateAll(decay).x.value).toBeCloseTo(Math.exp(-1), 9);
    });

    test("what's missing is said plainly", () => {
        const noTime = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "-x", rate: {} },
        });
        expect(evaluateAll(noTime).x.missing).toEqual(["t"]);
        const empty = doc({ root: { latex: "x", children: ["x"] }, x: { variable: "x", latex: "", rate: {} } });
        expect(evaluateAll(empty).x.error).toBe("Write how fast x changes");
        const noStart = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "1", children: ["t"], rate: { initial: "" } },
            t: { variable: "t", latex: "1" },
        });
        expect(evaluateAll(noStart).x.error).toBe("Give x a starting value: x(0) = ?");
        const blowUp = doc({
            root: { latex: "x", children: ["x"] },
            x: { variable: "x", latex: "x^2", children: ["t"], rate: { initial: "1" } },
            t: { variable: "t", latex: "2" },
        });
        expect(evaluateAll(blowUp).x.error).toMatch(/^x blows up near t = 1/);
    });

    test("different letters or start times in one system are reported", () => {
        const r = evaluateAll(
            oscillator({ y: { variable: "y", latex: "x", links: [{ id: "x", variable: "x" }], rate: { start: 1, initial: "0" } } })
        );
        expect(r.x.error).toMatch(/start at different times/);
    });
});

test("ordinary cards left in a loop (rate turned off) say so instead of waiting on each other", () => {
    const plain = (card) => ({ ...card, rate: undefined });
    const d = oscillator();
    const r = evaluateAll(doc({ ...Object.fromEntries(Object.entries(d.nodes).map(([id, n]) => [id, plain(n)])) }));
    expect(r.x.error).toMatch(/^x and y use each other/);
    expect(r.y.error).toMatch(/^y and x use each other/);
    // a loop through a rate card is fine
    expect(evaluateAll(oscillator()).x.error).toBeUndefined();
});

describe("plots of rate cards", () => {
    const plotOf = (d, targetId, fields = {}, visibleX = null) =>
        buildPlot(d, { ...defaultPlotFor(d.nodes, targetId), targetId, ...fields }, d.nodes[targetId].variable || "f", visibleX, 81);

    test("a rate card is drawn against time like any equation", () => {
        const d = oscillator();
        const model = plotOf(d, "x", { xId: "t" }, [0, 2 * Math.PI]);
        expect(model.xId).toBe("t");
        const k = model.lines[0].xs.findIndex((x) => Math.abs(x - Math.PI) < 1e-6);
        expect(model.lines[0].ys[k]).toBeCloseTo(-1, 5);
    });

    test("against time, the view starts where the system starts", () => {
        const model = plotOf(oscillator(), "x", { xId: "t" });
        expect(model.autoView).toMatchObject({ x0: 0, x1: 2.5 });
    });

    test("the other cards of the system are offered as a phase-portrait x-axis", () => {
        const d = oscillator();
        const model = plotOf(d, "y");
        expect(model.candidates.map((c) => c.label)).toContain("x (as t runs)");
    });

    test("a phase portrait traces y against x from the start to t", () => {
        const d = oscillator();
        const model = plotOf(d, "y", { xId: "x", overrides: { t: 2 * Math.PI } });
        expect(model.message).toBeNull();
        expect(model.phase).toMatchObject({ time: "t", from: 0 });
        const { xs, ys } = model.lines[0];
        // x = cos t, y = sin t: the unit circle, starting and ending at (1, 0)
        xs.forEach((x, k) => expect(x * x + ys[k] * ys[k]).toBeCloseTo(1, 5));
        expect(model.startPoint.x).toBeCloseTo(1, 6);
        expect(model.current.x).toBeCloseTo(1, 5);
        expect(model.current.ys[0]).toBeCloseTo(0, 5);
        // t stays a slider: it says how far the path goes
        expect(model.sliders.map((s) => s.id)).toContain("t");
    });

    test("a phase portrait needs time to have run", () => {
        const d = oscillator();
        expect(plotOf(d, "y", { xId: "x", overrides: { t: 0 } }).message).toBe("Move t past 0 to draw the path");
    });
});
