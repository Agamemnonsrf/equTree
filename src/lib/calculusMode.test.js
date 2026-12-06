import { evaluateAll, evaluateSubtree, parseEquation, setCalculusMode } from "./evaluate";
import { buildPlot } from "./plot";
import { latexToMath } from "./latex";

// Builds a state from a compact description:
// { latex, children: { name: "latex" | { latex, children } } }
const build = (spec) => {
    const nodes = {};
    const make = (variable, def, parent) => {
        let id = variable || "root";
        while (nodes[id]) id += "'"; // two cards may share a name
        const latex = typeof def === "string" ? def : def.latex;
        nodes[id] = { id, parent, variable, latex, children: [] };
        Object.entries((typeof def === "object" && def.children) || {}).forEach(([name, child]) => {
            nodes[id].children.push(make(name, child, id));
        });
        return id;
    };
    make(null, spec, null);
    return { trees: [{ id: "t", rootId: "root" }], nodes };
};
const valueOf = (spec) => evaluateAll(build(spec)).root;

beforeAll(() => setCalculusMode(true));
afterAll(() => setCalculusMode(false));

describe("reading calculus notation", () => {
    const calc = (latex) => latexToMath(latex, { calculus: true }).replace(/\s+/g, " ").trim();

    test.each([
        ["\\frac{d}{dx}\\left(x^2\\right)", "calcDerivative(((x^(2))), x, 1)"],
        ["\\frac{d\\Phi}{dt}", "calcDerivative((Phi), t, 1)"],
        ["\\frac{d^2y}{dx^2}", "calcDerivative((y), x, 2)"],
        ["\\frac{\\partial f}{\\partial x}", "calcDerivative((f), x, 1)"],
        ["\\int_{0}^{1}x^2dx", "calcIntegral((x^(2)), x, (0), (1))"],
        ["\\int_0^{\\infty}e^{-t}\\ dt+1", "calcIntegral((e^(-t)), t, (0), (Infinity))+1"],
        ["\\sum_{n=1}^{10}n^2+1", "calcSum((n^(2)), n, (1), (10))+1"],
        ["\\prod_{k=1}^{5}k", "calcProduct((k), k, (1), (5))"],
        ["\\lim_{x\\to0}\\frac{\\sin\\left(x\\right)}{x}", "calcLimit((((sin(x))/(x))), x, (0))"],
        // typed without a subscript, as MathQuill writes "lim x->0 ..."
        ["\\lim x->0\\frac{\\sin\\left(x\\right)}{x}", "calcLimit((((sin(x))/(x))), x, (0))"],
        ["\\lim_{x->\\infty}\\frac{1}{x}", "calcLimit((((1)/(x))), x, (Infinity))"],
        // typed lim_{x→0} sin(x) / x: MathQuill puts the lim in the numerator
        ["\\frac{\\lim_{x->0}\\sin\\left(x\\right)}{x}", "calcLimit((((sin(x))/(x))), x, (0))"],
    ])("%s", (latex, expected) => {
        expect(calc(latex)).toBe(expected);
    });

    test("a plain fraction stays a fraction", () => {
        expect(calc("\\frac{d}{2}")).toBe("((d)/(2))");
    });

    test("helpful errors", () => {
        expect(() => calc("\\int_0^1x^2")).toThrow(/dx/);
        expect(() => calc("\\int x\\ dx")).toThrow(/limits/);
        expect(() => calc("\\sum_{n}^{5}n")).toThrow(/n=1/);
        expect(() => latexToMath("\\int_0^1xdx")).toThrow(/calculus mode/);
    });
});

describe("calculus in cards", () => {
    test("variables bound by calculus aren't missing inputs", () => {
        expect(parseEquation("\\int_{0}^{1}x^2dx").symbols).toEqual([]);
        expect(parseEquation("\\int_{0}^{a}x\\cdot b\\ dx").symbols.sort()).toEqual(["a", "b"]);
    });

    test("integrals, sums, products and limits with local variables", () => {
        expect(valueOf({ latex: "\\int_{0}^{1}x^2dx" }).value).toBeCloseTo(1 / 3, 10);
        expect(valueOf({ latex: "\\int_0^{\\infty}e^{-x}dx" }).value).toBeCloseTo(1, 10);
        expect(valueOf({ latex: "\\sum_{n=1}^{100}n" }).value).toBe(5050);
        expect(valueOf({ latex: "\\sum_{n=1}^{\\infty}\\frac{1}{n^2}" }).value).toBeCloseTo(Math.PI ** 2 / 6, 7);
        expect(valueOf({ latex: "\\prod_{k=1}^{5}k" }).value).toBe(120);
        expect(valueOf({ latex: "\\lim_{x\\to0}\\frac{\\sin\\left(x\\right)}{x}" }).value).toBeCloseTo(1, 9);
    });

    test("limits and other inputs can come from cards", () => {
        const result = valueOf({ latex: "\\int_{0}^{a}k\\cdot x\\ dx", children: { a: "2", k: "3" } });
        expect(result.value).toBeCloseTo(6, 10);
        expect(result.ok).toBe(true);
    });

    test("a derivative is taken at the value of the card it's about", () => {
        const result = valueOf({ latex: "\\frac{d}{dx}\\left(x^3\\right)", children: { x: "2" } });
        expect(result.value).toBe(12);
        // x is used (by the derivative), so it isn't flagged unused
        expect(result.ok).toBe(true);
    });

    test("Faraday's law: dΦ/dt through the tree", () => {
        // EMF = -N dΦ/dt, Φ = B·A·cos(ωt): EMF = N·B·A·ω·sin(ωt)
        const doc = build({
            latex: "-N\\frac{d\\Phi}{dt}",
            children: {
                N: "100",
                Phi: {
                    latex: "B\\cdot A\\cos\\left(\\omega t\\right)",
                    children: { B: "0.5", A: "0.02", omega: "60", t: "0.01" },
                },
            },
        });
        // the equation writes ω as \omega, so the card is named omega
        const results = evaluateAll(doc);
        expect(results.root.value).toBeCloseTo(100 * 0.5 * 0.02 * 60 * Math.sin(0.6), 6);
        // and it plots: sweeping t moves the EMF along its sine
        const at = (t) => evaluateSubtree(doc.nodes, "root", { t })["root"];
        expect(at(0)).toBeCloseTo(0, 6);
        expect(at(Math.PI / 120)).toBeCloseTo(60, 5);
    });

    test("dΦ/dt uses the t that Φ depends on, not another card named t", () => {
        // the root also has a card t of its own, which Φ doesn't read
        const doc = build({
            latex: "-N\\frac{df}{dt}",
            children: {
                N: "10",
                f: {
                    latex: "B\\cdot A\\cdot\\cos\\left(w\\cdot t\\right)",
                    children: { B: "2", A: "3", w: "4", t: "5" },
                },
                t: "20",
            },
        });
        const results = evaluateAll(doc);
        expect(results.root.value).toBeCloseTo(10 * 2 * 3 * 4 * Math.sin(20), 5);
        // and the root's own t, which changes nothing, is marked unused
        const rootT = doc.nodes.root.children.find((id) => id !== "f" && doc.nodes[id].variable === "t");
        expect(results[rootT].unused).toBe(true);
    });

    test("a derivative with nothing to say where it's taken explains itself", () => {
        expect(valueOf({ latex: "\\frac{d}{dq}\\left(q^2\\right)" }).error).toMatch(/card named q/);
    });

    test("calculus notation needs calculus mode", () => {
        setCalculusMode(false);
        expect(valueOf({ latex: "\\int_{0}^{1}x^2dx" }).error).toMatch(/calculus mode/);
        setCalculusMode(true);
    });
});

describe("exact derivatives of any order", () => {
    test("reads an order written as a letter", () => {
        expect(latexToMath("\\frac{\\partial^nf}{\\partial x^n}", { calculus: true }).replace(/\s+/g, " ").trim()).toBe(
            "calcDerivative((f), x, (n))"
        );
        expect(() => latexToMath("\\frac{d^nf}{dx^m}", { calculus: true })).toThrow(/don't match/);
    });

    test("high orders are exact", () => {
        const tenth = valueOf({ latex: "\\frac{d^{10}}{dx^{10}}\\sin\\left(x\\right)", children: { x: "1" } });
        expect(tenth.value).toBeCloseTo(-Math.sin(1), 12);
        const through = valueOf({
            latex: "\\frac{d^{7}f}{dx^{7}}",
            children: { f: { latex: "e^{2x}\\cdot x^3", children: { x: "0.5" } } },
        });
        // d^7/dx^7 x^3 e^{2x} = e^{2x}(128x^3 + 1344x^2 + 4032x + 3360)
        const x = 0.5;
        expect(through.value).toBeCloseTo(Math.exp(2 * x) * (128 * x ** 3 + 1344 * x ** 2 + 4032 * x + 3360), 6);
    });

    test("a Taylor series from a list of derivatives", () => {
        const doc = {
            trees: [{ id: "t", rootId: "root" }],
            nodes: {
                root: { id: "root", parent: null, variable: null, latex: "\\sum_{n=0}^{\\infty}c_nx^n", children: ["c", "x"] },
                c: {
                    id: "c",
                    parent: "root",
                    variable: "c",
                    latex: "\\frac{\\frac{\\partial^nf}{\\partial t^n}}{n!}",
                    list: { index: "n", from: 0, mode: "rule" },
                    children: ["f"],
                },
                f: { id: "f", parent: "c", variable: "f", latex: "e^t", children: ["t"] },
                t: { id: "t", parent: "f", variable: "t", latex: "0", children: [] },
                x: { id: "x", parent: "root", variable: "x", latex: "1", children: [] },
            },
        };
        expect(evaluateAll(doc).root.value).toBeCloseTo(Math.E, 10);
    });

    test("past the 4th order, what can't be done exactly says why", () => {
        const r = valueOf({
            latex: "\\frac{d^{5}f}{dx^{5}}",
            children: { f: { latex: "\\sum_{k=1}^{3}x^k", children: { x: "1" } } },
        });
        expect(r.error).toMatch(/Can't take the 5th derivative of that exactly: it has calculus inside it/);
        expect(valueOf({ latex: "\\frac{d^{2.5}}{dx^{2.5}}x", children: { x: "1" } }).error).toMatch(/whole number/);
    });

    test("dⁿf/dxⁿ(a) takes the derivative at x = a", () => {
        expect(latexToMath("\\frac{d^nf}{dx^n}\\left(a\\right)", { calculus: true }).replace(/\s+/g, " ").trim()).toBe(
            "calcDerivative((f), x, (n), (a))"
        );
        const at = (latex) =>
            valueOf({ latex, children: { f: { latex: "\\sin\\left(x\\right)", children: { x: "1" } }, a: "0.5" } }).value;
        expect(at("\\frac{d^3f}{dx^3}\\left(a\\right)")).toBeCloseTo(-Math.cos(0.5), 10);
        expect(at("\\frac{\\partial^0f}{\\partial x^0}\\left(a\\right)")).toBeCloseTo(Math.sin(0.5), 10);
        expect(at("\\frac{df}{dx}\\left(2a\\right)")).toBeCloseTo(Math.cos(1), 10);
    });

    test("something that doesn't change with x has derivative 0", () => {
        const flat = { f: "\\cos\\left(10\\right)" };
        expect(valueOf({ latex: "\\frac{d^2f}{dx^2}", children: flat }).value).toBe(0);
        expect(valueOf({ latex: "\\frac{d^0f}{dx^0}", children: flat }).value).toBeCloseTo(Math.cos(10), 10);
        expect(valueOf({ latex: "\\frac{df}{dx}\\left(3\\right)", children: flat }).value).toBe(0);
        // x itself with no card to say where: still asks
        expect(valueOf({ latex: "\\frac{d}{dx}x^2" }).error).toMatch(/needs a card named x/);
    });

    test("a Taylor series written as Σ c_n (x-a)^n with c_n = dⁿf/dxⁿ(a)/n!", () => {
        const nodes = {
            r: { id: "r", parent: null, variable: null, latex: "\\sum_{n=0}^{\\infty}c_n\\left(x-a\\right)^n", children: ["c", "x", "a"] },
            c: {
                id: "c", parent: "r", variable: "c", children: ["f"], links: [{ id: "a", variable: "a" }],
                latex: "\\frac{\\frac{\\partial^nf}{\\partial x^n}\\left(a\\right)}{n!}",
                list: { index: "n", from: 0, end: null, mode: "rule" },
            },
            f: { id: "f", parent: "c", variable: "f", latex: "\\cos\\left(10\\right)", children: [] },
            x: { id: "x", parent: "r", variable: "x", latex: "1", children: [] },
            a: { id: "a", parent: "r", variable: "a", latex: "100", children: [] },
        };
        const results = evaluateAll({ trees: [{ id: "t", rootId: "r" }], nodes });
        expect(results.r.value).toBeCloseTo(Math.cos(10), 10);
    });

    test("plotting a Taylor series reuses the coefficients, and stays right", () => {
        const nodes = {
            r: { id: "r", parent: null, variable: null, latex: "\\sum_{n=0}^{z}c_n\\left(x-a\\right)^n", children: ["x", "z", "a"], links: [{ id: "c", variable: "c" }] },
            x: { id: "x", parent: "r", variable: "x", latex: "4", children: [] },
            z: { id: "z", parent: "r", variable: "z", latex: "30", children: [] },
            a: { id: "a", parent: "r", variable: "a", latex: "1", children: [] },
            c: {
                id: "c", parent: null, variable: "c", children: ["f"], links: [{ id: "a", variable: "a" }],
                latex: "\\frac{\\frac{\\partial^nf}{\\partial x^n}\\left(a\\right)}{n!}",
                list: { index: "n", from: 0, end: 99, mode: "rule" },
            },
            f: { id: "f", parent: "c", variable: "f", latex: "\\cos\\left(x\\right)", children: [], links: [{ id: "x", variable: "x" }] },
        };
        [0, 2, 3].forEach((x) => expect(evaluateSubtree(nodes, "r", { x }).r).toBeCloseTo(Math.cos(x), 8));
        // a slider on a changes the coefficients
        expect(evaluateSubtree(nodes, "r", { x: 2, a: 1.5 }).r).toBeCloseTo(Math.cos(2), 8);
        const doc = { trees: [{ id: "t", rootId: "r" }], nodes };
        const plot = { targetId: "r", xId: "x", series: ["r"], extra: [], overrides: {}, view: null };
        const coarse = buildPlot(doc, plot, "T", [-2, 4], 600, 0);
        expect(coarse.coarse).toBe(true);
        expect(coarse.lines[0].xs.length).toBeLessThan(100);
        const full = buildPlot(doc, plot, "T", [-2, 4], 600);
        expect(full.coarse).toBe(false);
        expect(full.lines[0].xs.length).toBeGreaterThan(590);
    });
});
