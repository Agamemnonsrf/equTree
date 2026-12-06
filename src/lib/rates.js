// Rate cards: a card defined by how fast it changes, dx/dt = rule, and where
// it starts, x(t0) = initial. Rate cards that use each other form a system
// of differential equations, solved together (see ode.js); each card's
// value is its variable at the time on the card named t (the time letter).
//
// A card becomes a rate card with `node.rate`:
//   { time: "t", start: 0, initial: "1" }
// `initial` is a number or an expression of other cards, like the values of
// a list.

export const DEFAULT_RATE = { time: "t", start: 0, initial: "1" };

export const normalizeRate = (rate) => {
    const merged = { ...DEFAULT_RATE, ...rate };
    return {
        ...merged,
        start: typeof merged.start === "number" && Number.isFinite(merged.start) ? merged.start : 0,
        initial: typeof merged.initial === "string" ? merged.initial : String(merged.initial ?? ""),
    };
};
