// List cards: one card that stands for many numbered values, x_1 … x_100,
// instead of a hundred cards.
//
// A card becomes a list with `node.list`:
//   { index: "i", from: 1, end: null, mode: "rule" | "values", text: "" }
// Like a sequence (x_i) for i = from … end. In "rule" mode the card's
// equation gives every item from its index (x_i = i², or 2·y_i from another
// list), and `end` is a whole number or null for ∞. Each item is worked out
// when an equation reads it, so Σ_{i=1}^{3} reads 3 items and Σ_{i=1}^{∞}
// as many as it takes. In "values" mode the items are typed or pasted into
// `text`, numbered from `from`, and the list ends where they do.
// (`to`, from an earlier version, is ignored.)
//
// Other equations read the items with a subscript: x_i where i is the
// variable of a Σ or ∏ (or of the list card's own rule), x_{i+1}, or x_3.
// The value of a values list is a plain array that remembers the number of
// its first item (`from`), so x_0 … x_99 works as well as x_1 … x_100. A
// rule list's value is a RuleList.

export const DEFAULT_LIST = { index: "i", from: 1, end: null, mode: "rule", text: "" };

// "1 … ∞", "0 … 99"
export const rangeText = (from, end) => `${from} … ${end === null || end === undefined ? "∞" : end}`;

// The items of a rule list, each worked out (once) when it's read.
export class RuleList {
    constructor(compute, { from = 1, end = null, name = "The list", index = "i" } = {}) {
        this.compute = compute;
        this.cache = new Map();
        this.from = from;
        this.end = end;
        this.name = name;
        this.index = index;
    }
    has(k) {
        return k >= this.from && (this.end === null || k <= this.end);
    }
    item(k) {
        if (!this.has(k)) {
            const error = new Error(
                `${this.name} has no item ${k}: it runs for ${this.index} = ${rangeText(this.from, this.end)}`
            );
            error.aboutLists = true;
            throw error;
        }
        if (!this.cache.has(k)) {
            try {
                this.cache.set(k, { value: this.compute(k) });
            } catch (err) {
                this.cache.set(k, { error: err });
            }
        }
        const { value, error } = this.cache.get(k);
        if (error) throw error;
        return value;
    }
}

// The items typed or pasted into a values list: separated by commas,
// semicolons, tabs or new lines, or by spaces between plain numbers (as
// pasted from a row of a spreadsheet). An item can be a number or an
// expression like a_2, 2pi or sqrt(2).
export const splitListText = (text) =>
    String(text || "")
        .split(/[,;\t\n\r]+/)
        .map((piece) => piece.trim())
        .filter(Boolean)
        .flatMap((piece) => {
            const parts = piece.split(/\s+/);
            return parts.length > 1 && parts.every((part) => Number.isFinite(Number(part))) ? parts : [piece];
        });

// Only the plain numbers of a values list (see evaluate.js for the rest).
export const parseListText = (text) => {
    const tokens = splitListText(text);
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

export const isList = (value) => Array.isArray(value) || value instanceof RuleList;
export const listFrom = (value) => (value && Number.isInteger(value.from) ? value.from : 1);

// The settings of a list card, made safe to use.
export const normalizeList = (list) => {
    const merged = { ...DEFAULT_LIST, ...list };
    return {
        ...merged,
        from: Number.isInteger(merged.from) ? merged.from : 1,
        end: Number.isInteger(merged.end) ? merged.end : null,
    };
};

// x_k of `list`, for the listItem function equations call.
export const listItem = (list, k, name = "The list") => {
    let items = list;
    const whole = (index) => {
        if (index && typeof index === "object" && "re" in index && Math.abs(index.im) < 1e-9) index = index.re;
        if (typeof index !== "number" || !Number.isInteger(index)) {
            throw new Error(`${name}'s items are numbered with whole numbers`);
        }
        return index;
    };
    if (items instanceof RuleList) return items.item(whole(k));
    if (items && items.isMatrix) items = items.toArray();
    if (!Array.isArray(items)) throw new Error(`${name} isn't a list, so ${name}_k means nothing`);
    const index = whole(k);
    const from = listFrom(list);
    const position = index - from;
    if (position < 0 || position >= items.length) {
        const error = new Error(`${name} has no item ${index}: it runs from ${from} to ${from + items.length - 1}`);
        error.aboutLists = true;
        throw error;
    }
    return items[position];
};

// The first few items of a rule list, for its card: [1, 4, 9, …] when it
// goes on forever, [1, 4, 9, …, 10000] when it ends. Items that can't be
// worked out show as "?".
export const previewRule = (list, format) => {
    const show = (k) => {
        try {
            return format(list.item(k));
        } catch (err) {
            return "?";
        }
    };
    const { from, end } = list;
    if (end !== null && end - from < 5) {
        const all = [];
        for (let k = from; k <= end; k++) all.push(show(k));
        return `[${all.join(", ")}]`;
    }
    const first = [show(from), show(from + 1), show(from + 2)].join(", ");
    return end === null ? `[${first}, …]` : `[${first}, …, ${show(end)}]`;
};

// Short display of a list: [1, 4, 9, …, 10000].
export const formatList = (values, format) => {
    if (values.length <= 5) return `[${values.map(format).join(", ")}]`;
    return `[${values.slice(0, 3).map(format).join(", ")}, …, ${format(values[values.length - 1])}]`;
};
