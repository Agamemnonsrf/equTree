// Finds which variable of an equation is under the mouse, from the HTML
// MathQuill renders.
//
// Every symbol MathQuill draws is an element with a `mathquill-command-id`;
// letters are <var>s and a subscript is a `.mq-supsub` holding an `.mq-sub`.
// The symbols around the hovered one are spelled out the way lib/latex.js
// reads them (letters, digits and subscripts run together into one name,
// Greek letters are names of their own), and the name covering the hovered
// symbol is the variable.

const GLYPHS = {
    α: "alpha",
    β: "beta",
    γ: "gamma",
    δ: "delta",
    ϵ: "epsilon",
    ε: "varepsilon",
    ζ: "zeta",
    η: "eta",
    θ: "theta",
    ϑ: "vartheta",
    ι: "iota",
    κ: "kappa",
    λ: "lambda",
    μ: "mu",
    ν: "nu",
    ξ: "xi",
    ρ: "rho",
    ϱ: "varrho",
    σ: "sigma",
    ς: "varsigma",
    τ: "tau",
    υ: "upsilon",
    ϕ: "phi",
    φ: "varphi",
    χ: "chi",
    ψ: "psi",
    ω: "omega",
    Γ: "Gamma",
    Δ: "Delta",
    Θ: "Theta",
    Λ: "Lambda",
    Ξ: "Xi",
    Σ: "Sigma",
    Υ: "Upsilon",
    Φ: "Phi",
    Ψ: "Psi",
    Ω: "Omega",
};

const COMMAND = "[mathquill-command-id]";

// How one symbol reads in a name: a letter, a digit, "_sub", " omega ", or a
// space for anything that ends a name (operators, brackets, fractions...).
const spell = (el) => {
    if (!el.matches(COMMAND)) return "";
    const text = el.textContent;
    if (el.tagName === "VAR" && !el.classList.contains("mq-operator-name")) {
        return GLYPHS[text] ? ` ${GLYPHS[text]} ` : text;
    }
    if (el.classList.contains("mq-supsub")) {
        const sub = el.querySelector(":scope > .mq-sub");
        const sup = el.querySelector(":scope > .mq-sup");
        return sub && !sup ? `_${sub.textContent.replace(/[^a-zA-Z0-9]/g, "")}` : " ";
    }
    if (/^[0-9]$/.test(text)) return text;
    if (GLYPHS[text]) return ` ${GLYPHS[text]} `;
    return " ";
};

// The names in one block of symbols (the equation, a numerator, the inside
// of brackets...), each with the symbols that spell it.
const namesIn = (block) => {
    let text = "";
    const spans = Array.from(block.children).map((el) => {
        const start = text.length;
        text += spell(el);
        return { el, start, end: text.length };
    });
    const found = [];
    const names = /[a-zA-Z][a-zA-Z0-9_]*/g;
    let match;
    while ((match = names.exec(text))) {
        const start = match.index;
        const end = start + match[0].length;
        found.push({
            name: match[0],
            elements: spans.filter((s) => s.start < end && s.end > start).map((s) => s.el),
        });
    }
    return found;
};

// { name, elements } for the variable under `target`, or null.
export const variableAt = (target, root) => {
    if (!target || !root || !root.contains(target)) return null;
    let symbol = target.closest(COMMAND);
    // a subscript belongs to the name it's attached to
    const sub = target.closest(".mq-sub");
    if (sub && root.contains(sub)) symbol = sub.closest(".mq-supsub");
    if (!symbol || !root.contains(symbol)) return null;
    return namesIn(symbol.parentElement).find((v) => v.elements.includes(symbol)) || null;
};

// Every variable in the equation rendered inside `root`. Subscripts are part
// of the names they're attached to, so they aren't blocks of their own here.
export const variablesIn = (root) =>
    Array.from(root.querySelectorAll("[mathquill-block-id]"))
        .filter((block) => !block.classList.contains("mq-sub"))
        .flatMap(namesIn);
