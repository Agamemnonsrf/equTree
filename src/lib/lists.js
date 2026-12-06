// List cards: one card that stands for many numbered values, x_1 … x_100,
// instead of a hundred cards.
//
// A card becomes a list with `node.list`:
//   { index: "i", from: 1, to: 100, mode: "rule" | "values", text: "" }
// In "rule" mode the card's equation gives every item from its index (x_i =
// i², or 2·y_i from another list); in "values" mode the items are typed or
// pasted into `text`, and `to` follows from how many there are.
//
// Other equations read the items with a subscript: x_i where i is the
// variable of a Σ or ∏ (or of the list card's own rule), x_{i+1}, or x_3.
// The value of a list card is a plain array that remembers the number of its
// first item (`from`), so x_0 … x_99 works as well as x_1 … x_100.

export const MAX_LIST_ITEMS = 100000;
export const DEFAULT_LIST = { index: "i", from: 1, to: 10, mode: "rule", text: "" };

// Numbers typed or pasted into a values list: separated by commas, spaces,
// semicolons, tabs or new lines.
export const parseListText = (text) => {
    const tokens = String(text || "")
        .split(/[\s,;]+/)
        .filter(Boolean);
    const values = [];
    for (const token of tokens) {
        const number = Number(token);
        if (!Number.isFinite(number)) return { error: `"${token}" isn't a number` };
        values.push(number);
    }
    return { values };
};

export const makeList = (values, from = 1) => {
    Object.defineProperty(values, "from", { value: from, enumerable: false });
    return values;
};

export const isList = (value) => Array.isArray(value);
export const listFrom = (value) => (value && Number.isInteger(value.from) ? value.from : 1);

// The settings of a list card, made safe to use.
export const normalizeList = (list) => {
    const merged = { ...DEFAULT_LIST, ...list };
    const from = Number.isInteger(merged.from) ? merged.from : 1;
    const to = Number.isInteger(merged.to) ? merged.to : from;
    return { ...merged, from, to };
};

// The checks a rule list's range must pass, as an error message (or null).
export const rangeError = ({ from, to }) => {
    if (to < from) return "The list ends before it starts";
    if (to - from + 1 > MAX_LIST_ITEMS) return `A list holds up to ${MAX_LIST_ITEMS.toLocaleString("en")} items`;
    return null;
};

// x_k of `list`, for the listItem function equations call.
export const listItem = (list, k, name = "The list") => {
    let items = list;
    if (items && items.isMatrix) items = items.toArray();
    if (!Array.isArray(items)) throw new Error(`${name} isn't a list, so ${name}_k means nothing`);
    let index = k;
    if (index && typeof index === "object" && "re" in index && Math.abs(index.im) < 1e-9) index = index.re;
    if (typeof index !== "number" || !Number.isInteger(index)) {
        throw new Error(`${name}'s items are numbered with whole numbers`);
    }
    const from = listFrom(list);
    const position = index - from;
    if (position < 0 || position >= items.length) {
        throw new Error(`${name} has no item ${index}: it runs from ${from} to ${from + items.length - 1}`);
    }
    return items[position];
};

// Short display of a list: [1, 4, 9, …, 10000].
export const formatList = (values, format) => {
    if (values.length <= 5) return `[${values.map(format).join(", ")}]`;
    return `[${values.slice(0, 3).map(format).join(", ")}, …, ${format(values[values.length - 1])}]`;
};
