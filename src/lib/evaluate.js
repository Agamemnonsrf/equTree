import { create, all } from "mathjs";
import { latexToMath } from "./latex";
import { dependencyIds, inputsOf } from "./tree";
import { derivative, integrate, limit, product, sum } from "./calculus";
import * as taylor from "./taylor";
import { createSolution, OdeError } from "./ode";
import { normalizeRate } from "./rates";
import { formatList, isList, listFrom, listItem, makeList, normalizeList, previewRule, RuleList, splitListText } from "./lists";

const math = create(all);

// Symbols that resolve on their own unless a child card defines them.
const CONSTANTS = new Set(["pi", "e", "i", "Infinity"]);

const parseCache = new Map();

// In handwritten math "x(y+1)" means x times (y+1), but mathjs reads it as a
// call to a function named x. Rewrite calls to anything that isn't a real
// function into multiplications.
const isFakeCall = (node) =>
    node.isFunctionNode && node.fn.isSymbolNode && typeof math[node.fn.name] !== "function" && node.args.length === 1;
const toImplicitMultiplication = (root) =>
    root.transform((node) => {
        // a(x-1)^2 is a·(x-1)², not (a(x-1))²
        if (node.isOperatorNode && node.fn === "pow" && isFakeCall(node.args[0])) {
            const [call, exponent] = node.args;
            return new math.OperatorNode(
                "*",
                "multiply",
                [
                    call.fn,
                    new math.OperatorNode("^", "pow", [
                        new math.ParenthesisNode(toImplicitMultiplication(call.args[0])),
                        toImplicitMultiplication(exponent),
                    ]),
                ],
                true
            );
        }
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
const UNCHANGING = Symbol("nothing here changes with the variable");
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
            // f doesn't use x at all (not even through its cards): f is a
            // constant as far as x goes, so its derivatives are 0
            if (!symbolsOf(body).has(name)) return UNCHANGING;
            throw new Error(`d/d${name} needs a card named ${name} to say where to take it (or write the point after it: df/d${name}(2))`);
        },
        // The exact `order`-th derivative of `body` with respect to `name`
        // at x0 (see exactDerivative), or a taylor.Unsupported error.
        exact(name, body, x0, order) {
            return exactDerivative({ nodes, cardId, name, body, x0, order, scope, overrides });
        },
    };
    return scope;
};

// ---------- Exact derivatives ----------
//
// d^n f/dx^n of any order, exactly: f's equation, and the equations of the
// cards in between that depend on x, are evaluated together with Taylor
// series arithmetic (see taylor.js) instead of numbers. Parts that don't
// depend on x are worked out as plain numbers. Anything the series can't go
// through (a sum inside f, a list that depends on x, complex values) throws
// taylor.Unsupported, and the caller falls back to numeric differences.
const SERIES_OPERATORS = {
    add: (a, b) => taylor.add(a, b),
    subtract: (a, b) => taylor.sub(a, b),
    multiply: (a, b) => taylor.mul(a, b),
    divide: (a, b) => taylor.div(a, b),
    pow: (a, b) => taylor.pow(a, b),
    unaryMinus: (a) => taylor.neg(a),
    unaryPlus: (a) => a,
};

const ROUNDING_WRAPPERS = {
    snapNoise: (a) => a,
    cancelAdd: (a, b) => taylor.add(a, b),
    cancelSubtract: (a, b) => taylor.sub(a, b),
};

const exactDerivative = ({ nodes, cardId, name, body, x0, order, scope, overrides }) => {
    const pinned = new Set(findCards(nodes, cardId, name, body));
    const dependsMemo = new Map();
    const dependsOnX = (id) => {
        if (pinned.has(id)) return true;
        if (dependsMemo.has(id)) return dependsMemo.get(id);
        dependsMemo.set(id, false); // guards cycles in old saves
        const result = inputsOf(nodes, nodes[id]).some((input) => dependsOnX(input.id));
        dependsMemo.set(id, result);
        return result;
    };
    const valueOf = (id) => {
        const value = id in overrides ? overrides[id] : evaluateSubtree(nodes, id, overrides)[id];
        if (value === undefined) throw new taylor.Unsupported("a card that isn't solved");
        return value;
    };
    const realValue = (value) => {
        const number = toReal(value);
        if (number === null) throw new taylor.Unsupported("a value that isn't a real number");
        return number;
    };
    const constant = (value) => taylor.constant(realValue(value), order);
    const cardSeries = new Map();

    // ctx: resolve(name) → { variable } | { card: id } | { value } | null,
    // and `values`, what the x-free parts are evaluated with.
    const interpret = (node, ctx) => {
        const symbols = node.filter((n) => n.isSymbolNode).map((n) => n.name);
        const resolved = symbols.map((n) => ctx.resolve(n));
        if (!resolved.some((r) => r && (r.variable || r.card))) {
            // nothing in here depends on x: a plain number
            let value;
            try {
                value = run(node, ctx.values);
            } catch (err) {
                throw new taylor.Unsupported(err.message);
            }
            return constant(value);
        }
        if (node.isParenthesisNode) return interpret(node.content, ctx);
        if (node.isSymbolNode) {
            const r = ctx.resolve(node.name);
            if (r.variable) return taylor.variable(x0, order);
            return seriesOfCard(r.card);
        }
        if (node.isOperatorNode && SERIES_OPERATORS[node.fn]) {
            return SERIES_OPERATORS[node.fn](...node.args.map((arg) => interpret(arg, ctx)));
        }
        // the rounding clean-up's wrappers (see cleanRounding)
        if (node.isFunctionNode && node.fn.isSymbolNode && ROUNDING_WRAPPERS[node.fn.name]) {
            return ROUNDING_WRAPPERS[node.fn.name](...node.args.map((arg) => interpret(arg, ctx)));
        }
        if (node.isFunctionNode && node.fn.isSymbolNode && taylor.FUNCTIONS[node.fn.name]) {
            return taylor.FUNCTIONS[node.fn.name](...node.args.map((arg) => interpret(arg, ctx)));
        }
        if (node.isFunctionNode && node.fn.isSymbolNode && CALCULUS_FUNCTIONS.has(node.fn.name)) {
            throw new taylor.Unsupported("calculus inside it");
        }
        if (node.isFunctionNode && node.fn.isSymbolNode && node.fn.name === "listItem") {
            throw new taylor.Unsupported("a list that changes with it");
        }
        throw new taylor.Unsupported(node.isFunctionNode ? `${node.fn.toString()}()` : `the ${node.op || node.type} in it`);
    };

    const seriesOfCard = (id) => {
        if (cardSeries.has(id)) return cardSeries.get(id);
        const card = nodes[id];
        if (card.list) throw new taylor.Unsupported("a list that changes with it");
        const parsed = parseCard(card);
        if (!parsed.node) throw new taylor.Unsupported("a card that isn't solved");
        const byName = inputsByName(inputsOf(nodes, card));
        const values = {};
        const resolve = (symbol) => {
            const found = lookup(byName, symbol);
            if (!found) return CONSTANTS.has(symbol) ? null : { value: undefined };
            if (found.item !== undefined) {
                if (dependsOnX(found.id)) throw new taylor.Unsupported("a list that changes with it");
                return { value: listItem(valueOf(found.id), found.item, found.base) };
            }
            if (pinned.has(found.id)) return { variable: true };
            if (dependsOnX(found.id)) return { card: found.id };
            return { value: valueOf(found.id) };
        };
        parsed.symbols.forEach((symbol) => {
            const r = resolve(symbol);
            if (r && "value" in r) values[symbol] = r.value;
        });
        const series = interpret(parsed.node, { resolve, values });
        cardSeries.set(id, series);
        return series;
    };

    // the body itself, in the scope of the card it's written in
    const ownInputs = inputsByName(inputsOf(nodes, nodes[cardId]));
    const resolveTop = (symbol) => {
        if (symbol === name) return { variable: true };
        const found = lookup(ownInputs, symbol);
        if (found && dependsOnX(found.id)) {
            if (found.item !== undefined) throw new taylor.Unsupported("a list that changes with it");
            return { card: found.id };
        }
        return CONSTANTS.has(symbol) && !(symbol in scope) ? null : { value: scope[symbol] };
    };
    const series = interpret(body, { resolve: resolveTop, values: scope });
    return taylor.derivativeFrom(series, order);
};

const ordinal = (n) => {
    const tens = n % 100;
    if (tens >= 11 && tens <= 13) return `${n}th`;
    return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"}`;
};

const MAX_ORDER = 100;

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
// Exact when it can be (see exactDerivative), numeric differences
// otherwise, which only go up to the 4th order.
const calcDerivative = ([body, variable, order, point], _, scope) => {
    const context = contextOf(scope);
    const n = order ? realOf(run(order, scope), "The order") : 1;
    if (!Number.isInteger(n) || n < 0) throw new Error(`A derivative's order is a whole number, not ${formatValue(n)}`);
    if (n > MAX_ORDER) throw new Error(`Derivatives go up to the ${MAX_ORDER}th order`);
    // dⁿf/dxⁿ(a) is taken at x = a; otherwise where x is now
    let at;
    if (point) {
        at = realOf(run(point, scope), `The point the derivative is taken at (${variable.name} = …)`);
    } else {
        const now = context.pointOf(variable.name, body);
        if (now === UNCHANGING) return n === 0 ? run(body, scope) : 0;
        at = realOf(now, variable.name);
    }
    if (n === 0) return point ? run(body, context.bind(variable.name, body)(at)) : run(body, scope);
    try {
        const exact = context.exact(variable.name, body, at, n);
        if (Number.isFinite(exact)) return exact;
        throw new taylor.Unsupported("a value that grows without bound");
    } catch (err) {
        if (!(err instanceof taylor.Unsupported)) throw err;
        if (n > 4) throw new Error(`Can't take the ${ordinal(n)} derivative of that exactly: it has ${err.message}`);
    }
    const bind = context.bind(variable.name, body);
    const f = (x) => realOf(run(body, bind(x)), "The function");
    return derivative(f, at, n);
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
    if (node.rate) return parseEquation(node.latex, normalizeRate(node.rate).time);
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
                node,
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
// ---------- Rate cards: systems of differential equations ----------
//
// A rate card (see rates.js) is x defined by dx/dt and x(t0). Rate cards
// that use each other, directly or through ordinary cards in between, are
// one system, solved together; everything else they use is a parameter,
// worked out once, or (if it changes with the system, like z = x + y, or
// with t) again for every step. The time is the value of the card named t
// (the time letter) that a card of the system uses. Solutions are kept, so
// the next point of a plot only steps on from the nearest time solved.

const rateOf = (node) => (node && node.rate ? normalizeRate(node.rate) : null);

// The rate cards and the ordinary cards (`between`) that `id`'s rule reads,
// looking through ordinary cards to the rate cards behind them.
const rateReach = (nodes, id) => {
    const rates = new Set();
    const between = new Set();
    const queue = inputsOf(nodes, nodes[id]).map((input) => input.id);
    while (queue.length) {
        const next = queue.shift();
        if (rateOf(nodes[next])) {
            rates.add(next);
            continue;
        }
        if (between.has(next)) continue;
        between.add(next);
        inputsOf(nodes, nodes[next]).forEach((input) => queue.push(input.id));
    }
    return { rates, between };
};

// The system `id` belongs to: every rate card linked to it through rules.
const systemsCache = new WeakMap();
export const rateSystem = (nodes, id) => {
    if (!rateOf(nodes[id])) return null;
    if (!systemsCache.has(nodes)) systemsCache.set(nodes, new Map());
    const cache = systemsCache.get(nodes);
    if (cache.has(id)) return cache.get(id);
    // rate cards each rate card reads, and the other way round
    const reads = new Map();
    Object.values(nodes).forEach((node) => {
        if (rateOf(node)) reads.set(node.id, rateReach(nodes, node.id));
    });
    const members = [id];
    const seen = new Set(members);
    for (let k = 0; k < members.length; k++) {
        const m = members[k];
        const neighbours = [...reads.get(m).rates];
        reads.forEach((reach, other) => reach.rates.has(m) && neighbours.push(other));
        neighbours.forEach((n) => {
            if (!seen.has(n)) {
                seen.add(n);
                members.push(n);
            }
        });
    }
    members.sort();
    const between = new Set();
    members.forEach((m) => reads.get(m).between.forEach((b) => between.add(b)));
    const first = rateOf(nodes[members[0]]);
    // the time card: an ordinary card named t that the system reads
    const timeId = [...between].find((b) => nodes[b].variable === first.time) || null;
    const system = { members, between: [...between], timeId, time: first.time, start: first.start };
    members.forEach((m) => cache.set(m, system));
    return system;
};

const solutions = new Map();

// The value of rate card `id`, as { value } or { kind, error, missing }.
const rateOutcome = (nodes, id, overrides = {}) => {
    const system = rateSystem(nodes, id);
    const { members, timeId, time, start } = system;
    const name = (m) => nodes[m].variable || "This";
    const memberIndex = new Map(members.map((m, i) => [m, i]));

    for (const m of members) {
        const rate = rateOf(nodes[m]);
        if (rate.time !== time) {
            return { kind: "eval", error: `${name(members[0])} and ${name(m)} count time with different letters (${time} and ${rate.time})` };
        }
        if (rate.start !== start) {
            return { kind: "eval", error: `${name(members[0])} and ${name(m)} start at different times (${time} = ${start} and ${rate.start})` };
        }
    }

    // cards the system reads that change with it (or with t): worked out
    // again at every step; the others once
    const moving = new Set();
    const changes = (b) => {
        if (b === timeId) return true;
        return dependencyIds(nodes, b).some((d) => memberIndex.has(d) || d === timeId);
    };
    system.between.forEach((b) => changes(b) && moving.add(b));
    if (timeId && moving.has(timeId) && dependencyIds(nodes, timeId).some((d) => memberIndex.has(d))) {
        return { kind: "eval", error: `${time} can't depend on ${members.map(name).join(" or ")}` };
    }
    const fixed = {};
    const fixedValue = (b) => {
        if (!(b in fixed)) {
            const value = b in overrides ? overrides[b] : evaluateSubtree(nodes, b, overrides)[b];
            fixed[b] = value === undefined ? undefined : toReal(value);
        }
        return fixed[b];
    };

    // each member's rule and starting value, with how each symbol is read
    const prepared = [];
    for (const m of members) {
        const card = nodes[m];
        const rate = rateOf(card);
        const own = m === id;
        const parsed = parseCard(card);
        if (parsed.empty) {
            return own ? { kind: "empty", error: `Write how fast ${name(m)} changes` } : { kind: "child", error: `Waiting on ${name(m)}` };
        }
        if (parsed.error) return own ? { kind: "parse", error: parsed.error } : { kind: "child", error: `Waiting on ${name(m)}` };
        const initial = parseValues(rate.initial);
        const byName = inputsByName(inputsOf(nodes, card));
        const missing = [];
        const reader = (symbols, forStart) =>
            symbols.map((symbol) => {
                if (symbol === time && !forStart) return { time: true };
                if (symbol === card.variable && !forStart) return { state: memberIndex.get(m) };
                const found = lookup(byName, symbol);
                if (!found) {
                    if (!(CONSTANTS.has(symbol) && symbol !== card.formerIndex)) missing.push(symbol);
                    return null;
                }
                if (memberIndex.has(found.id)) {
                    if (forStart) return { error: `${name(m)}'s starting value can't use ${symbol}, which changes` };
                    if (found.item !== undefined) return { error: `${symbol} isn't a list` };
                    return { state: memberIndex.get(found.id) };
                }
                if (moving.has(found.id)) {
                    if (forStart) return { error: `${name(m)}'s starting value can't use ${symbol}, which changes with ${time}` };
                    return { moving: found.id, item: found.item, base: found.base };
                }
                return { fixed: found.id, item: found.item, base: found.base };
            });
        const reads = parsed.symbols.map((symbol, k) => [symbol, reader([symbol], false)[0]]).filter(([, r]) => r);
        let startReads = [];
        if (initial.empty) {
            if (own) return { kind: "empty", error: `Give ${name(m)} a starting value: ${name(m)}(${start}) = ?` };
            return { kind: "child", error: `Waiting on ${name(m)}` };
        }
        if (initial.error || initial.items.length !== 1) {
            const error = initial.error ? `${name(m)}'s starting value: ${initial.error}` : `${name(m)}'s starting value is one number`;
            return own ? { kind: "parse", error } : { kind: "child", error: `Waiting on ${name(m)}` };
        }
        startReads = initial.symbols.map((symbol) => [symbol, reader([symbol], true)[0]]).filter(([, r]) => r);
        if (!timeId && own && !missing.includes(time)) missing.push(time);
        if (missing.length) {
            if (own) return { kind: "missing", missing, listHints: {}, error: `Needs ${missing.join(", ")}` };
            if (!missing.every((n) => n === time)) return { kind: "child", error: `Waiting on ${name(m)}` };
        }
        const problem = [...reads, ...startReads].find(([, r]) => r.error);
        if (problem) return { kind: "eval", error: problem[1].error };
        prepared.push({ m, parsed, initial: initial.items[0], reads, startReads });
    }
    if (!timeId) return { kind: "missing", missing: [time], listHints: {}, error: `Needs ${time}` };

    // plain values of the fixed cards (a list's item where it's x_3)
    const valueOfRead = (r, value) => (r.item === undefined ? value : toReal(listItem(value, r.item, r.base)));
    try {
        const scopeFor = (reads, extra) => {
            const scope = { ...extra };
            reads.forEach(([symbol, r]) => {
                if (r.fixed !== undefined) {
                    const value = fixedValue(r.fixed);
                    if (value === undefined || value === null) throw new OdeError(`${symbol} isn't a real number`);
                    scope[symbol] = valueOfRead(r, value);
                }
            });
            return scope;
        };
        const T = toReal(timeId in overrides ? overrides[timeId] : evaluateSubtree(nodes, timeId, overrides)[timeId]);
        if (T === null || T === undefined) return { kind: "child", error: `Waiting on ${time}` };

        const y0 = prepared.map((p) => {
            const value = p.initial.compiled === undefined ? p.initial.number : toReal(p.initial.compiled.evaluate(scopeFor(p.startReads, {})));
            if (value === null || !Number.isFinite(value)) throw new OdeError(`${name(p.m)}'s starting value isn't a real number`);
            return value;
        });
        const scopes = prepared.map((p) => scopeFor(p.reads, {}));
        const movingIds = [...moving].filter((b) => b !== timeId);

        // everything the solution depends on, so a kept one is only reused
        // when it's still right
        const key = JSON.stringify([
            members.map((m) => [nodes[m].latex, nodes[m].variable]),
            prepared.map((p) => p.reads.map(([symbol, r]) => [symbol, r.state, r.moving, r.fixed && fixedValue(r.fixed)])),
            y0,
            time,
            start,
            movingIds.map((b) => [nodes[b].latex, inputsOf(nodes, nodes[b]).map((i) => [i.variable, i.id, moving.has(i.id) ? null : fixedValue(i.id)])]),
        ]);
        let solution = solutions.get(key);
        if (!solution) {
            const rates = (t, y) => {
                let pins = null;
                const movingValue = (b) => {
                    if (!pins) {
                        pins = { ...overrides, [timeId]: t };
                        members.forEach((m, i) => {
                            pins[m] = y[i];
                        });
                    }
                    const value = evaluateSubtree(nodes, b, pins)[b];
                    const number = value === undefined ? null : toReal(value);
                    if (number === null) throw new OdeError(`${nodes[b].variable} isn't a real number at ${time} = ${Number(t.toPrecision(4))}`);
                    return number;
                };
                return prepared.map((p, i) => {
                    const scope = scopes[i];
                    scope[time] = t;
                    p.reads.forEach(([symbol, r]) => {
                        if (r.state !== undefined) scope[symbol] = y[r.state];
                        else if (r.moving !== undefined) scope[symbol] = valueOfRead(r, movingValue(r.moving));
                    });
                    const value = toReal(p.parsed.compiled.evaluate(scope));
                    return value === null ? NaN : value;
                });
            };
            solution = createSolution(rates, start, y0, members.map(name));
            if (solutions.size > 30) solutions.delete(solutions.keys().next().value);
            solutions.set(key, solution);
        }
        const value = solution.at(T)[memberIndex.get(id)];
        return { value, at: `${time} = ${formatValue(T)}` };
    } catch (err) {
        return { kind: "eval", error: friendlyError(err.message) };
    }
};

// Whether `fromId` reads `id` through ordinary cards only (a loop through a
// rate card is fine: it's solved step by step).
const loopsBack = (nodes, fromId, id) => {
    const seen = new Set([fromId]);
    const queue = [fromId];
    while (queue.length) {
        const next = queue.shift();
        if (next === id) return true;
        if (rateOf(nodes[next])) continue;
        inputsOf(nodes, nodes[next]).forEach((input) => {
            if (!seen.has(input.id)) {
                seen.add(input.id);
                queue.push(input.id);
            }
        });
    }
    return false;
};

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

        // A rate card's value comes from solving its system, not from its
        // inputs' results, so it's settled first: cards of the system that
        // use each other then find it already worked out.
        const rate = rateOf(node);
        if (rate) {
            const outcome = rateOutcome(nodes, id);
            const { value, at, ...rest } = outcome;
            Object.assign(
                result,
                { missing: [], strayLinks },
                value !== undefined ? { value, display: displayOf(value), rateAt: at } : rest,
                { evaluated: true }
            );
            used.add(rate.time);
            parseValues(rate.initial).symbols.forEach((name) => used.add(name));
        }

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

        if (rate) {
            inProgress.delete(id);
            return result;
        }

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
                // ordinary cards in a loop (left when rate was turned off)
                // would just wait on each other forever
                const other = found.base || name;
                if (loopsBack(nodes, found.id, id)) {
                    return finish({
                        kind: "eval",
                        error: node.variable
                            ? `${node.variable} and ${other} use each other: only rate cards can loop, so turn one into a rate card or remove a link`
                            : `${other} uses this card back: only rate cards can loop`,
                    });
                }
                return finish({ kind: "child", error: `Waiting on ${other}` });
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

// ---- reusing values while plotting ----
// A plot evaluates the same cards hundreds of times with a few cards pinned.
// A card's value can only change with the pinned cards it really reads, so
// it's kept, keyed by those. "Really reads" leaves out what calculus varies
// itself: dⁿf/dxⁿ(a), ∫…dx and Σ over n set x (or n) themselves, so a list
// of Taylor coefficients doesn't change as the plot moves the card x.

// Calculus that sets its variable itself (a derivative without a point is
// taken where x is now, so it does read the card x).
const setsItsVariable = (node) =>
    node.fn.name !== "calcDerivative" || node.args.length >= 4;

const readsCache = new WeakMap();
// The cards whose values `id`'s value depends on, or null when that can't be
// narrowed (rate cards, which are solved as a system, and the cards above them).
const cardsRead = (nodes, id) => {
    if (!readsCache.has(nodes)) readsCache.set(nodes, new Map());
    const cache = readsCache.get(nodes);
    const key = `${calculusMode ? "∂" : ""}${id}`;
    if (cache.has(key)) return cache.get(key);
    cache.set(key, null); // guards cycles
    const node = nodes[id];
    const parsed = parseCard(node);
    let result;
    if (rateOf(node)) {
        result = null;
    } else if (!parsed.node || (listOf(node) && listOf(node).mode === "values")) {
        // no tree to look into: everything it depends on
        result = dependencyIds(nodes, id).slice(1);
        if (result.some((d) => rateOf(nodes[d]))) result = null;
    } else {
        const byName = inputsByName(inputsOf(nodes, node));
        const read = new Set();
        let narrowable = true;
        // everything `start` depends on, except cards named one of `skip`
        const reach = (start, skip) => {
            const queue = [start];
            while (queue.length && narrowable) {
                const next = queue.shift();
                if (read.has(next) || (next !== start && skip.has(nodes[next].variable))) continue;
                if (rateOf(nodes[next])) {
                    narrowable = false;
                    return;
                }
                read.add(next);
                inputsOf(nodes, nodes[next]).forEach((input) => !skip.has(input.variable) && queue.push(input.id));
            }
        };
        const walk = (tree, locals, skip) => {
            if (tree.isFunctionNode && tree.fn.isSymbolNode && CALCULUS_FUNCTIONS.has(tree.fn.name)) {
                const [body, variable, ...rest] = tree.args;
                const inner = new Set(skip);
                if (setsItsVariable(tree)) inner.add(variable.name);
                walk(body, new Set([...locals, variable.name]), inner);
                rest.forEach((arg) => walk(arg, locals, skip));
                return;
            }
            if (tree.isSymbolNode) {
                if (locals.has(tree.name)) return;
                const found = lookup(byName, tree.name);
                if (found) reach(found.id, skip);
                return;
            }
            tree.forEach((child, path) => {
                if (!(tree.isFunctionNode && path === "fn")) walk(child, locals, skip);
            });
        };
        const list = listOf(node);
        walk(parsed.node, new Set(list ? [list.index] : []), new Set());
        result = narrowable ? [...read] : null;
    }
    cache.set(key, result);
    return result;
};

const keptValues = new WeakMap();
const keptValueKey = (nodes, id, overrides) => {
    const read = cardsRead(nodes, id);
    if (!read) return null;
    const pinned = read.filter((r) => r in overrides).map((r) => [r, overrides[r]]);
    return `${calculusMode ? "∂" : ""}${id}|${JSON.stringify(pinned)}`;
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
        if (rateOf(node)) return (values[id] = rateOutcome(nodes, id, overrides).value);
        const parsed = parseCard(node);
        if (parsed.empty || parsed.error) return undefined;

        if (!keptValues.has(nodes)) keptValues.set(nodes, new Map());
        const kept = keptValues.get(nodes);
        const key = keptValueKey(nodes, id, overrides);
        if (key !== null && kept.has(key)) return (values[id] = kept.get(key));
        const keep = (value) => {
            if (key !== null) {
                if (kept.size > 20000) kept.clear();
                kept.set(key, value);
            }
            return value;
        };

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
        return keep(values[id]);
    };

    visit(rootId);
    return values;
};
