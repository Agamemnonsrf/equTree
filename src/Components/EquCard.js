import React from "react";
import { addStyles, EditableMathField, StaticMathField } from "react-mathquill";
import { usePointerDrag } from "../hooks/usePointerDrag";
import { MIN_CARD_SIZE } from "../lib/layout";
import { variableAt, variablesIn } from "../lib/mathHover";
import { Icon } from "./Icons";
import { InlineRename } from "./InlineRename";
import { DEFAULT_LIST } from "../lib/lists";
import { ListDrawer, ListName, ListSettings, ListValuesField, listFromHint } from "./ListControls";
import { RateHeader, RateStart } from "./RateControls";
import { DEFAULT_RATE } from "../lib/rates";
import { ResizeHandle } from "./ResizeHandle";
import { VarPopup, nameError } from "./VarPopup";

addStyles();

const OPERATOR_NAMES =
    "sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh " +
    "ln log exp max min gcd abs floor ceil round";

// Presses on these never start a card drag.
const INTERACTIVE = "button, input, select, textarea, .no-drag, .mq-editable-field";

const stopPropagation = (e) => e.stopPropagation();

// Ctrl/⌘+click on a card or plot adds it to the selection, or takes it out.
export const useModClickSelect = (id, actions) =>
    React.useCallback(
        (e) => {
            if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || e.target.closest(".link-port")) return;
            e.preventDefault();
            e.stopPropagation();
            if (document.activeElement && document.activeElement !== document.body) {
                document.activeElement.blur();
            }
            actions.toggleSelected(id);
        },
        [id, actions]
    );

const doneBlockedReason = (result) => {
    if (result.error) return result.error;
    if (result.unused) return "Its parent's equation doesn't use this variable";
    if (result.duplicate) return "Another card already defines this variable";
    if (result.strayLinks && result.strayLinks.length > 0) {
        return "It's linked to values its equation doesn't use";
    }
    return "A card further down the branch isn't solved yet";
};

const EquCardView = ({
    node,
    label,
    result,
    highlighted,
    autoFocus,
    linkState,
    groupDragging,
    selected,
    flash,
    request,
    calculus,
    actions,
}) => {
    const isRoot = node.parent === null;
    const locked = !node.editing;
    const anchorRef = React.useRef(null);
    const cardRef = React.useRef(null);
    const tabRef = React.useRef(null);
    const fieldRef = React.useRef(null);
    const [isNamingVar, setIsNamingVar] = React.useState(false);
    const [renaming, setRenaming] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);
    const [showItems, setShowItems] = React.useState(false);
    const isList = Boolean(node.list);
    const valuesList = isList && node.list.mode === "values";
    const isRate = Boolean(node.rate);
    const toggleOnModClick = useModClickSelect(node.id, actions);

    // the card's width as last laid out, which is where a resize starts from
    const lastWidthRef = React.useRef(null);

    // Report the card's (and its tab's) size so connectors and layout can
    // use it.
    React.useLayoutEffect(() => {
        const el = cardRef.current;
        const tab = tabRef.current;
        const report = () => {
            lastWidthRef.current = el.offsetWidth;
            actions.reportSize(node.id, el.offsetWidth, el.offsetHeight, tab.offsetWidth);
        };
        report();
        const observer = new ResizeObserver(report);
        observer.observe(el);
        observer.observe(tab);
        return () => observer.disconnect();
    }, [node.id, actions]);

    // When the result or the equation changes the card's width (a long value
    // like 0.0000021), ease to the new width instead of jumping. The card is
    // pinned at its old width and then let go to the new one with a short
    // CSS transition; connectors follow along through the size reports.
    React.useLayoutEffect(() => {
        const el = cardRef.current;
        const from = lastWidthRef.current;
        el.classList.remove("equ-card-resizing");
        el.style.width = "";
        const to = el.offsetWidth;
        if (from === null || Math.abs(to - from) < 1) return;

        el.style.width = `${from}px`;
        el.getBoundingClientRect(); // apply the old width before the transition starts
        el.classList.add("equ-card-resizing");
        el.style.width = `${to}px`;

        const settle = () => {
            el.classList.remove("equ-card-resizing");
            el.style.width = "";
        };
        const onEnd = (e) => {
            if (e.target === el && e.propertyName === "width") settle();
        };
        el.addEventListener("transitionend", onEnd);
        const fallback = setTimeout(settle, 400); // in case transitionend never fires
        return () => {
            el.removeEventListener("transitionend", onEnd);
            clearTimeout(fallback);
        };
    }, [result.display, result.error, node.latex, isList, valuesList, isRate, showItems]);

    // Keep touches on a card from panning the canvas; mouse presses are
    // stopped through onMouseDown below.
    React.useEffect(() => {
        const el = anchorRef.current;
        el.addEventListener("touchstart", stopPropagation);
        return () => el.removeEventListener("touchstart", stopPropagation);
    }, []);

    React.useEffect(() => {
        if (locked) setIsNamingVar(false);
    }, [locked]);

    // the right-click menu can ask for the new-variable panel or a rename
    React.useEffect(() => {
        if (!request) return;
        if (request.kind === "popup" && !locked) setIsNamingVar(true);
        if (request.kind === "rename") setRenaming(true);
        actions.clearCardRequest();
    }, [request, locked, actions]);

    // Dragging moves the card, or everything selected if it's selected;
    // Shift+drag moves it with everything below it (the whole tree, from a
    // root). Either way it's one undo step.
    const startDrag = usePointerDrag({
        onStart: (e) => {
            if (e.target.closest(INTERACTIVE)) return false;
            setDragging(true);
            actions.setMoving("drag", true);
            actions.beginGesture();
            const scale = actions.getScale();
            const ids = e.shiftKey ? actions.branchIds(node.id) : actions.selectionToDrag(node.id);
            if (!ids) return { scale, x: node.x, y: node.y };
            actions.setGroupDrag(ids);
            return { scale, starts: actions.positionsOf(ids) };
        },
        onMove: (dx, dy, e, start) => {
            const mx = dx / start.scale;
            const my = dy / start.scale;
            if (!start.starts) {
                actions.moveItem(node.id, start.x + mx, start.y + my);
                return;
            }
            const positions = {};
            Object.entries(start.starts).forEach(([id, p]) => {
                positions[id] = { x: p.x + mx, y: p.y + my };
            });
            actions.moveItems(positions);
        },
        onEnd: (e, start) => {
            setDragging(false);
            actions.setMoving("drag", false);
            actions.endGesture();
            if (start.starts) actions.setGroupDrag(null);
        },
    });

    // The plug on the tab: drag it onto another card to use this card's value
    // there as well. A card can feed any number of equations.
    const startLink = usePointerDrag({
        onStart: (e) => {
            actions.startLink(node.id, e.clientX, e.clientY);
            return {};
        },
        onMove: (dx, dy, e) => actions.updateLink(e.clientX, e.clientY),
        onEnd: () => actions.endLink(),
    });

    const canFinish = Boolean(result.subtreeOk);
    const finishRef = React.useRef();
    finishRef.current = () => {
        if (canFinish) actions.finishBranch(node.id);
    };

    // MathQuill only reads its config once, so it reaches the latest
    // handlers through refs.
    const mathConfig = React.useMemo(
        () => ({
            // calculus mode: typing int, sum, prod, partial, infty or lim makes the symbol
            autoCommands: `pi sqrt nthroot theta${calculus ? " int sum prod partial infty" : ""}`,
            autoOperatorNames: `${OPERATOR_NAMES}${calculus ? " lim" : ""}`,
            handlers: {
                edit: () => {
                    if (fieldRef.current) {
                        actions.setLatex(node.id, fieldRef.current.latex());
                    }
                },
                enter: () => finishRef.current(),
            },
        }),
        [node.id, actions, calculus]
    );

    // Clicks anywhere around the equation (not just on the typed math) put
    // the cursor in the field.
    const focusField = (e) => {
        if (locked || !fieldRef.current || e.target.closest(".mq-editable-field")) return;
        e.preventDefault();
        fieldRef.current.focus();
        fieldRef.current.moveToRightEnd();
    };

    const commitRename = (name) => {
        if (isRoot) actions.renameTree(node.treeId, name);
        else actions.renameNode(node.id, name);
        setRenaming(false);
    };

    const showProblemGlow =
        result.kind === "missing" || result.unused || result.duplicate;
    const cardClass = [
        "equ-card",
        "unselectable",
        locked ? "equ-card-locked" : "equ-card-editing",
        showProblemGlow && "equ-card-problem",
        highlighted && "equ-card-highlighted",
        linkState && `equ-card-link-${linkState}`,
        dragging && "equ-card-dragging",
        groupDragging && "equ-card-group-dragging",
        selected && "item-selected",
        flash && "item-flash",
    ]
        .filter(Boolean)
        .join(" ");

    // In a locked equation, the variable under the mouse lights up, along
    // with the card it comes from.
    const hoveredVariable = React.useRef(null);
    const clearVariableHover = React.useCallback(() => {
        if (!hoveredVariable.current) return;
        hoveredVariable.current.elements.forEach((el) => el.classList.remove("mq-var-hovered"));
        hoveredVariable.current = null;
        actions.setHoveredVariable(node.id, null);
    }, [actions, node.id]);
    const hoverVariable = (e) => {
        if (e.buttons !== 0) return;
        const found = variableAt(e.target, e.currentTarget);
        const current = hoveredVariable.current;
        if (found && current && found.elements[0] === current.elements[0]) return;
        clearVariableHover();
        if (found && actions.setHoveredVariable(node.id, found.name)) {
            found.elements.forEach((el) => el.classList.add("mq-var-hovered"));
            hoveredVariable.current = found;
        }
    };
    // unlocking (or a new equation) drops the hover
    React.useEffect(() => clearVariableHover, [locked, node.latex, clearVariableHover]);

    // A faint box marks each variable that comes from another card, as a
    // hint that hovering it shows which.
    const equationRef = React.useRef(null);
    const inputNamesKey = actions.inputNames(node.id).join();
    React.useEffect(() => {
        const root = equationRef.current;
        if (!locked || !root) return;
        const names = new Set(inputNamesKey.split(","));
        const marked = [];
        variablesIn(root)
            .filter((variable) => names.has(variable.name))
            .forEach(({ elements }) =>
                elements.forEach((el, i) => {
                    el.classList.add("mq-var-linked");
                    if (i === 0) el.classList.add("mq-var-first");
                    if (i === elements.length - 1) el.classList.add("mq-var-last");
                    marked.push(el);
                })
            );
        return () => marked.forEach((el) => el.classList.remove("mq-var-linked", "mq-var-first", "mq-var-last"));
    }, [locked, node.latex, inputNamesKey]);

    const renderResult = () => {
        if (result.display !== undefined && result.list) {
            return (
                <>
                    <span className="result-value">= {result.display}</span>
                    <button
                        className="list-toggle no-drag"
                        aria-expanded={showItems}
                        onClick={() => setShowItems((open) => !open)}
                    >
                        {result.list.rule
                            ? result.list.end === null
                                ? "∞ items"
                                : `${(result.list.end - result.list.from + 1).toLocaleString("en")} items`
                            : `${result.list.count.toLocaleString("en")} ${result.list.count === 1 ? "item" : "items"}`}
                        <span className="list-toggle-arrow">▾</span>
                    </button>
                </>
            );
        }
        if (result.display !== undefined && result.rateAt) {
            return (
                <>
                    <span className="result-value">= {result.display}</span>
                    <span className="rate-at">at {result.rateAt}</span>
                </>
            );
        }
        if (result.display !== undefined) {
            return <span className="result-value">= {result.display}</span>;
        }
        if (result.kind === "parse" || result.kind === "eval") {
            return (
                <span className="result-note result-note-error" role="alert">
                    <Icon name="warning" className="result-note-icon" />
                    <span>{result.error}</span>
                </span>
            );
        }
        if (result.kind === "child") {
            return (
                <span className="result-note">
                    <Icon name="clock" className="result-note-icon" />
                    <span>{result.error}</span>
                </span>
            );
        }
        return <span className="result-muted">= ?</span>;
    };

    return (
        <div
            className={`card-anchor ${isNamingVar || renaming || dragging ? "raised" : ""}`}
            ref={anchorRef}
            style={{ transform: `translate(${node.x}px, ${node.y}px)` }}
            onMouseDown={stopPropagation}
        >
            <div
                className={cardClass}
                ref={cardRef}
                data-id={node.id}
                style={{ minWidth: node.w || undefined, minHeight: node.h || undefined }}
                onPointerDownCapture={toggleOnModClick}
                onPointerDown={locked ? startDrag : undefined}
            >
                <div
                    className="equCard-varBox drag-handle"
                    ref={tabRef}
                    onPointerDown={locked ? undefined : startDrag}
                    onDoubleClick={() => setRenaming(true)}
                    // hovering the name highlights everything the card is computed from
                    onMouseEnter={(e) => e.buttons === 0 && actions.setHoveredCard(node.id)}
                    onMouseLeave={() => actions.setHoveredCard(null)}
                >
                    <Icon name={locked ? "lock" : "grip"} className="tab-icon" />
                    {renaming ? (
                        <InlineRename
                            initial={label}
                            validate={
                                isRoot
                                    ? undefined
                                    : (name) => nameError(name, actions.siblingNames(node.id))
                            }
                            onCommit={commitRename}
                            onCancel={() => setRenaming(false)}
                        />
                    ) : (
                        <>
                            <span className="tab-label">
                                {isList ? <ListName label={label} list={node.list} /> : label}
                            </span>
                            <button
                                className="tab-rename-btn"
                                onClick={() => setRenaming(true)}
                                title={isRoot ? "Rename tree" : `Rename ${label}`}
                                aria-label={isRoot ? "Rename tree" : `Rename ${label}`}
                            >
                                <Icon name="pencil" />
                            </button>
                        </>
                    )}
                    {result.unused && (
                        <span className="badge">
                            unused
                        </span>
                    )}
                    {result.duplicate && (
                        <span className="badge">
                            duplicate
                        </span>
                    )}
                    <span
                        className="link-port no-drag"
                        onPointerDown={startLink}
                        aria-label={`Drag onto another card to use ${label || "this"} there too`}
                    />
                </div>

                <div className="equ-card-body">
                    {isList && (
                        <ListSettings
                            node={node}
                            locked={locked}
                            count={result.list && result.list.count}
                            actions={actions}
                        />
                    )}
                    {valuesList ? (
                        <ListValuesField node={node} locked={locked} actions={actions} />
                    ) : (
                        <div className={`equ-field-container ${isRate ? "rate-row" : ""}`} onMouseDown={focusField}>
                            {isRate && <RateHeader node={node} locked={locked} actions={actions} />}
                            <div
                                ref={equationRef}
                                className={`equ-field ${locked ? "locked" : ""}`}
                                onMouseMove={locked ? hoverVariable : undefined}
                                onMouseLeave={locked ? clearVariableHover : undefined}
                            >
                                {locked ? (
                                    <StaticMathField className="equ-math">{node.latex}</StaticMathField>
                                ) : (
                                    <EditableMathField
                                        // MathQuill reads its config once, so a new mode needs a new field
                                        key={calculus ? "calculus" : "plain"}
                                        latex={node.latex}
                                        className="equ-math"
                                        config={mathConfig}
                                        mathquillDidMount={(field) => {
                                            fieldRef.current = field;
                                            if (autoFocus) field.focus();
                                        }}
                                    />
                                )}
                            </div>
                        </div>
                    )}

                    {isRate && <RateStart node={node} locked={locked} actions={actions} />}

                    <div className="result">{renderResult()}</div>
                    {result.list && <ListDrawer open={showItems} name={label} value={result.value} />}

                    {!locked && result.missing && result.missing.length > 0 && (
                        <div className="missing no-drag">
                            <span>Needs</span>
                            {result.missing.map((name) => {
                                const hint = result.listHints && result.listHints[name];
                                const list = hint && listFromHint(hint);
                                // a rate card's rule can use another rate card of the same name
                                const partner = isRate && actions.rateCardFor(node.id, name);
                                if (partner) {
                                    return (
                                        <span key={name} className="chip-split">
                                            <button
                                                className="chip chip-partner"
                                                aria-label={`Use the ${name} card: they'll change together`}
                                                title={`Use the ${name} card: they'll change together`}
                                                onClick={() => actions.link(partner, node.id, name)}
                                            >
                                                ↔ {name}
                                            </button>
                                            <button
                                                className="chip chip-remove"
                                                aria-label={`Remove ${name} from the equation`}
                                                onClick={() => actions.removeFromEquation(node.id, name)}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    );
                                }
                                return (
                                    <span key={name} className="chip-split">
                                        <button
                                            className="chip"
                                            aria-label={
                                                list
                                                    ? `Add ${name} as a list: one card for every ${name}_${list.index}`
                                                    : `Add a card for ${name}`
                                            }
                                            title={list ? `One card for every ${name}_${list.index}` : undefined}
                                            onClick={() => actions.addChild(node.id, name, list || undefined)}
                                        >
                                            + {name}
                                            {list && <sub>{list.index}</sub>}
                                        </button>
                                        <button
                                            className="chip chip-remove"
                                            aria-label={`Remove ${name} from the equation`}
                                            onClick={() => actions.removeFromEquation(node.id, name)}
                                        >
                                            ×
                                        </button>
                                    </span>
                                );
                            })}
                        </div>
                    )}

                </div>

                <div className="equ-card-actions">
                    {locked ? (
                        <button
                            key="edit"
                            className="icon-btn icon-pop"
                            onClick={() => actions.editNode(node.id)}
                            aria-label="Unlock to edit"
                        >
                            <Icon name="edit" />
                        </button>
                    ) : (
                        <button
                            key="done"
                            className="icon-btn icon-pop"
                            disabled={!canFinish}
                            onClick={() => finishRef.current()}
                            aria-label={canFinish ? "Done (Enter): lock this branch" : doneBlockedReason(result)}
                        >
                            <Icon name="check" />
                        </button>
                    )}
                    <span className="spacer" />
                    <button
                        className="icon-btn"
                        onClick={() => actions.addPlot(node.id)}
                        aria-label="Plot this equation"
                    >
                        <Icon name="chart" />
                    </button>
                    {!locked && !isRoot && (calculus || isRate) && (
                        <button
                            className={`icon-btn ${isRate ? "icon-btn-on" : ""}`}
                            onClick={() => actions.setRate(node.id, isRate ? null : DEFAULT_RATE)}
                            aria-pressed={isRate}
                            aria-label={
                                isRate
                                    ? "Make this a plain equation again"
                                    : `Define ${node.variable} by how fast it changes: d${node.variable}/dt = …`
                            }
                        >
                            <Icon name="rate" />
                        </button>
                    )}
                    {!locked && !isRoot && (
                        <button
                            className={`icon-btn ${isList ? "icon-btn-on" : ""}`}
                            onClick={() => actions.setList(node.id, isList ? null : DEFAULT_LIST)}
                            aria-pressed={isList}
                            aria-label={
                                isList
                                    ? "Make this a single value again"
                                    : `Make this a list: ${node.variable}_1 … ${node.variable}_n in one card`
                            }
                        >
                            <Icon name="list" />
                        </button>
                    )}
                    {!locked && !isRoot && (
                        <button
                            className="icon-btn"
                            onClick={() => actions.detachNode(node.id)}
                            aria-label="Disconnect into a tree of its own"
                        >
                            <Icon name="unlink" />
                        </button>
                    )}
                    {!locked && (
                        <button
                            className={`icon-btn plus-btn ${isNamingVar ? "open" : ""}`}
                            onClick={() => setIsNamingVar((open) => !open)}
                            aria-label={isNamingVar ? "Close" : "Add a variable"}
                            aria-expanded={isNamingVar}
                        >
                            <Icon name="plus" />
                        </button>
                    )}
                    {!locked && !isRoot && (
                        <button
                            className="icon-btn icon-btn-danger"
                            onClick={() => actions.confirmDeleteNode(node.id)}
                            aria-label={`Delete ${node.variable}`}
                        >
                            <Icon name="trash" />
                        </button>
                    )}
                </div>

                {isNamingVar && (
                    <VarPopup
                        nodeId={node.id}
                        label={label}
                        missing={result.missing}
                        actions={actions}
                        onClose={() => setIsNamingVar(false)}
                    />
                )}

                <ResizeHandle
                    targetRef={cardRef}
                    min={MIN_CARD_SIZE}
                    getScale={actions.getScale}
                    onResize={(w, h) => actions.resizeItem(node.id, w, h)}
                    onReset={() => actions.resizeItem(node.id, null, null)}
                    onStart={actions.beginGesture}
                    onEnd={actions.endGesture}
                />
            </div>
        </div>
    );
};

export const EquCard = React.memo(EquCardView);
