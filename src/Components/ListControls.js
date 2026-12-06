import React from "react";
import { formatValue } from "../lib/evaluate";
import { DEFAULT_LIST, MAX_LIST_ITEMS, normalizeList } from "../lib/lists";

// The settings row of a list card (see lib/lists.js): its index and range,
// and whether the items come from a rule or are typed in.

const INDEX_NAME = /^[a-zA-Z][a-zA-Z0-9]*$/;
const SHOWN_ITEMS = 500;

// A small field that only passes on values `parse` accepts; while what's
// typed isn't one yet ("-", ""), it keeps it without changing the card.
const SettingField = ({ value, parse, onChange, label, width }) => {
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

export const ListSettings = ({ node, locked, count, actions }) => {
    const list = normalizeList(node.list);
    const set = (changes) => actions.setList(node.id, changes);
    const name = node.variable || "x";
    const values = list.mode === "values";

    if (locked) {
        return (
            <div className="list-settings list-settings-locked">
                {list.index} = {list.from} … {values ? list.from + Math.max(count || 0, 1) - 1 : list.to}
            </div>
        );
    }
    return (
        <div className="list-settings no-drag">
            <div className="list-range">
                <SettingField value={list.index} parse={parseIndex} onChange={(index) => set({ index })} label="Index name" width="2.2em" />
                <span>=</span>
                <SettingField value={list.from} parse={parseWhole} onChange={(from) => set({ from })} label="First index" width="3.4em" />
                <span>…</span>
                {values ? (
                    <span className="list-count">{count ? list.from + count - 1 : "?"}</span>
                ) : (
                    <SettingField value={list.to} parse={parseWhole} onChange={(to) => set({ to })} label="Last index" width="4.2em" />
                )}
            </div>
            <div className="list-mode" role="group" aria-label="Where the items come from">
                <button
                    className={!values ? "active" : ""}
                    aria-pressed={!values}
                    title={`Work out ${name}_${list.index} from a rule in ${list.index}`}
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
            placeholder="Type or paste numbers: 3, 1.5, 7 …"
            aria-label="The list's values"
            onChange={(e) => actions.setList(node.id, { text: e.target.value })}
        />
    );
};

// Every item of a list value, in a scrolling box.
export const ListItems = ({ name, value }) => {
    const from = value.from || 1;
    const shown = value.slice(0, SHOWN_ITEMS);
    return (
        <div className="list-items no-drag" onWheel={(e) => e.stopPropagation()}>
            {shown.map((item, k) => (
                <div key={k} className="list-item">
                    <span className="list-item-name">
                        {name}
                        <sub>{from + k}</sub>
                    </span>
                    <span>{formatValue(item)}</span>
                </div>
            ))}
            {value.length > SHOWN_ITEMS && (
                <div className="list-item list-item-more">and {(value.length - SHOWN_ITEMS).toLocaleString("en")} more</div>
            )}
        </div>
    );
};

// The settings for a new list card made for `name`, read as name_i over a
// Σ from 1 to 100: i from 1 to 100.
export const listFromHint = (hint) => {
    const from = Number.isInteger(hint && hint.from) ? hint.from : 1;
    let to = Number.isInteger(hint && hint.to) ? hint.to : from + DEFAULT_LIST.to - 1;
    if (to < from) to = from;
    if (to - from + 1 > MAX_LIST_ITEMS) to = from + MAX_LIST_ITEMS - 1;
    return { ...DEFAULT_LIST, index: (hint && hint.index) || DEFAULT_LIST.index, from, to };
};
