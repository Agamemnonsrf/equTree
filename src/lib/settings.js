// Each canvas keeps its own settings: calculus mode and how it looks.
//
//   calculus     calculus notation in equations (see lib/evaluate.js)
//   theme        "system", "light" or "dark"
//   background   the canvas pattern; each has light and dark colors (App.css)
//   lineWidth    how thick the lines between cards are
//   lineShape    "curved", "angled" (right angles) or "straight"
//   arrowHead    "triangle", "open" (a chevron) or "dot"
//   lineFlow     what moves along the lines: "dots", "dashes" or nothing

export const SETTING_OPTIONS = {
    theme: ["system", "light", "dark"],
    background: ["grid", "blueprint", "dots", "paper"],
    lineWidth: ["thin", "normal", "bold"],
    lineShape: ["curved", "angled", "straight"],
    arrowHead: ["triangle", "open", "dot"],
    lineFlow: ["dots", "dashes", "off"],
};

export const DEFAULT_SETTINGS = {
    calculus: false,
    theme: "system",
    background: "grid",
    lineWidth: "normal",
    lineShape: "curved",
    arrowHead: "triangle",
    lineFlow: "dots",
};

// Keeps only known settings with allowed values, filling in the rest from
// `fallback`.
export const normalizeSettings = (saved, fallback = DEFAULT_SETTINGS) => {
    const settings = { ...DEFAULT_SETTINGS, ...fallback };
    if (saved && typeof saved === "object") {
        if (typeof saved.calculus === "boolean") settings.calculus = saved.calculus;
        Object.entries(SETTING_OPTIONS).forEach(([key, allowed]) => {
            if (allowed.includes(saved[key])) settings[key] = saved[key];
        });
    }
    return settings;
};

// Before settings belonged to canvases they were kept once for the whole app;
// canvases saved back then start from those.
export const legacySettings = () => {
    const read = (key) => {
        try {
            return window.localStorage.getItem(key);
        } catch (err) {
            return null;
        }
    };
    return normalizeSettings({
        calculus: read("equtree:calculus") === "on",
        theme: read("equtree:theme"),
        lineWidth: read("equtree:lines"),
        lineShape: read("equtree:line-shape:v2"),
    });
};
