import React from "react";
import { formatValue } from "../lib/evaluate";
import { DEFAULT_LIST, RuleList, normalizeList, rangeText } from "../lib/lists";

// The settings row of a list card (see lib/lists.js). A rule list has only
// its index, the letter its rule is written in: it has no length, since each
// item is worked out when an equation reads it. A values list has the number
// its first value goes by.

const INDEX_NAME = /^[a-zA-Z][a-zA-Z0-9]*$/;
const SHOWN_ITEMS = 500;
const RULE_PAGE = 20;

// A small field that only passes on values `parse` accepts; while what's
// typed isn't one yet ("-", ""), it keeps it without changing the card.
export const SettingField = ({ value, parse, onChange, label, width }) => {
    const [text, setText] = React.useState(String(value));
    React.useEffect(() => {
        setText((current) => (parse(current) === value ? current : String(value)));
    }, [value, parse]);
    return (
        <input
            className={`list-field ${parse(text) === null ? "list-field-bad" : ""}`}
            style={{ width }}
            value={text}
            aria-label={label}
            title={label}
            spellCheck={false}
            onChange={(e) => {
                setText(e.target.value);
                const parsed = parse(e.target.value);
                if (parsed !== null) onChange(parsed);
            }}
            onBlur={() => setText(String(value))}
        />
    );
};

const parseWhole = (text) => (/^\s*-?\d+\s*$/.test(text) ? Number(text) : null);
const parseIndex = (text) => (INDEX_NAME.test(text.trim()) ? text.trim() : null);

export const ListName = ({ label, list }) => (
    <>
        {label}
        <sub className="list-sub">{normalizeList(list).index}</sub>
    </>
);

const parseEnd = (text) => {
    const t = text.trim().toLowerCase();
    if (t === "" || t === "∞" || t === "inf" || t === "infty" || t === "infinity") return null;
    return parseWhole(text);
};
const parseEndOrBad = (text) => {
    const end = parseEnd(text);
    return end === null && parseWhole(text) === null && !/^\s*(∞|inf|infty|infinity)?\s*$/i.test(text) ? undefined : end;
};

// Reads like the maths: x_i for i = 1 … ∞. The letter, the start and (for a
// rule) the end can be changed in place; an empty end, ∞ or "inf" means the
// list goes on forever.
export const ListSettings = ({ node, locked, count, actions }) => {
    const list = normalizeList(node.list);
    const set = (changes) => actions.setList(node.id, changes);
    const name = node.variable || "x";
    const values = list.mode === "values";
    const last = values ? (count ? list.from + count - 1 : "?") : list.end;

    if (locked) {
        return (
            <div className="list-settings list-settings-locked">
                {name}
                <sub>{list.index}</sub> for {list.index} = {rangeText(list.from, last)}
            </div>
        );
    }
    return (
        <div className="list-settings no-drag">
            <div className="list-range">
                <span className="list-name">{name}</span>
                <sub>
                    <SettingField
                        value={list.index}
                        parse={parseIndex}
                        onChange={(index) => set({ index })}
                        label={`The letter for the item's number (${name}_${list.index})`}
                        width="2em"
                    />
                </sub>
                <span>for {list.index} =</span>
                <SettingField
                    value={list.from}
                    parse={parseWhole}
                    onChange={(from) => set({ from })}
                    label="The first item's number"
                    width="2.6em"
                />
                <span>…</span>
                {values ? (
                    <span className="list-count" title="Typed lists end with their last value">
                        {last}
                    </span>
                ) : (
                    <SettingField
                        value={list.end === null ? "∞" : list.end}
                        parse={(text) => {
                            const end = parseEndOrBad(text);
                            return end === undefined ? null : end === null ? "∞" : end;
                        }}
                        onChange={(end) => set({ end: end === "∞" ? null : end })}
                        label="The last item's number: leave it at ∞ for a list that goes on forever"
                        width="2.6em"
                    />
                )}
            </div>
            <div className="list-mode" role="group" aria-label="Where the items come from">
                <button
                    className={!values ? "active" : ""}
                    aria-pressed={!values}
                    title={`Work out every ${name}_${list.index} from a rule in ${list.index}`}
                    onClick={() => set({ mode: "rule" })}
                >
                    Rule
                </button>
                <button
                    className={values ? "active" : ""}
                    aria-pressed={values}
                    title="Type or paste the values"
                    onClick={() => set({ mode: "values" })}
                >
                    Values
                </button>
            </div>
        </div>
    );
};

export const ListValuesField = ({ node, locked, actions }) => {
    const list = normalizeList(node.list);
    return (
        <textarea
            className="list-values no-drag"
            value={list.text}
            readOnly={locked}
            rows={3}
            spellCheck={false}
            placeholder="Numbers or expressions: 3, 1.5, a_2, 2pi …"
            aria-label="The list's values"
            onChange={(e) => actions.setList(node.id, { text: e.target.value })}
        />
    );
};

const Row = ({ name, k, children, title }) => (
    <div className="list-item" title={title}>
        <span className="list-item-name">
            {name}
            <sub>{k}</sub>
        </span>
        <span>{children}</span>
    </div>
);

// The scrolling box of items. A two-finger scroll or mouse wheel over it
// scrolls the items only, and doesn't also zoom the canvas; a pinch (which
// browsers send as a wheel with Ctrl held) still zooms the canvas. When the
// items all fit, there's nothing to scroll and the canvas zooms as usual.
// It's a native listener because the canvas's zoom listens natively too.
const ScrollBox = ({ children }) => {
    const ref = React.useRef(null);
    React.useEffect(() => {
        const el = ref.current;
        const onWheel = (e) => {
            if (e.ctrlKey || e.metaKey) return;
            if (el.scrollHeight <= el.clientHeight + 1) return;
            e.stopPropagation();
        };
        el.addEventListener("wheel", onWheel, { passive: true });
        return () => el.removeEventListener("wheel", onWheel);
    }, []);
    return (
        <div className="list-items no-drag" ref={ref}>
            {children}
        </div>
    );
};

// Every item of a list value, in a scrolling box. A rule list has no end,
// so it shows a page of items and more on request.
export const ListItems = ({ name, value }) => {
    const [ruleCount, setRuleCount] = React.useState(RULE_PAGE);
    if (value instanceof RuleList) {
        const rows = [];
        const last = value.end === null ? value.from + ruleCount - 1 : Math.min(value.end, value.from + ruleCount - 1);
        for (let k = value.from; k <= last; k++) {
            let shown;
            let title;
            try {
                shown = formatValue(value.item(k));
            } catch (err) {
                shown = "?";
                title = err.message;
            }
            rows.push(
                <Row key={k} name={name} k={k} title={title}>
                    {shown}
                </Row>
            );
        }
        return (
            <ScrollBox>
                {rows}
                {(value.end === null || last < value.end) && (
                    <button className="list-item list-item-more" onClick={() => setRuleCount((n) => n + RULE_PAGE)}>
                        {value.end === null ? "Show more (it goes on forever)" : "Show more"}
                    </button>
                )}
            </ScrollBox>
        );
    }
    const from = value.from || 1;
    return (
        <ScrollBox>
            {value.slice(0, SHOWN_ITEMS).map((item, k) => (
                <Row key={k} name={name} k={from + k}>
                    {formatValue(item)}
                </Row>
            ))}
            {value.length > SHOWN_ITEMS && (
                <div className="list-item list-item-more">and {(value.length - SHOWN_ITEMS).toLocaleString("en")} more</div>
            )}
        </ScrollBox>
    );
};

// The settings for a new list card made for a missing x read as x_i.
export const listFromHint = (hint) => ({ ...DEFAULT_LIST, index: (hint && hint.index) || DEFAULT_LIST.index });

// The items box, sliding open and shut. Its rows are only rendered while
// it's open (or closing), so closed lists cost nothing.
export const ListDrawer = ({ open, name, value }) => {
    const [closing, setClosing] = React.useState(false);
    const wasOpen = React.useRef(open);
    React.useEffect(() => {
        if (wasOpen.current && !open) setClosing(true);
        if (open) setClosing(false);
        wasOpen.current = open;
    }, [open]);
    return (
        <div
            className={`list-drawer ${open ? "open" : ""}`}
            onTransitionEnd={(e) => {
                if (e.target === e.currentTarget && !open) setClosing(false);
            }}
        >
            <div className="list-drawer-inner">{(open || closing) && value && <ListItems name={name} value={value} />}</div>
        </div>
    );
};
