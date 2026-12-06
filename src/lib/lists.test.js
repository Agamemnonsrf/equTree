import { evaluateAll, evaluateSubtree, friendlyError, setCalculusMode } from "./evaluate";
import { listItem, makeList, parseListText } from "./lists";

// { latex, list, children: { name: "latex" | { latex, list, children } } }
const build = (spec) => {
    const nodes = {};
    const make = (variable, def, parent) => {
        const id = variable || "root";
        const latex = typeof def === "string" ? def : def.latex || "";
        nodes[id] = { id, parent, variable, latex, children: [], ...(def.list ? { list: def.list } : {}), ...(def.formerIndex ? { formerIndex: def.formerIndex } : {}) };
        Object.entries((typeof def === "object" && def.children) || {}).forEach(([name, child]) => {
            nodes[id].children.push(make(name, child, id));
        });
        return id;
    };
    make(null, spec, null);
    return { trees: [{ id: "t", rootId: "root" }], nodes };
};
const resultsOf = (spec) => evaluateAll(build(spec));

beforeAll(() => setCalculusMode(true));
afterAll(() => setCalculusMode(false));

const squares = { latex: "i^2", list: { index: "i", mode: "rule" } };

describe("list cards", () => {
    test("a rule list works out whichever item is read", () => {
        const r = resultsOf({ latex: "x_3+x_{1000}", children: { x: squares } });
        expect(r.x.display).toBe("[1, 4, 9, …]");
        expect(r.x.list).toEqual({ rule: true, from: 1, end: null });
        expect(r.root.value).toBe(1000009);
        expect(r.root.ok).toBe(true);
    });

    test("Σ and ∏ run over a list's items", () => {
        expect(resultsOf({ latex: "\\sum_{i=1}^{100}x_i", children: { x: squares } }).root.value).toBe(338350);
        const values = { list: { index: "k", from: 1, mode: "values", text: "1, 2 3\n4" } };
        expect(resultsOf({ latex: "\\prod_{k=1}^{4}y_k", children: { y: values } }).root.value).toBe(24);
    });

    test("any letter can be the Σ's index, and x_{i+1} reads the next item", () => {
        const r = resultsOf({ latex: "\\sum_{n=1}^{99}\\left(x_{n+1}-x_n\\right)", children: { x: squares } });
        expect(r.root.value).toBe(9999);
    });

    test("a rule list starts where it's set to, and can end", () => {
        const x = { latex: "2i", list: { index: "i", from: -1, mode: "rule" } };
        expect(resultsOf({ latex: "\\sum_{i=-1}^{9}x_i", children: { x } }).root.value).toBe(88);
        const finite = { latex: "i^2", list: { index: "i", from: 1, end: 100, mode: "rule" } };
        const r = resultsOf({ latex: "\\sum_{i=1}^{101}x_i", children: { x: finite } });
        expect(r.x.display).toBe("[1, 4, 9, …, 10000]");
        expect(r.x.list).toEqual({ rule: true, from: 1, end: 100 });
        expect(r.root.error).toBe("x has no item 101: it runs for i = 1 … 100");
        const short = { latex: "i", list: { index: "i", from: 0, end: 3, mode: "rule" } };
        expect(resultsOf({ latex: "x_0", children: { x: short } }).x.display).toBe("[0, 1, 2, 3]");
        const backwards = { latex: "i", list: { index: "i", from: 5, end: 3, mode: "rule" } };
        expect(resultsOf({ latex: "x_5", children: { x: backwards } }).x.error).toMatch(/ends before it starts/);
    });

    test("Σ to ∞ runs over an endless list", () => {
        const x = { latex: "\\frac{1}{i^2}", list: { index: "i", mode: "rule" } };
        const r = resultsOf({ latex: "\\sum_{i=1}^{\\infty}x_i", children: { x } });
        expect(r.root.value).toBeCloseTo(Math.PI ** 2 / 6, 6);
        expect(r.x.list).toEqual({ rule: true, from: 1, end: null });
    });

    test("a values list can start at 0", () => {
        const x = { list: { index: "i", from: 0, mode: "values", text: "5 6 7" } };
        const r = resultsOf({ latex: "\\sum_{i=0}^{2}x_i", children: { x } });
        expect(r.root.value).toBe(18);
        expect(r.x.list).toEqual({ from: 0, count: 3 });
    });

    test("an item the rule can't work out is an error where it's read", () => {
        const x = {
            latex: "2y_i",
            list: { index: "i", mode: "rule" },
            children: { y: { list: { from: 1, mode: "values", text: "1 2" } } },
        };
        const r = resultsOf({ latex: "x_1+x_2", children: { x } });
        expect(r.x.display).toBe("[2, 4, ?, …]");
        expect(r.root.value).toBe(6);
        expect(resultsOf({ latex: "x_3", children: { x } }).root.error).toMatch(/y has no item 3/);
    });

    test("a rule can read another list item by item", () => {
        const y = {
            latex: "x_i+1",
            list: { index: "i", mode: "rule" },
            children: { x: squares },
        };
        const r = resultsOf({ latex: "y_{100}", children: { y } });
        expect(r.root.value).toBe(10001);
        expect(r.y.ok).toBe(true);
    });

    test("Σ x over a whole list says to write x_n", () => {
        const r = resultsOf({ latex: "\\sum_{n=1}^{10}x", children: { x: squares } });
        expect(r.root.error).toBe("x is a list: write x_n to use its items one by one");
    });

    test("a whole list where one number is meant says how to read an item", () => {
        const y = {
            latex: "a+a^4+z",
            list: { index: "z", mode: "rule" },
            children: { a: { latex: "2", list: { index: "i", mode: "rule" } } },
        };
        expect(resultsOf({ latex: "y_1", children: { y } }).y.error).toBe("a is a list: write a_z for its item z");
        const plain = resultsOf({ latex: "a^4", children: { a: squares } });
        expect(plain.root.error).toMatch(/^a is a list: write a_1/);
    });

    test("a term that isn't real names the item that isn't", () => {
        const y = { latex: "z-a", list: { index: "z", from: 0, end: 10, mode: "rule" }, children: { a: "i" } };
        expect(resultsOf({ latex: "\\sum_{n=2}^{3}y_n", children: { y } }).root.error).toBe("y_2 = 2 - i isn't a real number");
        expect(resultsOf({ latex: "\\sum_{n=1}^{3}\\left(n+a\\right)", children: { a: "i" } }).root.error).toBe(
            "a = i isn't a real number"
        );
        expect(resultsOf({ latex: "\\sum_{n=1}^{3}\\sqrt{-n}" }).root.error).toBe(
            "For n = 1 it comes to i, which isn't a real number"
        );
    });

    test("a former list's letter is needed instead of being √-1", () => {
        const r = resultsOf({ latex: "a", children: { a: { latex: "i^2+10", formerIndex: "i" } } });
        expect(r.a.missing).toEqual(["i"]);
        const fed = resultsOf({ latex: "a", children: { a: { latex: "i^2+10", formerIndex: "i", children: { i: "3" } } } });
        expect(fed.a.value).toBe(19);
    });

    test("going past the end says where the list runs", () => {
        const x = { list: { index: "i", from: 1, mode: "values", text: "1 2 3" } };
        const r = resultsOf({ latex: "\\sum_{i=1}^{4}x_i", children: { x } });
        expect(r.root.error).toMatch(/no item 4: it runs from 1 to 3/);
    });

    test("a missing x read as x_i remembers the Σ's range", () => {
        const r = resultsOf({ latex: "\\sum_{i=1}^{100}x_i" });
        expect(r.root.missing).toEqual(["x"]);
        expect(r.root.listHints.x.index).toBe("i");
    });

    test("a card named x_3 still wins over item 3 of a list", () => {
        const r = resultsOf({ latex: "x_3", children: { x_3: "7", x: squares } });
        expect(r.root.value).toBe(7);
    });

    test("bad values are reported", () => {
        const values = { list: { index: "i", from: 1, mode: "values", text: "1, 2+" } };
        expect(resultsOf({ latex: "x_1", children: { x: values } }).x.error).toMatch(/"2\+" isn't a number/);
    });

    test("typed values can be expressions and read other cards", () => {
        const x = {
            list: { index: "i", from: 1, mode: "values", text: "1, a, b_2, 2a+1" },
            children: { a: "5", b: { list: { from: 1, mode: "values", text: "7 8" } } },
        };
        const r = resultsOf({ latex: "x_4", children: { x } });
        expect(r.x.display).toBe("[1, 5, 8, 11]");
        expect(r.x.ok).toBe(true);
        expect(r.root.value).toBe(11);
        const missing = resultsOf({ latex: "x_1", children: { x: { list: { mode: "values", text: "c" } } } });
        expect(missing.x.missing).toEqual(["c"]);
        const whole = resultsOf({ latex: "x_1", children: { x: { list: { mode: "values", text: "b" }, children: { b: squares } } } });
        expect(whole.x.error).toMatch(/^b is a list/);
    });

    test("evaluateSubtree computes lists too, for plots", () => {
        const state = build({ latex: "\\sum_{i=1}^{n}x_i", children: { x: squares, n: "3" } });
        expect(evaluateSubtree(state.nodes, "root").root).toBe(14);
        expect(evaluateSubtree(state.nodes, "root", { n: 4 }).root).toBe(30);
    });
});

describe("list helpers", () => {
    test("mathjs's type errors read as one plain line", () => {
        expect(
            friendlyError("Unexpected type of argument in function pow (expected: number or Complex, actual: any, index: 0)")
        ).toBe("Can't use ^ on that value");
        expect(friendlyError("For A^b, A must be 2 dimensional (A has 1 dimensions)")).toMatch(/one of them is a list/);
        expect(friendlyError("Needs x")).toBe("Needs x");
    });

    test("parseListText splits on commas, spaces and new lines", () => {
        expect(parseListText("1,2  3;4\n5\t6").values).toEqual([1, 2, 3, 4, 5, 6]);
    });
    test("listItem counts from the list's start", () => {
        expect(listItem(makeList([5, 6, 7], 0), 2)).toBe(7);
        expect(() => listItem(5, 1, "x")).toThrow(/isn't a list/);
    });
});
