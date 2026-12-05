import React from "react";
import { Icon } from "./Icons";
import { InlineRename } from "./InlineRename";

// A row with a name that can be renamed (double-click or the pencil) and
// deleted (×), used for both canvases and trees.
const ListItem = ({
    name,
    detail,
    active,
    onSelect,
    onRename,
    onDelete,
    deleteTitle,
    canDelete = true,
    onMouseEnter,
    onMouseLeave,
}) => {
    const [renaming, setRenaming] = React.useState(false);

    return (
        <li
            className={`list-item ${active ? "active" : ""}`}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            onClick={() => !renaming && onSelect()}
        >
            <div className="list-item-text">
                {renaming ? (
                    <InlineRename
                        className="sidebar-rename"
                        initial={name}
                        onCommit={(value) => {
                            onRename(value);
                            setRenaming(false);
                        }}
                        onCancel={() => setRenaming(false)}
                    />
                ) : (
                    <span
                        className="list-item-name"
                        onDoubleClick={(e) => {
                            e.stopPropagation();
                            setRenaming(true);
                        }}
                    >
                        {name}
                    </span>
                )}
                {detail}
            </div>
            {!renaming && (
                <div className="list-item-buttons">
                    <button
                        className="list-item-button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setRenaming(true);
                        }}
                        title={`Rename ${name}`}
                        aria-label={`Rename ${name}`}
                    >
                        <Icon name="pencil" />
                    </button>
                    {canDelete && (
                        <button
                            className="list-item-button list-item-delete"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete();
                            }}
                            title={deleteTitle}
                            aria-label={deleteTitle}
                        >
                            <Icon name="close" />
                        </button>
                    )}
                </div>
            )}
        </li>
    );
};

// What the sidebar holds: canvases, view controls, trees and help. Shown at
// the side, or (popped out) in a panel that opens from the toolbar.
// Memoized and fed by props (rather than the shared context) so it doesn't
// re-render on every frame while cards are dragged.
export const SidebarSections = React.memo(function SidebarSections({
    canvases,
    activeCanvasId,
    trees,
    results,
    setHighlightedTreeId,
    actions,
}) {
    return (
        <>
            <section className="sidebar-section">
                <div className="section-head">
                    <h2>Canvases</h2>
                    <button className="btn btn-small" onClick={actions.addCanvas} title="Start a new, empty canvas">
                        + New
                    </button>
                </div>
                <ul className="item-list">
                    {canvases.map((canvas) => {
                        const count = canvas.trees;
                        return (
                            <ListItem
                                key={canvas.id}
                                name={canvas.name}
                                detail={
                                    <span className="list-item-detail">
                                        {count} {count === 1 ? "tree" : "trees"}
                                        {canvas.calculus && (
                                            <span className="calculus-badge" title="Calculus mode is on in this canvas">
                                                <Icon name="integral" />
                                                calculus
                                            </span>
                                        )}
                                    </span>
                                }
                                active={canvas.id === activeCanvasId}
                                onSelect={() => actions.switchCanvas(canvas.id)}
                                onRename={(name) => actions.renameCanvas(canvas.id, name)}
                                canDelete={canvases.length > 1}
                                deleteTitle={`Delete ${canvas.name}`}
                                onDelete={() => actions.confirmRemoveCanvas(canvas.id)}
                            />
                        );
                    })}
                </ul>
            </section>

            <section className="sidebar-section">
                <button className="btn btn-primary btn-block" onClick={actions.addTree}>
                    + Add New Tree
                </button>
            </section>

            <section className="sidebar-section sidebar-trees">
                <h2>Current Trees</h2>
                {trees.length === 0 ? (
                    <p className="sidebar-muted">No trees on this canvas yet.</p>
                ) : (
                    <ul className="item-list">
                        {trees.map((tree) => {
                            const result = results[tree.rootId] || {};
                            return (
                                <ListItem
                                    key={tree.id}
                                    name={tree.name}
                                    detail={
                                        <span
                                            className={`list-item-detail ${
                                                result.display === undefined ? "muted" : ""
                                            }`}
                                        >
                                            = {result.display !== undefined ? result.display : "?"}
                                        </span>
                                    }
                                    onMouseEnter={() => setHighlightedTreeId(tree.id)}
                                    onMouseLeave={() => setHighlightedTreeId(null)}
                                    onSelect={() => actions.focusTree(tree.id)}
                                    onRename={(name) => actions.renameTree(tree.id, name)}
                                    deleteTitle={`Delete ${tree.name}`}
                                    onDelete={() => actions.confirmRemoveTree(tree.id)}
                                />
                            );
                        })}
                    </ul>
                )}
            </section>

            <details className="sidebar-section sidebar-help">
                <summary>How it works</summary>
                <ol>
                    <li>Type an equation into a tree's root card.</li>
                    <li>
                        Every variable needs its own card. Click a <b>+ name</b> chip, or the{" "}
                        <b>+</b> button.
                    </li>
                    <li>
                        Values flow along the arrows, from each variable into the equation that uses
                        it, as you type.
                    </li>
                    <li>
                        Drag a card by its tab. Drag the <b>●</b> on a tab onto another card to use
                        its value there too (one card can feed many equations), or onto a plot
                        to draw it there. The × on a line's label cuts that connection.
                    </li>
                    <li>
                        <b>✓</b> or <b>Enter</b> locks a solved branch, and locked cards can be dragged
                        from anywhere. The pencil unlocks them.
                    </li>
                    <li>
                        <b>Shift+drag</b> a card to move it with everything below it; from a
                        root that moves the whole tree.
                    </li>
                    <li>
                        Hover a card's name to light up every card it's computed from. In a
                        locked card, hover a variable to find the card it comes from.
                    </li>
                    <li>
                        The chart button graphs an equation against one of its plain-number
                        inputs, with the others as "what if" sliders. Drop any card's{" "}
                        <b>●</b> onto a graph to draw it there too.
                        Drag a plot to pan it, scroll to zoom, double-click to fit.
                    </li>
                    <li>
                        Turn on <b>Select</b> in the toolbar (or press <b>S</b>), or hold{" "}
                        <b>Shift</b>, and drag on the empty canvas to select several cards (
                        <b>Ctrl+click</b> adds one). Drag them together, copy them with{" "}
                        <b>Ctrl+C</b> and paste at the mouse with <b>Ctrl+V</b>, on any canvas.
                        Right-click a root to copy its whole tree.
                    </li>
                    <li>
                        Right-click (or long-press) a card, plot or the canvas for more actions.{" "}
                        <b>Ctrl+Z</b> undoes, <b>Ctrl+Y</b> redoes.
                    </li>
                    <li>Double-click any name to rename it. Drag a card's corner to resize it.</li>
                </ol>
                <p className="sidebar-muted">
                    Supports fractions, roots, powers, |x|, trig, ln/log, π and e. Everything is saved
                    in this browser.
                </p>
            </details>
        </>
    );
});

// The sidebar docked at the side. Hiding it slides it away first, and when
// it comes back (`entering`) it slides in; while sliding it floats over the
// canvas, which already has its final width, so only a transform animates.
// On a phone (`drawer`) it slides over the canvas instead, above a shade
// that closes it when tapped.
export const SideBar = React.memo(function SideBar({ onPopOut, onHide, entering, onEntered, drawer, ...sections }) {
    const [closing, setClosing] = React.useState(false);
    const aside = (
        <aside
            className={`sidebar ${drawer ? "sidebar-drawer" : ""} ${closing ? "is-closing" : entering ? "is-opening" : ""}`}
            onAnimationEnd={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.animationName === "sidebar-slide-out") onHide();
                if (e.animationName === "sidebar-slide-in") onEntered();
            }}
        >
            <div className="sidebar-header">
                <img src={`${process.env.PUBLIC_URL}/equtree.png`} alt="" />
                <h1>EquTree</h1>
                <div className="sidebar-header-buttons">
                    <button
                        className="icon-btn"
                        onClick={onPopOut}
                        title="Pop out into the toolbar"
                        aria-label="Pop out into the toolbar"
                    >
                        <Icon name="popout" />
                    </button>
                    <button
                        className="icon-btn"
                        onClick={() => setClosing(true)}
                        title="Hide the sidebar"
                        aria-label="Hide the sidebar"
                    >
                        <Icon name="collapse" />
                    </button>
                </div>
            </div>
            <div className="sidebar-scroll">
                <SidebarSections {...sections} />
            </div>
        </aside>
    );
    if (!drawer) return aside;
    return (
        <>
            <div
                className={`sidebar-shade ${closing ? "is-closing" : ""}`}
                onClick={() => setClosing(true)}
                aria-hidden="true"
            />
            {aside}
        </>
    );
});
