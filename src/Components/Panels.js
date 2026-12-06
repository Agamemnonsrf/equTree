import React from "react";
import { useFloating } from "./Floating";
import { Icon } from "./Icons";
import { nodeLabel } from "../lib/tree";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl+";
const REDO_KEY = isMac ? "⌘⇧Z" : "Ctrl+Y";

// The right-click menu is the canvas's; over the toolbar the browser's own
// menu shows instead.
const keepOwnMenu = (e) => e.stopPropagation();

const ToolButton = ({ icon, label, pressed, className = "", ...rest }) => (
    <button
        className={`tool-btn ${label ? "tool-btn-labelled" : ""} ${pressed ? "on" : ""} ${className}`}
        aria-pressed={pressed === undefined ? undefined : pressed}
        aria-label={rest.title}
        {...rest}
    >
        <Icon name={icon} />
        {label && <span>{label}</span>}
    </button>
);

// ---------- Toolbar ----------

const PANEL_TITLES = {
    sidebar: "EquTree",
    search: "Find a card",
    appearance: "Appearance",
    guide: "Calculus guide",
};
const PANEL_ICONS = { search: "search", appearance: "palette", guide: "integral" };

// Undo and redo, selection mode, calculus mode and the view (zoom, fit, tidy,
// minimap), floating over the canvas,
// with panels that open from it: search, appearance, the calculus guide and
// (popped out) the sidebar. One panel is open at a time; it hangs below the
// toolbar, or above it when the toolbar is low on the screen, and moves with
// it. Minimized, the toolbar is just its handle and a button to open it.
export const CanvasToolbar = ({
    history,
    selectMode,
    calculus,
    minimized,
    panel,
    sidebar,
    sidebarContent,
    settings,
    scale,
    showMinimap,
    compact,
    doc,
    results,
    actions,
}) => {
    const { ref, style, startDrag, position, area } = useFloating("equtree:toolbar-position", () => ({
        x: 14,
        y: 14,
    }));
    const toggle = (name) => actions.setPanel(panel === name ? null : name);
    const floatingSidebar = sidebar.placement === "floating";
    const available = {
        sidebar: floatingSidebar,
        search: true,
        appearance: true,
        guide: calculus,
    };
    const open = !minimized && panel && available[panel] ? panel : null;

    // which way the panel opens, and how much room it has there
    const el = ref.current;
    const height = el ? el.offsetHeight : 44;
    const width = el ? el.offsetWidth : 300;
    const below = !position || position.y + height / 2 <= area.height / 2;
    const alignRight = Boolean(position) && position.x + width / 2 > area.width / 2;
    const room = !position
        ? 480
        : below
        ? area.height - position.y - height - 22
        : position.y - 22;

    return (
        <div
            ref={ref}
            style={style}
            className={`floating-ui floating-toolbar ${minimized ? "is-minimized" : ""}`}
            role="toolbar"
            aria-label="Canvas tools"
            onContextMenu={keepOwnMenu}
        >
            <span className="toolbar-grip" onPointerDown={startDrag} title="Drag to move">
                <Icon name="grip" />
            </span>
            {floatingSidebar ? (
                <button
                    className={`tool-btn tool-btn-labelled tool-btn-logo ${open === "sidebar" ? "on" : ""}`}
                    onClick={() => toggle("sidebar")}
                    aria-pressed={open === "sidebar"}
                    title="Canvases, view, trees and help"
                >
                    <img src={`${process.env.PUBLIC_URL}/favicon.png`} alt="" />
                    <span>EquTree</span>
                </button>
            ) : (
                !sidebar.open && <ToolButton icon="sidebar" title="Show the sidebar" onClick={actions.showSidebar} />
            )}
            {!minimized && (
                <>
                    <ToolButton
                        icon="undo"
                        title={`Undo (${MOD}Z)`}
                        disabled={!history.canUndo}
                        onClick={actions.undo}
                    />
                    <ToolButton
                        icon="redo"
                        title={`Redo (${REDO_KEY})`}
                        disabled={!history.canRedo}
                        onClick={actions.redo}
                    />
                    <span className="toolbar-divider" />
                    <ToolButton
                        icon="select"
                        label={compact ? undefined : "Select"}
                        pressed={selectMode}
                        title="Selection mode (S): drag on the empty canvas to select cards (or hold Shift any time). Drag with the middle button to pan."
                        onClick={actions.toggleSelectMode}
                    />
                    {/* the calculus guide sits inside the calculus button, since it
                        only applies (and only shows) in calculus mode */}
                    <span className={`tool-split ${calculus ? "on" : ""}`}>
                        <ToolButton
                            icon="integral"
                            label={compact ? undefined : "Calculus"}
                            pressed={calculus}
                            className="tool-btn-calculus"
                            title={
                                calculus
                                    ? "Calculus mode is on for this canvas: click to turn it off"
                                    : "Calculus mode: derivatives, integrals, sums and limits in this canvas"
                            }
                            onClick={actions.toggleCalculus}
                        />
                        {calculus && (
                            <ToolButton
                                icon="book"
                                pressed={open === "guide"}
                                className="tool-btn-guide"
                                title="Calculus guide: what to type for derivatives, integrals, sums and limits"
                                onClick={() => toggle("guide")}
                            />
                        )}
                    </span>
                    <span className="toolbar-divider" />
                    {/* on a phone, pinch to zoom */}
                    {!compact && (
                        <>
                            <ToolButton icon="zoom-out" title="Zoom out" onClick={actions.zoomOut} />
                            <button className="tool-btn tool-btn-zoom" onClick={actions.resetZoom} title="Back to 100%">
                                {Math.round(scale * 100)}%
                            </button>
                            <ToolButton icon="zoom-in" title="Zoom in" onClick={actions.zoomIn} />
                        </>
                    )}
                    <ToolButton icon="fit" title="Fit all" onClick={actions.fitAll} />
                    <ToolButton icon="tidy" title="Tidy layout: arrange every tree neatly" onClick={actions.tidy} />
                    {!compact && (
                        <ToolButton
                            icon="map"
                            pressed={showMinimap}
                            title={showMinimap ? "Hide the minimap" : "Show the minimap"}
                            onClick={actions.toggleMinimap}
                        />
                    )}
                    <span className="toolbar-divider" />
                    <ToolButton
                        icon="search"
                        pressed={open === "search"}
                        title="Find a card"
                        onClick={() => toggle("search")}
                    />
                    <ToolButton
                        icon="palette"
                        pressed={open === "appearance"}
                        title="Appearance: theme, background and lines"
                        onClick={() => toggle("appearance")}
                    />
                </>
            )}
            <ToolButton
                icon={minimized ? "expand" : "minimize"}
                className="tool-btn-small"
                title={minimized ? "Open the toolbar" : "Minimize the toolbar"}
                onClick={actions.toggleToolbar}
            />

            {open && (
                <div
                    className={`toolbar-panel toolbar-panel-${open} ${below ? "opens-below" : "opens-above"} ${
                        alignRight ? "align-right" : ""
                    }`}
                    style={{ maxHeight: Math.max(160, room) }}
                >
                    <div className="toolbar-panel-head">
                        {open === "sidebar" ? (
                            <img className="toolbar-panel-logo" src={`${process.env.PUBLIC_URL}/favicon.png`} alt="" />
                        ) : (
                            <Icon name={PANEL_ICONS[open]} className="toolbar-panel-icon" />
                        )}
                        <span className="toolbar-panel-title">{PANEL_TITLES[open]}</span>
                        {open === "sidebar" && (
                            <ToolButton
                                icon="dock"
                                className="tool-btn-small"
                                title="Dock to the side"
                                onClick={actions.dockSidebar}
                            />
                        )}
                        <ToolButton
                            icon="close"
                            className="tool-btn-small"
                            title="Close"
                            onClick={() => actions.setPanel(null)}
                        />
                    </div>
                    <div className="toolbar-panel-body">
                        {open === "sidebar" && sidebarContent}
                        {open === "search" && <SearchPanel doc={doc} results={results} actions={actions} />}
                        {open === "appearance" && <AppearanceSettings settings={settings} setSettings={actions.setSettings} />}
                        {open === "guide" && <CalculusGuide />}
                    </div>
                </div>
            )}
        </div>
    );
};

// ---------- Search ----------

const KIND_NAMES = { tree: "tree", card: "card", plot: "plot" };

// The part of `text` that matched, in bold.
const Highlighted = ({ text, query }) => {
    const at = query ? text.toLowerCase().indexOf(query) : -1;
    if (at < 0) return text;
    return (
        <>
            {text.slice(0, at)}
            <mark>{text.slice(at, at + query.length)}</mark>
            {text.slice(at + query.length)}
        </>
    );
};

// Every card and plot on the canvas, filtered by name as you type;
// clicking one, or Enter, takes the view there.
const SearchPanel = ({ doc, results, actions }) => {
    const [query, setQuery] = React.useState("");
    const [active, setActive] = React.useState(0);
    const listRef = React.useRef(null);

    const treeName = (treeId) => (doc.trees.find((t) => t.id === treeId) || {}).name || "";
    const items = [
        ...Object.values(doc.nodes).map((node) => ({
            id: node.id,
            label: nodeLabel(doc, node.id) || "",
            kind: node.parent === null ? "tree" : "card",
            where: node.parent === null ? "" : treeName(node.treeId),
            value: (results[node.id] || {}).display,
        })),
        ...Object.values(doc.plots).map((plot) => {
            const target = doc.nodes[plot.targetId];
            return {
                id: plot.id,
                label: `Plot of ${nodeLabel(doc, plot.targetId) || ""}`,
                kind: "plot",
                where: target ? treeName(target.treeId) : "",
            };
        }),
    ];

    const q = query.trim().toLowerCase();
    const shown = items
        .filter((item) => !q || item.label.toLowerCase().includes(q))
        .sort((a, b) => {
            // names starting with what was typed first, then by tree and name
            const rank = (item) => (q && item.label.toLowerCase().startsWith(q) ? 0 : 1);
            return (
                rank(a) - rank(b) ||
                (a.where || a.label).localeCompare(b.where || b.label) ||
                a.label.localeCompare(b.label)
            );
        });
    const current = Math.min(active, Math.max(0, shown.length - 1));

    React.useEffect(() => {
        const row = listRef.current && listRef.current.children[current];
        if (row) row.scrollIntoView({ block: "nearest" });
    }, [current]);

    const onKeyDown = (e) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive(Math.min(current + 1, shown.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive(Math.max(current - 1, 0));
        } else if (e.key === "Enter" && shown[current]) {
            actions.focusItem(shown[current].id);
        } else if (e.key === "Escape") {
            actions.setPanel(null);
        }
    };

    return (
        <div className="search-panel">
            <div className="search-field">
                <Icon name="search" />
                <input
                    autoFocus
                    value={query}
                    placeholder="Type a name…"
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setActive(0);
                    }}
                    onKeyDown={onKeyDown}
                    aria-label="Find a card"
                />
            </div>
            {shown.length === 0 ? (
                <p className="search-empty">{items.length === 0 ? "This canvas is empty." : `Nothing called "${query}".`}</p>
            ) : (
                <ul className="search-results" ref={listRef} role="listbox">
                    {shown.map((item, i) => (
                        <li
                            key={item.id}
                            role="option"
                            aria-selected={i === current}
                            className={i === current ? "active" : ""}
                            onMouseEnter={() => setActive(i)}
                            onClick={() => actions.focusItem(item.id)}
                        >
                            <span className={`search-kind search-kind-${item.kind}`}>
                                {item.kind === "plot" ? <Icon name="chart" /> : KIND_NAMES[item.kind]}
                            </span>
                            <span className="search-text">
                                <span className="search-label">
                                    <Highlighted text={item.label} query={q} />
                                </span>
                                {(item.where || item.value !== undefined) && (
                                    <span className="search-detail">
                                        {item.where}
                                        {item.where && item.value !== undefined && " · "}
                                        {item.value !== undefined && `= ${item.value}`}
                                    </span>
                                )}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

// ---------- Calculus guide ----------

const Keys = ({ children }) => <kbd>{children}</kbd>;

// What to type for each kind of calculus (calculus mode only).
const CalculusGuide = () => (
    <>
        <p className="guide-intro">Type these into any equation on this canvas.</p>
        <dl className="guide-list">
            <dt>Derivative</dt>
            <dd>
                <Keys>d/dx</Keys>, then <Keys>→</Keys> and what to differentiate. Or{" "}
                <Keys>dΦ/dt</Keys> to differentiate the card Φ. It's taken at the value of the card
                named x (or t), with everything in between worked out again.
            </dd>
            <dt>Higher derivatives</dt>
            <dd>
                <Keys>d^2/dx^2</Keys>, any order, even a letter: <Keys>d^n/dx^n</Keys> inside a Σ or a
                list. They're exact, worked out through the cards in between. <Keys>partial</Keys> writes ∂.
                Brackets right after dⁿf/dxⁿ say where to take it: <Keys>(a)</Keys> means at x = a.
            </dd>
            <dt>Integral</dt>
            <dd>
                <Keys>int</Keys>, the lower limit, <Keys>↑</Keys> the upper limit, <Keys>→</Keys>{" "}
                the integrand, ending with <Keys>dx</Keys>. Limits can be <Keys>infty</Keys>.
            </dd>
            <dt>Sum and product</dt>
            <dd>
                <Keys>sum</Keys> or <Keys>prod</Keys>, <Keys>n=1</Keys> below, <Keys>↑</Keys> the
                end. Sums can run to <Keys>infty</Keys>.
            </dd>
            <dt>Sum over many values</dt>
            <dd>
                <Keys>sum</Keys>, <Keys>i=1</Keys>, <Keys>↑</Keys> <Keys>100</Keys>, <Keys>→</Keys>{" "}
                <Keys>x_i</Keys>, then click <Keys>+ x</Keys>: one list card stands for every xᵢ.
                Give it a rule in i (like <Keys>i^2</Keys>), worked out for each item the sum reads, or
                paste the values. Any card can become a
                list with its list button; read items as <Keys>x_3</Keys> or <Keys>x_{"{"}i+1{"}"}</Keys>.
            </dd>
            <dt>Limit</dt>
            <dd>
                <Keys>lim</Keys>, <Keys>_</Keys>, <Keys>x-&gt;0</Keys> (or <Keys>x-&gt;infty</Keys>),{" "}
                <Keys>→</Keys>, then the expression.
            </dd>
            <dt>Differential equations</dt>
            <dd>
                Click a card's rate button to write how fast it changes instead of what it is: dx/dt ={" "}
                <Keys>-y</Keys>, starting at x(0) = <Keys>1</Keys>. Rate cards can use each other (with{" "}
                <Keys>↔</Keys> for the one that loops back), and a card t says how long to run. Plot
                against t, or pick another rate card as the x-axis to see the path (a phase portrait).
            </dd>
        </dl>
        <div className="guide-example">
            <span className="guide-example-title">Example: Faraday's law</span>
            <span>
                EMF = <Keys>-N dΦ/dt</Keys>, with a card Φ = <Keys>B·A·cos(ωt)</Keys> that has a card t.
            </span>
        </div>
        <p className="guide-note">
            Results are worked out numerically, to about 7 to 10 digits. The variable of ∫, Σ or lim
            (the x in dx) needs no card of its own.
        </p>
    </>
);

// ---------- Appearance ----------

const BACKGROUNDS = [
    ["grid", "Grid"],
    ["blueprint", "Blueprint"],
    ["dots", "Dots"],
    ["paper", "Graph paper"],
];

const THEMES = [
    ["light", "Light", "sun"],
    ["system", "Auto", "monitor"],
    ["dark", "Dark", "moon"],
];

const LINE_OPTIONS = [
    {
        key: "lineWidth",
        label: "Thickness",
        options: [
            ["thin", "Thin"],
            ["normal", "Normal"],
            ["bold", "Bold"],
        ],
    },
    {
        key: "lineShape",
        label: "Shape",
        options: [
            ["curved", "Curved"],
            ["angled", "Angled"],
            ["straight", "Straight"],
        ],
    },
    {
        key: "arrowHead",
        label: "Arrows",
        options: [
            ["triangle", "Solid"],
            ["open", "Open"],
            ["dot", "Dot"],
        ],
    },
    {
        key: "lineFlow",
        label: "Motion",
        options: [
            ["dots", "Dots"],
            ["dashes", "Dashes"],
            ["off", "Still"],
        ],
    },
];

const Segmented = ({ label, value, options, onChange }) => (
    <div className="segmented segmented-small" role="radiogroup" aria-label={label}>
        {options.map(([option, text, icon]) => (
            <button
                key={option}
                role="radio"
                aria-checked={value === option}
                className={value === option ? "on" : ""}
                onClick={() => onChange(option)}
            >
                {icon && <Icon name={icon} className="segmented-icon" />}
                {text}
            </button>
        ))}
    </div>
);

// How this canvas looks: theme, background and lines. Saved with the canvas.
const AppearanceSettings = ({ settings, setSettings }) => (
    <>
        <div className="appearance-group">
            <span className="appearance-label">Theme</span>
            <Segmented label="Theme" value={settings.theme} options={THEMES} onChange={(theme) => setSettings({ theme })} />
        </div>
        <div className="appearance-group">
            <span className="appearance-label">Background</span>
            <div className="background-swatches" role="radiogroup" aria-label="Background">
                {BACKGROUNDS.map(([value, label]) => (
                    <button
                        key={value}
                        role="radio"
                        aria-checked={settings.background === value}
                        className={`background-swatch ${settings.background === value ? "on" : ""}`}
                        onClick={() => setSettings({ background: value })}
                        title={label}
                    >
                        <span className="background-preview canvas-background" data-background={value} />
                        <span className="background-name">{label}</span>
                    </button>
                ))}
            </div>
        </div>
        <div className="appearance-group">
            <span className="appearance-label">Lines</span>
            {LINE_OPTIONS.map(({ key, label, options }) => (
                <div className="appearance-row" key={key}>
                    <span>{label}</span>
                    <Segmented
                        label={label}
                        value={settings[key]}
                        options={options}
                        onChange={(value) => setSettings({ [key]: value })}
                    />
                </div>
            ))}
        </div>
        <p className="guide-note">Saved with this canvas.</p>
    </>
);
