import React from "react";
import { normalizeRate } from "../lib/rates";
import { SettingField } from "./ListControls";

// The parts of a rate card (see lib/rates.js) around its rule, written the
// way the maths is: dx/dt = [rule] above, x(0) = 1 below. The time letter,
// the start time and the starting value can be changed in place.

const INDEX_NAME = /^[a-zA-Z][a-zA-Z0-9]*$/;
const parseLetter = (text) => (INDEX_NAME.test(text.trim()) ? text.trim() : null);
const parseNumber = (text) => (/^\s*-?(\d+\.?\d*|\.\d+)(e-?\d+)?\s*$/i.test(text) ? Number(text) : null);

const Fraction = ({ top, bottom }) => (
    <span className="rate-fraction">
        <span className="rate-fraction-top">{top}</span>
        <span className="rate-fraction-bottom">{bottom}</span>
    </span>
);

export const RateHeader = ({ node, locked, actions }) => {
    const rate = normalizeRate(node.rate);
    const name = node.variable || "x";
    const letter = locked ? (
        rate.time
    ) : (
        <SettingField
            value={rate.time}
            parse={parseLetter}
            onChange={(time) => actions.setRate(node.id, { time })}
            label={`The letter for time (d${name}/d${rate.time})`}
            width="1.8em"
        />
    );
    return (
        <div className={`rate-header ${locked ? "" : "no-drag"}`}>
            <Fraction
                top={<>d<i>{name}</i></>}
                bottom={<>d{locked ? <i>{letter}</i> : letter}</>}
            />
            <span className="rate-equals">=</span>
        </div>
    );
};

// x(0) = 1: the starting value can be a number or use other cards (2a).
export const RateStart = ({ node, locked, actions }) => {
    const rate = normalizeRate(node.rate);
    const name = node.variable || "x";
    if (locked) {
        return (
            <div className="rate-start rate-start-locked">
                <i>{name}</i>({rate.start}) = {rate.initial || "?"}
            </div>
        );
    }
    return (
        <div className="rate-start no-drag">
            <i className="rate-name">{name}</i>
            <span>(</span>
            <SettingField
                value={rate.start}
                parse={parseNumber}
                onChange={(start) => actions.setRate(node.id, { start })}
                label={`The ${rate.time} where ${name} starts`}
                width="2.4em"
            />
            <span>) =</span>
            <input
                className={`list-field rate-initial ${rate.initial.trim() ? "" : "list-field-bad"}`}
                value={rate.initial}
                size={Math.max(3, rate.initial.length + 1)}
                spellCheck={false}
                placeholder="?"
                aria-label={`${name}'s starting value: a number, or other cards like 2a`}
                title={`${name}'s starting value: a number, or other cards like 2a`}
                onChange={(e) => actions.setRate(node.id, { initial: e.target.value })}
            />
        </div>
    );
};
