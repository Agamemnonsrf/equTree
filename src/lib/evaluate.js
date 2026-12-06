import { create, all } from "mathjs";
import { latexToMath } from "./latex";
import { inputsOf } from "./tree";
import { derivative, integrate, limit, product, sum } from "./calculus";
import { formatList, isList, listFrom, listItem, makeList, normalizeList, previewRule, RuleList, splitListText } from "./lists";

const math = create(all);

// Symbols that resolve on their own unless a child card defines them.
const CONSTANTS = new Set(["pi", "e", "i", "Infinity"]);

const parseCache = new Map();

// In handwritten math "x(y+1)" means x times (y+1), but mathjs reads it as a
// call to a function named x. Rewrite calls to anything that isn't a real
// function into multiplications.
const toImplicitMultiplication = (root) =>
    root.transform((node) => {
        if (
            !node.isFunctionNode ||
            !node.fn.isSymbolNode ||
            typeof math[node.fn.name] === "function"
        ) {
            return node;
        }
        if (node.args.length !== 1) {
            throw new Error(`${node.fn.name} is not a function`);
        }
        return new math.OperatorNode(
            "*",
            "multiply",
            [
                node.fn,
                new math.ParenthesisNode(
                    toImplicitMultiplication(node.args[0])
                ),
            ],
            true
        );
    });

// Floating point can't store π exactly, so sin(π) comes out as 1.2e-16 instead of
// 0, and 0.1 + 0.2 - 0.3 as 5.6e-17. Like a calculator, results of trig
// functions and of sums that cancel out are snapped to 0 when they're only that
// kind of rounding noise. Genuinely tiny numbers (6.6·10^-34) are left alone,
// since they don't come from either.
const NOISE = 1e-12;
const TRIG = new Set(["sin", "cos", "tan", "cot"]);
const isNumber = (v) => typeof v === "number";
const cancelled = (result, a, b) =>
    isNumber(result) &&
    isNumber(a) &&
    isNumber(b) &&
    Math.abs(result) < NOISE * Math.max(Math.abs(a), Math.abs(b))
        ? 0
        : result;
math.import({
    snapNoise: (value) => (isNumber(value) && Math.abs(value) < NOISE ? 0 : value),
    cancelAdd: (a, b) => cancelled(math.add(a, b), a, b),
    cancelSubtract: (a, b) => cancelled(math.subtract(a, b), a, b),
});

const cleanRounding = (root) =>
    root.transform((node) => {
        if (node.isOperatorNode && node.args.length === 2 && (node.fn === "add" || node.fn === "subtract")) {
            const name = node.fn === "add" ? "cancelAdd" : "cancelSubtract";
            return new math.FunctionNode(new math.SymbolNode(name), node.args.map(cleanRounding));
        }
        if (node.isFunctionNode && node.fn.isSymbolNode && TRIG.has(node.fn.name)) {
            return new math.FunctionNode(new math.SymbolNode("snapNoise"), [
                new math.FunctionNode(node.fn, node.args.map(cleanRounding)),
            ]);
        }
        return node;
    });

// ---------- Calculus mode ----------
//
// With calculus mode on, equations can use derivatives, integrals, sums,
// products and limits (see latex.js for the notation, calculus.js for the
// numerics). Their variable is found through the tree: if what's
// differentiated (or integrated...) depends on a card of that name, that card
// is pinned to each value tried and everything in between is worked out
// again (so dΦ/dt works when Φ's card depends on t); otherwise it's a local
// variable, like x in ∫ x² dx.

let calculusMode = false;

// Calculus notation is only read in calculus mode, like a setting of the
// parser; the app sets it before evaluating.
export const setCalculusMode = (on) => {
    calculusMode = Boolean(on);
};

const CONTEXT = "equtreeCalculus";
const CALCULUS_FUNCTIONS = new Set([
    "calcDerivative",
    "calcIntegral",
    "calcSum",
    "calcProduct",
    "calcLimit",
]);

const freeSymbols = new WeakMap();
const symbolsOf = (body) => {
    if (!freeSymbols.has(body)) freeSymbols.set(body, new Set(collectSymbols(body).symbols));
    return freeSymbols.get(body);
};

// The cards named `name` that `body` (in `cardId`'s equation) depends on,
// nearest first. Only what the body reads counts: in -N dΦ/dt, a card t
// beside Φ that Φ doesn't use isn't the t that Φ changes with.
const findCards = (nodes, cardId, name, body) => {
    const symbols = symbolsOf(body);
    const found = [];
    const seen = new Set([cardId]);
    const queue = [];
    const visit = (input) => {
        if (seen.has(input.id)) return;
        seen.add(input.id);
        if (input.variable === name) found.push(input.id);
        queue.push(input.id);
    };
    inputsOf(nodes, nodes[cardId])
        .filter((input) => symbols.has(input.variable))
        .forEach(visit);
    while (queue.length) inputsOf(nodes, nodes[queue.shift()]).forEach(visit);
    return found;
};

// Lets calculus inside a card's equation vary a variable: `bind(name, body)`
// gives a function from a value to a scope where `name` has that value, and
// `pointOf(name, body)` is the value it has now (where a derivative is taken).
// Every card of that name the body depends on is pinned: t is t throughout.
const withCalculus = (scope, nodes, cardId, overrides) => {
    if (!calculusMode) return scope;
    scope[CONTEXT] = {
        bind(name, body) {
            const cards = findCards(nodes, cardId, name, body);
            if (!cards.length) {
                const local = withCalculus({ ...scope }, nodes, cardId, overrides);
                return (value) => {
                    local[name] = value;
                    return local;
                };
            }
            const byName = inputsByName(inputsOf(nodes, nodes[cardId]));
            return (value) => {
                const pins = { ...overrides };
                cards.forEach((id) => {
                    pins[id] = value;
                });
                const varied = { ...scope, [name]: value };
                Object.keys(scope).forEach((key) => {
                    const inputId = byName.get(key);
                    if (inputId) varied[key] = evaluateSubtree(nodes, inputId, pins)[inputId];
                });
                return withCalculus(varied, nodes, cardId, pins);
            };
        },
        pointOf(name, body) {
            const [pinned] = findCards(nodes, cardId, name, body);
            if (pinned) {
                return pinned in overrides ? overrides[pinned] : evaluateSubtree(nodes, pinned, overrides)[pinned];
            }
            if (name in scope) return scope[name];
            throw new Error(`d/d${name} needs a card named ${name} to say where to take it`);
        },
    };
    return scope;
};

const compiledNodes = new WeakMap();
const run = (node, scope) => {
    let compiled = compiledNodes.get(node);
    if (!compiled) {
        compiled = node.compile();
        compiledNodes.set(node, compiled);
    }
    return compiled.evaluate(scope);
};
const contextOf = (scope) => {
    const context = scope.get(CONTEXT);
    if (!context) throw new Error("Turn on calculus mode to use calculus");
    return context;
};
const realOf = (value, what) => {
    const number = toReal(value);
    if (number === null) throw new Error(`${what} isn't a real number`);
    return number;
};
// A term of Σ, ∏ or ∫ that isn't a real number, explained by the part of it
// that isn't: "y_2 = 2 - i isn't a real number" rather than "Term 2 ...".
const realTerm = (value, body, bound, variable, k) => {
    const number = toReal(value);
    if (number !== null) return number;
    const valueOf = (name) => (bound && typeof bound.get === "function" ? bound.get(name) : bound && bound[name]);
    const complex = (v) => v !== undefined && !isList(v) && toReal(v) === null;
    for (const node of body.filter((n) => n.isFunctionNode && n.fn.isSymbolNode && n.fn.name === "listItem")) {
        let item;
        let index;
        try {
            item = run(node, bound);
            index = run(node.args[1], bound);
        } catch (err) {
            continue;
        }
        if (complex(item)) throw new Error(`${node.args[0].name}_${formatValue(index)} = ${formatValue(item)} isn't a real number`);
    }
    for (const name of bareSymbols(body)) {
        if (name === variable) continue;
        const v = valueOf(name);
        if (complex(v)) throw new Error(`${name} = ${formatValue(v)} isn't a real number`);
    }
    throw new Error(`For ${variable} = ${formatValue(k)} it comes to ${formatValue(value)}, which isn't a real number`);
};
const limitOf = (value) => (value === Infinity || value === -Infinity ? value : realOf(value, "A limit"));

// The calculus functions get their arguments unevaluated (rawArgs), so the
// body can be evaluated again for every value its variable takes.
const calcDerivative = ([body, variable, order], _, scope) => {
    const context = contextOf(scope);
    const at = realOf(context.pointOf(variable.name, body), variable.name);
    const bind = context.bind(variable.name, body);
    const f = (x) => realOf(run(body, bind(x)), "The function");
    return derivative(f, at, order ? realOf(run(order, scope), "The order") : 1);
};
const calcIntegral = ([body, variable, from, to], _, scope) => {
    const bind = contextOf(scope).bind(variable.name, body);
    const f = (x) => {
        const bound = bind(x);
        return realTerm(run(body, bound), body, bound, variable.name, x);
    };
    return integrate(f, limitOf(run(from, scope)), limitOf(run(to, scope)));
};
// A whole list where one number is wanted (Σ x instead of Σ x_n) gets an
// error that says how to read its items.
const notAList = (value, body, scope, variable) => {
    if (!isList(value)) return value;
    const symbol = body.filter((n) => n.isSymbolNode && isList(scope.get(n.name)))[0];
    const name = symbol ? symbol.name : "That";
    const error = new Error(`${name} is a list: write ${name}_${variable} to use its items one by one`);
    error.aboutLists = true;
    throw error;
};
const calcSeries = (combine) => ([body, variable, from, to], _, scope) => {
    const bind = contextOf(scope).bind(variable.name, body);
    const f = (n) => {
        const bound = bind(n);
        return realTerm(notAList(run(body, bound), body, scope, variable.name), body, bound, variable.name, n);
    };
    return combine(f, limitOf(run(from, scope)), limitOf(run(to, scope)));
};
const calcLimit = ([body, variable, to], _, scope) => {
    const bind = contextOf(scope).bind(variable.name, body);
    const f = (x) => {
        const value = run(body, bind(x));
        return value === Infinity || value === -Infinity ? value : toReal(value) ?? NaN;
    };
    return limit(f, limitOf(run(to, scope)));
};
const calcSum = calcSeries(sum);
const calcProduct = calcSeries(product);
[calcDerivative, calcIntegral, calcSum, calcProduct, calcLimit].forEach((fn) => {
    fn.rawArgs = true;
});
math.import({ calcDerivative, calcIntegral, calcSum, calcProduct, calcLimit, listItem });

// ---------- Lists ----------
//
// x_i reads item i of a list card x (see lists.js) when i is the variable of
// an enclosing Σ, ∏ (or other calculus), or the index of the list card whose
// rule this is. x_{i+1} (parsed as x[i+1]) always reads an item. Both become
// listItem(x, i, "x"). Numeric subscripts like x_3 are left as they are:
// they read a card named x_3 if there is one, or else item 3 of a list x.
//
// While at it, notes how each list the equation reads is indexed (`hints`),
// so a card made for a missing x can be a list over the Σ's range.
const SUBSCRIPTED = /^([a-zA-Z][a-zA-Z0-9]*)_([a-zA-Z][a-zA-Z0-9]*)$/;
const NUMBERED = /^([a-zA-Z][a-zA-Z0-9]*)_([0-9]+)$/;

const wholeConstant = (node) => {
    if (!node || node.filter((n) => n.isSymbolNode).length > 0) return undefined;
    try {
        const value = node.evaluate();
        return Number.isInteger(value) ? value : undefined;
    } catch (err) {
        return undefined;
    }
};

const indexLists = (root, ownIndex) => {
    const hints = {};
    const hint = (base, index, range) => {
        if (!hints[base]) hints[base] = { index, ...(range || {}) };
    };
    const item = (base, index) =>
        new math.FunctionNode(new math.SymbolNode("listItem"), [
            new math.SymbolNode(base),
            index,
            new math.ConstantNode(base),
        ]);
    const walk = (node, locals) => {
        if (node.isFunctionNode && node.fn.isSymbolNode && CALCULUS_FUNCTIONS.has(node.fn.name)) {
            const [body, variable, ...rest] = node.args;
            const series = node.fn.name === "calcSum" || node.fn.name === "calcProduct";
            const range = series ? { from: wholeConstant(rest[0]), to: wholeConstant(rest[1]) } : null;
            const inner = new Map(locals).set(variable.name, range);
            return new math.FunctionNode(node.fn, [
                walk(body, inner),
                variable,
                ...rest.map((arg) => walk(arg, locals)),
            ]);
        }
        if (node.isSymbolNode) {
            const match = SUBSCRIPTED.exec(node.name);
            if (match && locals.has(match[2])) {
                hint(match[1], match[2], locals.get(match[2]));
                return item(match[1], new math.SymbolNode(match[2]));
            }
            return node;
        }
        if (node.isAccessorNode && node.object.isSymbolNode && node.index.dimensions.length === 1) {
            hint(node.object.name, null, null);
            return item(node.object.name, walk(node.index.dimensions[0], locals));
        }
        return node.map((child, path) => (node.isFunctionNode && path === "fn" ? child : walk(child, locals)));
    };
    const locals = new Map(ownIndex ? [[ownIndex, null]] : []);
    return { node: walk(root, locals), hints };
};

// The card an equation's variable `name` comes from: { id } for a card of
// that name, or { id, item } for x_3 read from a list x.
const lookup = (byName, name) => {
    if (byName.has(name)) return { id: byName.get(name) };
    const match = NUMBERED.exec(name);
    if (match && byName.has(match[1])) {
        return { id: byName.get(match[1]), base: match[1], item: Number(match[2]) };
    }
    return null;
};
const inputValue = (found, value) =>
    found.item === undefined ? value : listItem(value, found.item, found.base);

// What a card's equation is parsed as: a rule list's index is a local.
const listOf = (node) => (node.list ? normalizeList(node.list) : null);
const parseCard = (node) => {
    const list = listOf(node);
    if (list && list.mode === "values") return parseValues(list.text);
    return parseEquation(node.latex, list ? list.index : null);
};

// The items of a values list, each a number or an expression (a_2, 2pi).
const valuesCache = new Map();
const parseValues = (text) => {
    const key = text || "";
    if (valuesCache.has(key)) return valuesCache.get(key);
    const tokens = splitListText(text);
    let parsed;
    if (tokens.length === 0) {
        parsed = { empty: true, symbols: [], bound: [], listHints: {} };
    } else {
        const symbols = new Set();
        const bare = new Set();
        const items = [];
        let error = null;
        for (const token of tokens) {
            const number = Number(token);
            if (Number.isFinite(number)) {
                items.push({ number });
                continue;
            }
            try {
                const { node } = indexLists(toImplicitMultiplication(math.parse(token)), null);
                if (node.filter((n) => n.isAssignmentNode || n.isFunctionAssignmentNode).length > 0) throw new Error();
                collectSymbols(node).symbols.forEach((name) => symbols.add(name));
                bareSymbols(node).forEach((name) => bare.add(name));
                items.push({ compiled: cleanRounding(node).compile() });
            } catch (err) {
                error = `"${token}" isn't a number`;
                break;
            }
        }
        parsed = error
            ? { error, symbols: [], bound: [], listHints: {} }
            : { items, symbols: [...symbols], bare: [...bare], bound: [], listHints: {} };
    }
    if (valuesCache.size > 200) valuesCache.clear();
    valuesCache.set(key, parsed);
    return parsed;
};

// The variables an equation uses as they are, not as x_i (listItem(x, i)).
const bareSymbols = (root) => {
    const bare = new Set();
    root.traverse((node, path, parent) => {
        if (!node.isSymbolNode || path === "fn") return;
        if (parent && parent.isFunctionNode && parent.fn.name === "listItem" && path === "args[0]") return;
        bare.add(node.name);
    });
    return [...bare];
};

// When an equation fails because it used a whole list where one number was
// meant (a^4 for a list a), says so instead of mathjs's matrix errors.
const bareListError = (parsed, scope, ownIndex, err) => {
    if (err && err.aboutLists) return err;
    const name = (parsed.bare || []).find((n) => isList(scope[n]));
    if (!name) return null;
    return new Error(
        ownIndex
            ? `${name} is a list: write ${name}_${ownIndex} for its item ${ownIndex}`
            : `${name} is a list: write ${name}_1, or ${name}_n inside a Σ, to use its items`
    );
};

// A rule list: its equation, evaluated for an index when that item is read.
// The first item it can work out is tried now, so a rule that can't work at
// all (like 1/0) shows its error on the card.
const computeList = (node, parsed, scope) => {
    const list = listOf(node);
    const problem = list.end !== null && list.end < list.from ? "The list ends before it starts" : null;
    if (problem) throw new Error(problem);
    const rule = new RuleList((k) => {
        scope[list.index] = k;
        let value;
        try {
            value = parsed.compiled.evaluate(scope);
        } catch (err) {
            throw bareListError(parsed, scope, list.index, err) || err;
        }
        if (!isUsableValue(value) || isList(value)) {
            throw bareListError(parsed, scope, list.index) || new Error(`${node.variable || "Item"}_${k} isn't a number`);
        }
        return value;
    }, { from: list.from, end: list.end, name: node.variable || "The list", index: list.index });
    let firstError = null;
    for (let k = list.from; k <= Math.min(list.from + 2, list.end === null ? Infinity : list.end); k++) {
        try {
            rule.item(k);
            return rule;
        } catch (err) {
            firstError = firstError || err;
        }
    }
    throw firstError;
};
const computeValues = (node, parsed, scope) => {
    const list = listOf(node);
    const values = parsed.items.map((item, k) => {
        if (item.compiled === undefined) return item.number;
        let value;
        try {
            value = item.compiled.evaluate(scope);
        } catch (err) {
            throw bareListError(parsed, scope, null, err) || err;
        }
        if (!isUsableValue(value) || isList(value)) {
            throw bareListError(parsed, scope) || new Error(`${node.variable || "Item"}_${list.from + k} isn't a number`);
        }
        return value;
    });
    return makeList(values, list.from);
};
const computeCard = (node, parsed, scope) => {
    if (parsed.items) return computeValues(node, parsed, scope);
    if (listOf(node)) return computeList(node, parsed, scope);
    try {
        return parsed.compiled.evaluate(scope);
    } catch (err) {
        throw bareListError(parsed, scope, null, err) || err;
    }
};

const displayOf = (value) =>
    value instanceof RuleList
        ? previewRule(value, formatValue)
        : isList(value)
        ? formatList(value, formatValue)
        : formatValue(value);
// A rule list's later items can change without its preview changing, so it
// never counts as the same result as before.
let ruleSerial = 0;
const listInfo = (value) => {
    if (value instanceof RuleList) {
        return { list: { rule: true, from: value.from, end: value.end }, listSig: `rule${++ruleSerial}` };
    }
    if (isList(value)) {
        return { list: { from: listFrom(value), count: value.length }, listSig: value.map(formatValue).join(",") };
    }
    return {};
};

// The variables an equation needs (`symbols`) and those its calculus varies
// directly (`bound`): x in ∫ x² dx is bound there, so it isn't a missing
// input, though a card x would be used. t in -N dΦ/dt reads no card t.
const collectSymbols = (root, ownIndex = null) => {
    const symbols = [];
    const bound = [];
    const add = (list, name) => !list.includes(name) && list.push(name);
    const walk = (node, locals) => {
        if (node.isFunctionNode && node.fn.isSymbolNode && CALCULUS_FUNCTIONS.has(node.fn.name)) {
            const [body, variable, ...rest] = node.args;
            walk(body, new Set([...locals, variable.name]));
            rest.forEach((arg) => walk(arg, locals));
            return;
        }
        if (node.isSymbolNode) {
            add(locals.has(node.name) ? bound : symbols, node.name);
            return;
        }
        node.forEach((child, path) => {
            if (!(node.isFunctionNode && path === "fn")) walk(child, locals);
        });
    };
    walk(root, new Set(ownIndex ? [ownIndex] : []));
    return { symbols, bound };
};

export const parseEquation = (latex, ownIndex = null) => {
    const key = `${calculusMode ? "∂" : ""}${ownIndex ? `[${ownIndex}]` : ""}${latex || ""}`;
    if (parseCache.has(key)) return parseCache.get(key);

    let parsed;
    if (!latex || latex.trim() === "") {
        parsed = { empty: true, symbols: [], bound: [], listHints: {} };
    } else {
        try {
            const expression = latexToMath(latex, { calculus: calculusMode });
            const indexed = indexLists(toImplicitMultiplication(math.parse(expression)), ownIndex);
            const node = indexed.node;
            if (
                node.filter(
                    (n) => n.isAssignmentNode || n.isFunctionAssignmentNode
                ).length > 0
            ) {
                throw new Error(
                    "Leave out the '=': the card's name is the variable"
                );
            }
            const { symbols, bound } = collectSymbols(node, ownIndex);
            parsed = {
                expression,
                symbols,
                bound,
                listHints: indexed.hints,
                bare: bareSymbols(node),
                compiled: cleanRounding(node).compile(),
            };
        } catch (err) {
            parsed = { error: cleanError(err.message), symbols: [], bound: [], listHints: {} };
        }
    }

    if (parseCache.size > 500) parseCache.clear();
    parseCache.set(key, parsed);
    return parsed;
};

// mathjs's own messages ("Unexpected type of argument in function pow
// (expected: number or Complex or ...") are about its internals; these say
// the same in a line.
const FUNCTION_NAMES = { pow: "^", add: "+", subtract: "−", multiply: "×", divide: "÷", unaryMinus: "−" };
export const friendlyError = (message) => {
    const typed = /Unexpected type of argument in function (\w+)/.exec(message);
    if (typed) {
        const fn = typed[1];
        return FUNCTION_NAMES[fn] ? `Can't use ${FUNCTION_NAMES[fn]} on that value` : `${fn} can't take that value`;
    }
    if (/Too (many|few) arguments in function (\w+)/.test(message)) {
        return `${/function (\w+)/.exec(message)[1]} got the wrong number of values`;
    }
    if (/Dimension mismatch|dimensional|dimensions/i.test(message)) return "Those don't fit together: one of them is a list";
    if (/Undefined function (\w+)/.test(message)) return `There's no function called ${/function (\w+)/.exec(message)[1]}`;
    return message;
};

const cleanError = (message) => {
    if (/Unexpected end of expression/.test(message)) return "Incomplete";
    if (/Syntax error|Unexpected|Value expected|Parenthesis/.test(message)) {
        return "Invalid expression";
    }
    return message;
};

// Results are written out in full (2000000, 0.0000021) instead of as 2e+6 or
// 2.1e-6; cards widen to fit them. Only numbers past about 21 zeros, which
// would make a card absurdly wide, fall back to exponent notation.
export const formatValue = (value) =>
    math.format(value, { precision: 10, lowerExp: -21, upperExp: 22 });

const isUsableValue = (value) =>
    value !== undefined &&
    value !== null &&
    typeof value !== "function" &&
    !(typeof value === "number" && Number.isNaN(value));

// Maps each variable name to the first input that provides it.
const inputsByName = (inputs) => {
    const byName = new Map();
    inputs.forEach((input) => {
        if (!byName.has(input.variable)) byName.set(input.variable, input.id);
    });
    return byName;
};

/**
 * Evaluates every card on a canvas.
 *
 * Returns { [nodeId]: {
 *   value, display, error, kind, missing, unused, duplicate, strayLinks,
 *   ok, subtreeOk
 * } }
 * where `kind` is one of "empty", "parse", "missing", "child", "eval".
 * `unused`/`duplicate` describe a card as its parent's child; `strayLinks`
 * lists the linked cards this card's equation doesn't (or can't) use.
 */
export const evaluateAll = (state) => {
    const { nodes } = state;
    const results = {};
    const inProgress = new Set();
    const resultOf = (id) =>
        (results[id] = results[id] || { unused: false, duplicate: false });

    const evaluateNode = (id) => {
        const result = resultOf(id);
        if (result.evaluated) return result;
        // links are checked for cycles when made; this guards old saves
        if (inProgress.has(id)) return { kind: "eval", error: "Circular reference" };
        inProgress.add(id);

        const node = nodes[id];
        const inputs = inputsOf(nodes, node);
        const byName = inputsByName(inputs);
        const list = listOf(node);
        const valuesMode = list && list.mode === "values";
        const parsed = parseCard(node);
        // a variable is used if the equation reads it (x_3 reads a list x),
        // or calculus varies it
        const used = new Set([...parsed.symbols, ...(parsed.bound || [])]);
        parsed.symbols.forEach((name) => {
            const found = !byName.has(name) && lookup(byName, name);
            if (found) used.add(found.base);
        });
        const readable = !parsed.empty && !parsed.error;
        const strayLinks = [];

        inputs.forEach((input) => {
            const duplicate = byName.get(input.variable) !== input.id;
            const unused = readable && !used.has(input.variable);
            if (input.owned) {
                Object.assign(resultOf(input.id), { duplicate, unused });
            } else if (duplicate || unused) {
                strayLinks.push(input.id);
            }
            evaluateNode(input.id);
        });

        const finish = (fields) => {
            Object.assign(result, { missing: [], strayLinks }, fields, { evaluated: true });
            inProgress.delete(id);
            return result;
        };

        if (parsed.empty) {
            return finish({ kind: "empty", error: valuesMode ? "Type or paste the values" : "Type an equation" });
        }
        if (parsed.error) {
            return finish({ kind: "parse", error: parsed.error });
        }

        const missing = parsed.symbols.filter(
            (name) => !lookup(byName, name) && (!CONSTANTS.has(name) || name === node.formerIndex)
        );
        if (missing.length > 0) {
            // a missing x read as x_i can be made a list card
            const listHints = {};
            missing.forEach((name) => {
                const hint = parsed.listHints[name];
                if (!hint) return;
                listHints[name] = hint;
            });
            return finish({
                kind: "missing",
                missing,
                listHints,
                error: `Needs ${missing.join(", ")}`,
            });
        }

        const scope = {};
        for (const name of parsed.symbols) {
            const found = lookup(byName, name);
            if (!found) continue;
            const inputResult = evaluateNode(found.id);
            if (inputResult.error !== undefined) {
                return finish({ kind: "child", error: `Waiting on ${found.base || name}` });
            }
            try {
                scope[name] = inputValue(found, inputResult.value);
            } catch (err) {
                return finish({ kind: "eval", error: friendlyError(err.message) });
            }
        }

        withCalculus(scope, nodes, id, {});
        try {
            const value = computeCard(node, parsed, scope);
            if (!isUsableValue(value)) {
                return finish({ kind: "eval", error: "Not a number" });
            }
            return finish({ value, display: displayOf(value), ...listInfo(value) });
        } catch (err) {
            return finish({ kind: "eval", error: friendlyError(err.message) });
        }
    };

    state.trees.forEach((tree) => evaluateNode(tree.rootId));
    Object.keys(nodes).forEach((id) => evaluateNode(id));

    // A card may be evaluated (through a link) before its own parent flags
    // it as unused, so the verdicts are worked out once everything is in.
    Object.keys(nodes).forEach((id) => {
        const r = results[id];
        r.ok = r.error === undefined && !r.unused && !r.duplicate && r.strayLinks.length === 0;
    });
    const subtreeOk = (id) => {
        const r = results[id];
        if (r.subtreeOk === undefined) {
            r.subtreeOk = r.ok && nodes[id].children.every(subtreeOk);
        }
        return r.subtreeOk;
    };
    Object.keys(nodes).forEach(subtreeOk);
    return results;
};

// A plain number for plotting, or null when the value has no place on a
// real axis (complex results, infinities, matrices...).
export const toReal = (value) => {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value && value.isComplex) {
        return Math.abs(value.im) < 1e-9 && Number.isFinite(value.re)
            ? value.re
            : null;
    }
    if (value && (value.isBigNumber || value.isFraction)) {
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }
    return null;
};

/**
 * Evaluates the cards `rootId` depends on, with the cards in `overrides`
 * pinned to fixed values instead of their own equations. Used to sweep a
 * variable when plotting. Returns { [nodeId]: value } for every card it
 * could solve.
 */
export const evaluateSubtree = (nodes, rootId, overrides = {}) => {
    const values = {};

    const visit = (id) => {
        if (id in values) return values[id];
        if (id in overrides) return (values[id] = overrides[id]);
        values[id] = undefined;

        const node = nodes[id];
        const parsed = parseCard(node);
        if (parsed.empty || parsed.error) return undefined;

        const byName = inputsByName(inputsOf(nodes, node));
        const scope = {};
        for (const name of parsed.symbols) {
            const found = lookup(byName, name);
            if (!found) {
                if (CONSTANTS.has(name) && name !== node.formerIndex) continue;
                return undefined;
            }
            const value = visit(found.id);
            if (value === undefined) return undefined;
            try {
                scope[name] = inputValue(found, value);
            } catch (err) {
                return undefined;
            }
        }

        withCalculus(scope, nodes, id, overrides);
        try {
            const value = computeCard(node, parsed, scope);
            if (isUsableValue(value)) values[id] = value;
        } catch (err) {}
        return values[id];
    };

    visit(rootId);
    return values;
};
