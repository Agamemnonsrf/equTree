import React from "react";
import uuid from "react-uuid";
import { Canvas } from "./Components/Canvas";
import { SideBar, SidebarSections } from "./Components/SideBar";
import "./App.css";
import { Context } from "./context/context";
import { useAppState, docReducer, getSubtreeIds, getTreeIds, VARIABLE_NAME } from "./hooks/useTree";
import { useTheme } from "./hooks/useTheme";
import { usePreference } from "./hooks/usePreference";
import { COMPACT_QUERY, useMediaQuery } from "./hooks/useMediaQuery";
import { evaluateAll, setCalculusMode } from "./lib/evaluate";
import { defaultPlotFor } from "./lib/plot";
import { removeVariable } from "./lib/latexEdit";
import { copyItems, pasteClip } from "./lib/clipboard";
import { ConfirmDialog } from "./Components/ConfirmDialog";
import { canFeed, consumersOf, dependencyIds, inputsOf, nodeLabel } from "./lib/tree";
import {
    allItemIds,
    boundingBox,
    boxOf,
    childPosition,
    DEFAULT_PLOT_SIZE,
    DEFAULT_SIZE,
    MIN_SCALE,
    newTreePosition,
    plotPosition,
    TAB_HEIGHT,
    tidyLayout,
    withPositions,
} from "./lib/layout";

const sameResult = (a, b) =>
    Boolean(a && b) &&
    a.display === b.display &&
    a.error === b.error &&
    a.kind === b.kind &&
    a.unused === b.unused &&
    a.duplicate === b.duplicate &&
    a.ok === b.ok &&
    a.subtreeOk === b.subtreeOk &&
    (a.missing || []).join() === (b.missing || []).join() &&
    (a.strayLinks || []).join() === (b.strayLinks || []).join() &&
    a.listSig === b.listSig &&
    a.rateAt === b.rateAt &&
    JSON.stringify(a.listHints || {}) === JSON.stringify(b.listHints || {}) &&
    (a.unusedInputs || []).map((i) => i.id).join() ===
        (b.unusedInputs || []).map((i) => i.id).join();

// Everything about the cards that affects the math, but not where they sit,
// so dragging a card doesn't re-evaluate every equation.
const mathKeyOf = (nodes) =>
    Object.values(nodes)
        .map(
            (n) =>
                `${n.id}|${n.variable}|${n.latex}|${n.children.join(",")}|${(n.links || [])
                    .map((l) => `${l.id}:${l.variable}`)
                    .join(",")}|${n.list ? JSON.stringify(n.list) : ""}|${n.formerIndex || ""}|${n.rate ? JSON.stringify(n.rate) : ""}`
        )
        .join(";");

const uniqueName = (taken, base) => {
    let n = taken.length + 1;
    while (taken.includes(`${base} ${n}`)) n++;
    return `${base} ${n}`;
};

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl+";

const NO_SELECTION = new Set();

// The copied cards and plots, kept in local storage so they can be pasted
// into another canvas, another tab, or after a reload.
const CLIPBOARD_KEY = "equtree:clipboard";
let clipboard;
const readClipboard = () => {
    if (clipboard === undefined) {
        try {
            const saved = JSON.parse(window.localStorage.getItem(CLIPBOARD_KEY));
            clipboard = saved && Array.isArray(saved.nodes) && Array.isArray(saved.plots) ? saved : null;
        } catch (err) {
            clipboard = null;
        }
    }
    return clipboard;
};
const writeClipboard = (clip) => {
    clipboard = clip;
    try {
        window.localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(clip));
    } catch (err) {}
};
// another tab may have copied something since
if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
        if (e.key === CLIPBOARD_KEY) clipboard = undefined;
    });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const describeItems = (cards, plots) =>
    [cards > 0 && plural(cards, "card"), plots > 0 && plural(plots, "plot")].filter(Boolean).join(" and ");

// Typing somewhere: the keys belong to the text (MathQuill types into a
// hidden textarea).
const isTyping = (target) =>
    Boolean(target) &&
    (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);

function App() {
    const [app, dispatch, history] = useAppState();
    const doc = app.docs[app.activeId];
    // calculus mode, theme, background and lines belong to each canvas
    const { settings } = doc;
    const calculus = settings.calculus;
    useTheme(settings.theme);
    // the sidebar sits at the side or floats over the canvas, and can be hidden
    const [sidebarPlacement, setSidebarPlacement] = usePreference("equtree:sidebar", "docked", ["docked", "floating"]);
    const [sidebarOpen, setSidebarOpen] = usePreference("equtree:sidebar-open", "open", ["open", "closed"]);
    // On a phone the docked sidebar is a drawer over the canvas instead,
    // closed until it's asked for.
    const compact = useMediaQuery(COMPACT_QUERY);
    const [drawerOpen, setDrawerOpen] = React.useState(false);
    // the docked sidebar slides in when it's shown again
    const [sidebarEntering, setSidebarEntering] = React.useState(false);
    // the floating toolbar can be minimized; one of its panels can be open
    // (search isn't reopened on the next visit)
    const [toolbarState, setToolbarState] = usePreference("equtree:toolbar", "open", ["open", "minimized"]);
    const [toolbarPanel, setToolbarPanel] = usePreference("equtree:toolbar-panel", "none", [
        "none",
        "sidebar",
        "appearance",
        "guide",
    ]);
    // a card or plot found with search glows for a moment
    const [flashId, setFlashId] = React.useState(null);
    // in selection mode a plain drag on the empty canvas selects (Shift+drag always does)
    const [selectMode, setSelectMode] = React.useState(false);
    // calculus notation is read only in calculus mode (see lib/evaluate.js)
    setCalculusMode(calculus);

    // Results that didn't change keep their old object, so memoized cards
    // whose result is unchanged skip re-rendering.
    const previousResults = React.useRef({});
    const { trees, nodes } = doc;
    const mathKey = mathKeyOf(nodes);
    const results = React.useMemo(() => {
        const fresh = evaluateAll({ trees, nodes });
        const previous = previousResults.current;
        Object.keys(fresh).forEach((id) => {
            if (sameResult(fresh[id], previous[id])) fresh[id] = previous[id];
        });
        previousResults.current = fresh;
        return fresh;
        // `nodes` changes on every drag; mathKey only when the math does
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [trees, mathKey, calculus]);

    const [sizes, setSizes] = React.useState({});
    const [scale, setScale] = React.useState(1);
    const [viewport, setViewport] = React.useState({ w: 0, h: 0 });
    const [highlightedTreeId, setHighlightedTreeId] = React.useState(null);
    const [minimapPreference, setMinimapPreference] = usePreference("equtree:minimap", "on", ["on", "off"]);
    // no room for the minimap on a phone
    const showMinimap = minimapPreference === "on" && !compact;
    const [autoFocusId, setAutoFocusId] = React.useState(null);
    const [linkDrag, setLinkDrag] = React.useState(null);
    const [connectRequest, setConnectRequest] = React.useState(null);
    // cards moving together while one of them is Shift-dragged
    const [groupDrag, setGroupDrag] = React.useState(null);
    // asks a card to open its new-variable panel or start renaming
    const [cardRequest, setCardRequest] = React.useState(null);
    const [contextMenu, setContextMenu] = React.useState(null);
    // { title, message, confirmLabel, onConfirm } while asking before a delete
    const [confirmDialog, setConfirmDialog] = React.useState(null);
    const [hoveredCardId, setHoveredCardId] = React.useState(null);
    // the card a hovered variable in a locked equation comes from
    const [hoveredSourceId, setHoveredSourceId] = React.useState(null);
    // cards and plots picked with the selection rectangle or Ctrl+click
    const [selection, setSelection] = React.useState(NO_SELECTION);
    // a short message at the bottom of the canvas ("Copied 3 cards")
    const [notice, setNotice] = React.useState(null);
    const transformRef = React.useRef(null);
    const canvasRef = React.useRef(null);
    // where the mouse last was over the canvas, for pasting there
    const pointerRef = React.useRef(null);

    // Hovering a card's name tab highlights every card its value is computed
    // from, down to the leaves; hovering a tree in the sidebar does the same
    // for its root, including cards from other trees whose values it uses.
    // Hovering a variable in a locked equation highlights just the card it
    // comes from (and the line between them).
    const highlightedIds = React.useMemo(() => {
        if (hoveredCardId && hoveredSourceId && nodes[hoveredSourceId]) {
            return new Set([hoveredCardId, hoveredSourceId]);
        }
        if (hoveredCardId && nodes[hoveredCardId]) {
            return new Set(dependencyIds(nodes, hoveredCardId));
        }
        const tree = trees.find((t) => t.id === highlightedTreeId);
        return tree && nodes[tree.rootId] ? new Set(dependencyIds(nodes, tree.rootId)) : null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hoveredCardId, hoveredSourceId, highlightedTreeId, trees, mathKey]);

    // Actions read the latest state through refs so they can stay stable,
    // which lets memoized cards ignore unrelated updates.
    const latest = React.useRef();
    latest.current = { app, doc, sizes, viewport, showMinimap, results, linkDrag, history, selection, compact };

    React.useEffect(() => {
        const el = canvasRef.current;
        const observer = new ResizeObserver(() =>
            setViewport({ w: el.clientWidth, h: el.clientHeight })
        );
        observer.observe(el);
        const track = (e) => {
            pointerRef.current = { x: e.clientX, y: e.clientY };
        };
        const leave = () => {
            pointerRef.current = null;
        };
        el.addEventListener("pointermove", track);
        el.addEventListener("pointerleave", leave);
        return () => {
            observer.disconnect();
            el.removeEventListener("pointermove", track);
            el.removeEventListener("pointerleave", leave);
        };
    }, []);

    React.useEffect(() => {
        if (!notice) return;
        const timeout = setTimeout(() => setNotice(null), 2600);
        return () => clearTimeout(timeout);
    }, [notice]);

    const actions = React.useMemo(() => {
        const getDoc = () => latest.current.doc;
        const getTransform = () =>
            transformRef.current?.instance.transformState || {
                scale: 1,
                positionX: 0,
                positionY: 0,
            };

        const clientToContent = (clientX, clientY) => {
            const rect = canvasRef.current.getBoundingClientRect();
            const { scale, positionX, positionY } = getTransform();
            return {
                x: (clientX - rect.left - positionX) / scale,
                y: (clientY - rect.top - positionY) / scale,
            };
        };

        const fitBox = (box, maxScale = 1) => {
            const { w, h } = latest.current.viewport;
            if (!box || !transformRef.current || !w || !h) return;
            const fit = Math.min((w - 120) / box.w, (h - 120) / box.h);
            const s = Math.min(Math.max(fit, MIN_SCALE), maxScale);
            transformRef.current.setTransform(
                w / 2 - (box.minX + box.w / 2) * s,
                h / 2 - (box.minY + box.h / 2) * s,
                s,
                400,
                "easeOut"
            );
        };

        // Pans just enough to bring a card fully into view, keeping clear of
        // the minimap in the bottom right corner.
        const ensureVisible = (x, y, w, h) => {
            const { viewport, showMinimap } = latest.current;
            const t = transformRef.current;
            if (!t || !viewport.w) return;
            const { scale, positionX, positionY } = getTransform();
            const pad = 60;
            const bottomPad = showMinimap ? 190 : pad;
            const left = positionX + x * scale;
            const top = positionY + (y - TAB_HEIGHT) * scale;
            const right = positionX + (x + w) * scale;
            const bottom = positionY + (y + h) * scale;
            let dx = 0;
            let dy = 0;
            if (right > viewport.w - pad) dx = viewport.w - pad - right;
            if (left + dx < pad) dx = pad - left;
            if (bottom > viewport.h - bottomPad) dy = viewport.h - bottomPad - bottom;
            if (top + dy < pad) dy = pad - top;
            if (dx || dy) {
                t.setTransform(positionX + dx, positionY + dy, scale, 300, "easeOut");
            }
        };

        // Variable names a card already gets from its children and links.
        const inputNames = (cardId, exceptId) => {
            const doc = getDoc();
            const card = doc.nodes[cardId];
            if (!card) return [];
            return inputsOf(doc.nodes, card)
                .filter((input) => input.id !== exceptId)
                .map((input) => input.variable);
        };

        const canLink = (sourceId, consumerId) => {
            const { nodes } = getDoc();
            const consumer = nodes[consumerId];
            if (!nodes[sourceId] || !consumer || sourceId === consumerId) return false;
            if (inputsOf(nodes, consumer).some((input) => input.id === sourceId)) return false;
            return canFeed(nodes, sourceId, consumerId);
        };

        const link = (sourceId, consumerId, variable) => {
            setConnectRequest(null);
            if (!canLink(sourceId, consumerId)) return;
            dispatch({ type: "LINK", sourceId, consumerId, variable });
        };

        // Links directly when the name is obviously right (it was asked for,
        // or it's a variable the equation is waiting on); otherwise asks.
        const requestLink = (sourceId, consumerId, preferred) => {
            if (!canLink(sourceId, consumerId)) return;
            const name = preferred || nodeLabel(getDoc(), sourceId);
            const free = VARIABLE_NAME.test(name) && !inputNames(consumerId).includes(name);
            const missing = (latest.current.results[consumerId] || {}).missing || [];
            if (free && (preferred || missing.includes(name))) {
                link(sourceId, consumerId, name);
                return;
            }
            setConnectRequest({
                sourceId,
                targetId: consumerId,
                suggested: free ? name : missing[0] || "",
            });
        };

        const detachNode = (id) => {
            const doc = getDoc();
            const node = doc.nodes[id];
            if (!node || node.parent === null) return;
            const taken = doc.trees.map((t) => t.name);
            const name = taken.includes(node.variable)
                ? uniqueName(taken, node.variable)
                : node.variable;
            dispatch({ type: "DETACH", id, treeId: uuid(), name });
        };

        const finishBranch = (id) =>
            dispatch({
                type: "SET_EDITING",
                ids: getSubtreeIds(getDoc().nodes, id),
                editing: false,
            });
        const editNode = (id) => dispatch({ type: "SET_EDITING", ids: [id], editing: true });

        const addPlot = (targetId) => {
            const { doc, sizes } = latest.current;
            const { x, y } = plotPosition(doc, sizes, targetId);
            const plot = { id: uuid(), targetId, ...defaultPlotFor(doc.nodes, targetId), x, y };
            dispatch({ type: "ADD_PLOT", plot });
            ensureVisible(x, y, DEFAULT_PLOT_SIZE.w, DEFAULT_PLOT_SIZE.h);
        };

        // Every delete asks first, in the app's own dialog.
        const askConfirm = (dialog) => setConfirmDialog(dialog);

        const confirmDeleteNode = (id) => {
            const doc = getDoc();
            const node = doc.nodes[id];
            if (!node || node.parent === null) return;
            const below = getSubtreeIds(doc.nodes, id).length - 1;
            const parentLabel = nodeLabel(doc, node.parent);
            const alsoUsedBy = consumersOf(doc.nodes, id)
                .map((c) => nodeLabel(doc, c))
                .filter((l) => l !== parentLabel);
            const details = [
                below > 0 && `${below} ${below === 1 ? "card" : "cards"} below it will be deleted too.`,
                alsoUsedBy.length > 0 && `${alsoUsedBy.join(", ")} will lose the value it shares.`,
                `${parentLabel} will need ${node.variable} again.`,
            ].filter(Boolean);
            askConfirm({
                title: `Delete "${node.variable}"?`,
                message: details.join(" "),
                confirmLabel: "Delete",
                onConfirm: () => dispatch({ type: "REMOVE_NODE", id }),
            });
        };

        const confirmRemoveTree = (treeId) => {
            const doc = getDoc();
            const tree = doc.trees.find((t) => t.id === treeId);
            if (!tree) return;
            const count = getSubtreeIds(doc.nodes, tree.rootId).length;
            askConfirm({
                title: `Delete "${tree.name}"?`,
                message: `Its ${count} ${count === 1 ? "card" : "cards"} and their plots will be deleted.`,
                confirmLabel: "Delete tree",
                onConfirm: () => {
                    setHighlightedTreeId(null);
                    dispatch({ type: "REMOVE_TREE", treeId });
                },
            });
        };

        const confirmRemovePlot = (id) =>
            askConfirm({
                title: "Remove this plot?",
                message: "The equations it shows stay as they are.",
                confirmLabel: "Remove",
                onConfirm: () => dispatch({ type: "REMOVE_PLOT", id }),
            });

        const confirmRemoveCanvas = (id) => {
            const { app } = latest.current;
            const canvas = app.canvases.find((c) => c.id === id);
            if (!canvas || app.canvases.length <= 1) return;
            const count = app.docs[id].trees.length;
            askConfirm({
                title: `Delete the canvas "${canvas.name}"?`,
                message: `Its ${count} ${count === 1 ? "tree" : "trees"} will be deleted.`,
                confirmLabel: "Delete canvas",
                onConfirm: () => dispatch({ type: "REMOVE_CANVAS", id }),
            });
        };

        // Takes a variable that has no card out of an equation's text.
        const removeFromEquation = (id, name) => {
            const node = getDoc().nodes[id];
            if (node) dispatch({ type: "SET_LATEX", id, latex: removeVariable(node.latex, name) });
        };

        // Any card can be dragged onto a graph: it's drawn if it uses the
        // graph's x input, and its own inputs join the x-axis choices.
        const canAddToPlot = (nodeId, plotId) => {
            const { nodes, plots } = getDoc();
            const plot = plots[plotId];
            return Boolean(
                plot && nodes[nodeId] && nodeId !== plot.targetId && !(plot.extra || []).includes(nodeId)
            );
        };
        const addPlotLine = (plotId, nodeId) => {
            if (!canAddToPlot(nodeId, plotId)) return;
            const plot = getDoc().plots[plotId];
            const series = plot.series && plot.series.length ? plot.series : [plot.targetId];
            dispatch({
                type: "UPDATE_PLOT",
                id: plotId,
                changes: {
                    extra: [...(plot.extra || []), nodeId],
                    series: [...series.filter((id) => id !== nodeId), nodeId],
                },
            });
        };

        const addTreeAt = ({ x, y }) => {
            const name = uniqueName(getDoc().trees.map((t) => t.name), "Tree");
            const rootId = uuid();
            setAutoFocusId(rootId);
            dispatch({ type: "ADD_TREE", treeId: uuid(), rootId, name, x, y: y + TAB_HEIGHT });
        };

        const copyText = (text) => {
            try {
                navigator.clipboard.writeText(text);
            } catch (err) {}
        };

        const requestCard = (id, kind) => setCardRequest({ id, kind, at: Date.now() });

        const undo = () => dispatch({ type: "UNDO" });
        const redo = () => dispatch({ type: "REDO" });

        const fitAll = () => {
            const { doc, sizes } = latest.current;
            fitBox(boundingBox(doc, sizes));
        };
        const tidy = () => {
            const { doc, sizes } = latest.current;
            const positions = tidyLayout(doc, sizes);
            dispatch({ type: "SET_POSITIONS", positions });
            fitBox(boundingBox(withPositions(doc, positions), sizes));
        };

        // A card, everything below it and their plots: what Shift-drag moves
        // and "Copy branch" copies.
        const branchIds = (id) => {
            const doc = getDoc();
            const ids = getSubtreeIds(doc.nodes, id);
            const plots = Object.values(doc.plots)
                .filter((plot) => ids.includes(plot.targetId))
                .map((plot) => plot.id);
            return [...ids, ...plots];
        };

        // ---- selection ----
        const select = (ids) => setSelection(ids.length ? new Set(ids) : NO_SELECTION);
        const clearSelection = () => setSelection((prev) => (prev.size ? NO_SELECTION : prev));
        // the selected cards and plots that still exist (undo may have removed some)
        const selectedIds = () => {
            const doc = getDoc();
            return [...latest.current.selection].filter((id) => doc.nodes[id] || doc.plots[id]);
        };
        // everything on the canvas that touches the rectangle between two
        // points on screen
        const selectInRect = (x0, y0, x1, y1) => {
            const { doc, sizes, selection } = latest.current;
            const a = clientToContent(Math.min(x0, x1), Math.min(y0, y1));
            const b = clientToContent(Math.max(x0, x1), Math.max(y0, y1));
            const ids = allItemIds(doc).filter((id) => {
                const box = boxOf(doc, sizes, id);
                return box.x < b.x && box.x + box.w > a.x && box.y - TAB_HEIGHT < b.y && box.y + box.h > a.y;
            });
            const same = ids.length === selection.size && ids.every((id) => selection.has(id));
            if (!same) select(ids);
        };

        // ---- copy and paste ----
        const countItems = (ids) => {
            const doc = getDoc();
            return [ids.filter((id) => doc.nodes[id]).length, ids.filter((id) => doc.plots[id]).length];
        };
        const copy = (ids, verb = "Copied") => {
            const clip = copyItems(getDoc(), ids);
            if (!clip) return false;
            writeClipboard(clip);
            setNotice(`${verb} ${describeItems(clip.nodes.length, clip.plots.length)} · ${MOD}V to paste`);
            return true;
        };
        // Deletes cards and plots in one step; a card takes everything below
        // it, a root its whole tree.
        const removeItems = (ids) => {
            dispatch({ type: "REMOVE_ITEMS", ids });
            clearSelection();
        };
        const cut = (ids) => {
            if (copy(ids, "Cut")) removeItems(ids);
        };
        const confirmDeleteItems = (ids) => {
            const doc = getDoc();
            const after = docReducer(doc, { type: "REMOVE_ITEMS", ids });
            const cards = Object.keys(doc.nodes).length - Object.keys(after.nodes).length;
            const plots = Object.keys(doc.plots).length - Object.keys(after.plots).length;
            if (!cards && !plots) return;
            const [chosenCards] = countItems(ids);
            askConfirm({
                title: `Delete ${describeItems(cards, plots)}?`,
                message:
                    cards > chosenCards
                        ? "That includes the cards below the selected ones, and their plots."
                        : "",
                confirmLabel: "Delete",
                onConfirm: () => removeItems(ids),
            });
        };
        // Pastes at the mouse, or near the top left of the view when the
        // mouse isn't over the canvas. What's pasted becomes the selection.
        const paste = (at) => {
            const clip = readClipboard();
            if (!clip) return;
            let point = at;
            if (!point) {
                const pointer = pointerRef.current;
                const rect = canvasRef.current.getBoundingClientRect();
                point = pointer
                    ? clientToContent(pointer.x, pointer.y)
                    : clientToContent(rect.left + rect.width * 0.3, rect.top + rect.height * 0.3);
            }
            const doc = getDoc();
            const pasted = pasteClip(doc, clip, { at: point, newId: uuid });
            if (!pasted.ids.length) return;
            const { trees, nodes, plots, ids } = pasted;
            setAutoFocusId(null);
            dispatch({ type: "PASTE", trees, nodes, plots });
            select(ids);
            // bring it into view if it landed partly off screen
            const box = boundingBox(docReducer(doc, { type: "PASTE", trees, nodes, plots }), latest.current.sizes, ids);
            ensureVisible(box.minX, box.minY + TAB_HEIGHT, box.w, box.h - TAB_HEIGHT);
        };

        // ---- right-click menus ----
        const nodeMenu = (id) => {
            const { doc, results } = latest.current;
            const node = doc.nodes[id];
            const result = results[id] || {};
            const isRoot = node.parent === null;
            const missing = (node.editing && result.missing) || [];
            // right-clicking one of several selected items acts on all of them
            const selected = selectedIds();
            if (selected.length > 1 && selected.includes(id)) return selectionMenu(selected);
            return [
                node.editing
                    ? {
                          label: "Lock branch",
                          hint: "Enter",
                          disabled: !result.subtreeOk,
                          onSelect: () => finishBranch(id),
                      }
                    : { label: "Unlock to edit", onSelect: () => editNode(id) },
                node.editing && { label: "Add variable…", onSelect: () => requestCard(id, "popup") },
                {
                    label: isRoot ? "Rename tree…" : "Rename variable…",
                    onSelect: () => requestCard(id, "rename"),
                },
                { label: "Plot this equation", onSelect: () => addPlot(id) },
                ...missing.map((name) => ({
                    label: `Remove ${name} from the equation`,
                    onSelect: () => removeFromEquation(id, name),
                })),
                "-",
                {
                    label: isRoot ? "Copy tree" : "Copy branch",
                    onSelect: () => copy(branchIds(id)),
                },
                result.display !== undefined && {
                    label: "Copy value",
                    onSelect: () => copyText(result.display),
                },
                node.latex && { label: "Copy LaTeX", onSelect: () => copyText(node.latex) },
                "-",
                !isRoot && { label: "Disconnect into its own tree", onSelect: () => detachNode(id) },
                isRoot
                    ? {
                          label: "Delete tree",
                          danger: true,
                          onSelect: () => confirmRemoveTree(node.treeId),
                      }
                    : { label: "Delete card", danger: true, onSelect: () => confirmDeleteNode(id) },
            ].filter(Boolean);
        };

        const selectionMenu = (ids) => {
            const [cards, plots] = countItems(ids);
            const what = describeItems(cards, plots);
            return [
                { label: `Copy ${what}`, hint: `${MOD}C`, onSelect: () => copy(ids) },
                { label: `Cut ${what}`, hint: `${MOD}X`, onSelect: () => cut(ids) },
                { label: "Clear selection", hint: "Esc", onSelect: clearSelection },
                "-",
                { label: `Delete ${what}`, hint: "Del", danger: true, onSelect: () => confirmDeleteItems(ids) },
            ];
        };

        const plotMenu = (id) => {
            const plot = getDoc().plots[id];
            const selected = selectedIds();
            if (selected.length > 1 && selected.includes(id)) return selectionMenu(selected);
            return [
                {
                    label: "Fit plot to its lines",
                    disabled: !plot.view,
                    onSelect: () =>
                        dispatch({ type: "UPDATE_PLOT", id, changes: { view: null }, transient: true }),
                },
                {
                    label: "Reset sliders",
                    disabled: Object.keys(plot.overrides || {}).length === 0,
                    onSelect: () =>
                        dispatch({ type: "UPDATE_PLOT", id, changes: { overrides: {} }, transient: true }),
                },
                { label: "Copy plot", onSelect: () => copy([id]) },
                "-",
                { label: "Remove plot", danger: true, onSelect: () => confirmRemovePlot(id) },
            ].filter(Boolean);
        };

        const canvasMenu = (point) => {
            const { canUndo, canRedo } = latest.current.history;
            const clip = readClipboard();
            return [
                { label: "Add new tree here", onSelect: () => addTreeAt(point) },
                {
                    label: clip ? `Paste ${describeItems(clip.nodes.length, clip.plots.length)} here` : "Paste here",
                    hint: `${MOD}V`,
                    disabled: !clip,
                    onSelect: () => paste(point),
                },
                {
                    label: "Select all",
                    hint: `${MOD}A`,
                    disabled: allItemIds(getDoc()).length === 0,
                    onSelect: () => select(allItemIds(getDoc())),
                },
                { label: "Fit all", onSelect: fitAll },
                { label: "Tidy layout", onSelect: tidy },
                "-",
                { label: "Undo", hint: `${MOD}Z`, disabled: !canUndo, onSelect: undo },
                { label: "Redo", hint: `${MOD}${isMac ? "⇧Z" : "Y"}`, disabled: !canRedo, onSelect: redo },
            ];
        };

        let viewTimer = null;
        const moving = new Set();

        return {
            getDoc,
            getResults: () => latest.current.results,
            getScale: () => getTransform().scale,
            labelOf: (id) => nodeLabel(getDoc(), id),
            inputNames,
            siblingNames: (id) => {
                const node = getDoc().nodes[id];
                return node && node.parent ? inputNames(node.parent, id) : [];
            },
            linkableTrees: (consumerId) => {
                const { doc, results } = latest.current;
                return doc.trees
                    .filter((tree) => canLink(tree.rootId, consumerId))
                    .map((tree) => ({
                        rootId: tree.rootId,
                        name: tree.name,
                        display: (results[tree.rootId] || {}).display,
                    }));
            },
            // cards report their size and their name tab's width
            reportSize: (id, w, h, tab) =>
                setSizes((prev) =>
                    prev[id] && prev[id].w === w && prev[id].h === h && prev[id].tab === tab
                        ? prev
                        : { ...prev, [id]: { w, h, tab } }
                ),
            // While something is being dragged, panned or zoomed the canvas
            // gets an `is-moving` class: the content moves as one composited
            // layer and the connector animation pauses, which keeps it smooth.
            // Each source (pan, wheel, pinch, drag) is tracked by name, so a
            // missed "stop" from one can't leave the canvas stuck.
            setMoving: (source, on) => {
                if (on) moving.add(source);
                else moving.delete(source);
                canvasRef.current?.classList.toggle("is-moving", moving.size > 0);
            },

            // ---- history ----
            undo,
            redo,
            // A drag or resize is recorded as one undoable step.
            beginGesture: () => dispatch({ type: "BEGIN_GROUP" }),
            endGesture: () => dispatch({ type: "END_GROUP" }),

            // ---- trees and cards ----
            addTree: () => {
                const { doc, sizes } = latest.current;
                const name = uniqueName(doc.trees.map((t) => t.name), "Tree");
                const { x, y } = newTreePosition(doc, sizes);
                const rootId = uuid();
                setAutoFocusId(rootId);
                dispatch({ type: "ADD_TREE", treeId: uuid(), rootId, name, x, y });
                fitBox({
                    minX: x,
                    minY: y - TAB_HEIGHT,
                    w: DEFAULT_SIZE.w,
                    h: DEFAULT_SIZE.h + TAB_HEIGHT,
                });
            },
            confirmRemoveTree,
            renameTree: (treeId, name) => dispatch({ type: "RENAME_TREE", treeId, name }),
            // `list` makes the new card a list (see lib/lists.js)
            addChild: (parentId, variable, list) => {
                const { doc, sizes } = latest.current;
                const id = uuid();
                const { x, y } = childPosition(doc, sizes, parentId);
                setAutoFocusId(id);
                dispatch({ type: "ADD_CHILD", parentId, id, variable, x, y, list });
                ensureVisible(x, y, DEFAULT_SIZE.w, DEFAULT_SIZE.h);
            },
            confirmDeleteNode,
            removeFromEquation,
            closeConfirm: () => setConfirmDialog(null),
            // hovering a card's tab highlights the cards it's computed from
            setHoveredCard: (id) => {
                setHoveredCardId(id);
                setHoveredSourceId(null);
            },
            // Hovering `name` in a card's equation highlights the card it
            // comes from; says whether there is one.
            setHoveredVariable: (cardId, name) => {
                const doc = getDoc();
                const card = doc.nodes[cardId];
                const source =
                    card && name ? inputsOf(doc.nodes, card).find((input) => input.variable === name) : null;
                setHoveredCardId(source ? cardId : null);
                setHoveredSourceId(source ? source.id : null);
                return Boolean(source);
            },
            renameNode: (id, variable) => dispatch({ type: "RENAME_NODE", id, variable }),
            detachNode,
            setLatex: (id, latex) => dispatch({ type: "SET_LATEX", id, latex }),
            // list: settings to change, or null to make the card a single value
            setList: (id, list) => dispatch({ type: "SET_LIST", id, list }),
            // rate: settings to change, or null to make the card a plain equation
            setRate: (id, rate) => dispatch({ type: "SET_RATE", id, rate }),
            // The rate card named `name` in `id`'s tree that `id` (a rate
            // card) could use, so x′ = −y can be joined to the y card.
            rateCardFor: (id, name) => {
                const { nodes } = getDoc();
                const card = nodes[id];
                const partner = Object.values(nodes).find(
                    (n) => n.id !== id && n.rate && n.variable === name && n.treeId === card.treeId
                );
                return partner && canLink(partner.id, id) ? partner.id : null;
            },
            moveItem: (id, x, y) => dispatch({ type: "MOVE", id, x, y }),
            moveItems: (positions) => dispatch({ type: "SET_POSITIONS", positions }),
            branchIds,
            // What dragging this card or plot moves along with it: the whole
            // selection if it's part of one. Dragging anything else drops the
            // selection.
            selectionToDrag: (id) => {
                const selected = selectedIds();
                if (selected.includes(id) && selected.length > 1) return selected;
                clearSelection();
                return null;
            },
            // the starting positions of cards and plots dragged together
            positionsOf: (ids) => {
                const doc = getDoc();
                return Object.fromEntries(
                    ids.map((id) => {
                        const item = doc.nodes[id] || doc.plots[id];
                        return [id, { x: item.x, y: item.y }];
                    })
                );
            },
            setGroupDrag: (ids) => setGroupDrag(ids ? new Set(ids) : null),

            // ---- selection and clipboard ----
            selectInRect,
            clearSelection,
            toggleSelected: (id) =>
                setSelection((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next.size ? next : NO_SELECTION;
                }),
            selectAll: () => select(allItemIds(getDoc())),
            copySelection: () => copy(selectedIds()),
            cutSelection: () => cut(selectedIds()),
            deleteSelection: () => confirmDeleteItems(selectedIds()),
            hasSelection: () => selectedIds().length > 0,
            paste,
            resizeItem: (id, w, h) => dispatch({ type: "RESIZE", id, w, h }),
            finishBranch,
            editNode,
            clearCardRequest: () => setCardRequest(null),

            // ---- sharing values by dragging a card's plug ----
            startLink: (fromId, clientX, clientY) =>
                setLinkDrag({
                    fromId,
                    point: clientToContent(clientX, clientY),
                    targetId: null,
                    valid: false,
                }),
            // Over a card, the drop links values; over a plot, it adds the card
            // as another line on the plot.
            updateLink: (clientX, clientY) => {
                const el = document.elementFromPoint(clientX, clientY);
                const card = el && el.closest(".equ-card");
                const plot = el && el.closest(".plot-card");
                const hit = card ? card.dataset.id : plot ? plot.dataset.plotId : null;
                setLinkDrag((prev) => {
                    if (!prev) return prev;
                    const targetId = hit && hit !== prev.fromId ? hit : null;
                    const onPlot = Boolean(targetId && !card);
                    return {
                        ...prev,
                        point: clientToContent(clientX, clientY),
                        targetId,
                        onPlot,
                        valid: !targetId
                            ? false
                            : onPlot
                            ? canAddToPlot(prev.fromId, targetId)
                            : canLink(prev.fromId, targetId),
                    };
                });
            },
            endLink: () => {
                const drag = latest.current.linkDrag;
                setLinkDrag(null);
                if (!drag || !drag.targetId || !drag.valid) return;
                if (drag.onPlot) addPlotLine(drag.targetId, drag.fromId);
                else requestLink(drag.fromId, drag.targetId);
            },
            requestLink,
            link,
            cancelConnect: () => setConnectRequest(null),
            // Cuts one connection: a child leaves its tree to become a tree of
            // its own, a link is simply removed.
            cutConnection: (consumerId, sourceId) => {
                const source = getDoc().nodes[sourceId];
                if (!source) return;
                if (source.parent === consumerId) detachNode(sourceId);
                else dispatch({ type: "UNLINK", consumerId, sourceId });
            },

            // ---- plots ----
            addPlot,
            updatePlot: (id, changes) => dispatch({ type: "UPDATE_PLOT", id, changes }),
            // Panning or zooming inside a plot isn't an undo step.
            setPlotView: (id, view) =>
                dispatch({ type: "UPDATE_PLOT", id, changes: { view }, transient: true }),
            // Nor is moving a slider: they're a "what if" on the plot.
            setPlotOverrides: (id, overrides) =>
                dispatch({ type: "UPDATE_PLOT", id, changes: { overrides }, transient: true }),
            confirmRemovePlot,
            // Cuts the line from a plot's own equation: the first card dropped
            // onto the plot becomes its equation instead, or with none the
            // plot goes (after asking).
            removePlotTarget: (plotId) => {
                const { nodes, plots } = getDoc();
                const plot = plots[plotId];
                if (!plot) return;
                const [next, ...rest] = (plot.extra || []).filter((id) => nodes[id]);
                if (!next) {
                    confirmRemovePlot(plotId);
                    return;
                }
                dispatch({
                    type: "UPDATE_PLOT",
                    id: plotId,
                    changes: {
                        targetId: next,
                        extra: rest,
                        series: [next, ...(plot.series || []).filter((id) => rest.includes(id))],
                        view: null,
                    },
                });
            },
            removePlotLine: (plotId, nodeId) => {
                const plot = getDoc().plots[plotId];
                if (!plot) return;
                dispatch({
                    type: "UPDATE_PLOT",
                    id: plotId,
                    changes: {
                        extra: (plot.extra || []).filter((id) => id !== nodeId),
                        series: (plot.series || []).filter((id) => id !== nodeId),
                    },
                });
            },

            // ---- menus ----
            openContextMenu: (event) => {
                const target = event.target;
                // floating panels keep the browser's menu
                if (target.closest(".floating-ui")) return;
                // plain text boxes keep the browser's own menu (paste, etc.)
                if (target.closest("input, select")) return;
                event.preventDefault();
                const card = target.closest(".equ-card");
                const plot = target.closest(".plot-card");
                const items = card
                    ? nodeMenu(card.dataset.id)
                    : plot
                    ? plotMenu(plot.dataset.plotId)
                    : canvasMenu(clientToContent(event.clientX, event.clientY));
                setContextMenu({ x: event.clientX, y: event.clientY, items });
            },
            closeContextMenu: () => setContextMenu(null),

            // ---- view ----
            tidy,
            fitAll,
            focusTree: (treeId) => {
                const { doc, sizes } = latest.current;
                const tree = doc.trees.find((t) => t.id === treeId);
                if (!tree) return;
                // the tree's own cards, the cards it borrows values from, and plots
                const ids = [...new Set([...getTreeIds(doc, treeId), ...dependencyIds(doc.nodes, tree.rootId)])];
                const plots = Object.values(doc.plots)
                    .filter((plot) => ids.includes(plot.targetId))
                    .map((plot) => plot.id);
                fitBox(boundingBox(doc, sizes, [...ids, ...plots]));
            },
            toggleMinimap: () => setMinimapPreference((on) => (on === "on" ? "off" : "on")),
            zoomIn: () => transformRef.current?.zoomIn(0.25),
            zoomOut: () => transformRef.current?.zoomOut(0.25),
            resetZoom: () => {
                const { w, h } = latest.current.viewport;
                const t = transformRef.current;
                if (!t) return;
                const { scale, positionX, positionY } = getTransform();
                // zoom to 100% around the center of the screen
                const cx = (w / 2 - positionX) / scale;
                const cy = (h / 2 - positionY) / scale;
                t.setTransform(w / 2 - cx, h / 2 - cy, 1, 300, "easeOut");
            },
            // Remembers each canvas's pan and zoom once the view settles.
            saveView: (view) => {
                const canvasId = latest.current.app.activeId;
                clearTimeout(viewTimer);
                viewTimer = setTimeout(
                    () => dispatch({ type: "SET_VIEW", canvasId, view }),
                    400
                );
            },

            showSidebar: () => {
                setSidebarEntering(true);
                if (latest.current.compact) setDrawerOpen(true);
                else setSidebarOpen("open");
            },
            hideSidebar: () => {
                if (latest.current.compact) setDrawerOpen(false);
                else setSidebarOpen("closed");
            },
            sidebarEntered: () => setSidebarEntering(false),
            // popped out, the sidebar is a panel of the toolbar
            popOutSidebar: () => {
                setDrawerOpen(false);
                setSidebarPlacement("floating");
                setToolbarState("open");
                setToolbarPanel("sidebar");
            },
            dockSidebar: () => {
                setSidebarEntering(true);
                setSidebarPlacement("docked");
                setSidebarOpen("open");
                setToolbarPanel((panel) => (panel === "sidebar" ? "none" : panel));
            },
            toggleToolbar: () => setToolbarState((s) => (s === "open" ? "minimized" : "open")),
            setPanel: (panel) => setToolbarPanel(panel || "none"),
            toggleSelectMode: () => setSelectMode((on) => !on),
            // Shows a card or plot (from search): centered, at a readable
            // size, glowing for a moment.
            focusItem: (id) => {
                const { doc, sizes } = latest.current;
                if (!doc.nodes[id] && !doc.plots[id]) return;
                fitBox(boundingBox(doc, sizes, [id]), Math.max(1, getTransform().scale));
                setFlashId(null);
                requestAnimationFrame(() => setFlashId(id));
            },
            leaveSelectMode: () => setSelectMode(false),

            // ---- this canvas's settings ----
            setSettings: (changes) => dispatch({ type: "SET_SETTINGS", changes }),
            toggleCalculus: () => {
                const on = !getDoc().settings.calculus;
                dispatch({ type: "SET_SETTINGS", changes: { calculus: on } });
                // turning it on opens the guide
                if (on) {
                    setToolbarState("open");
                    setToolbarPanel("guide");
                }
            },

            // ---- canvases ----
            addCanvas: () => {
                const name = uniqueName(
                    latest.current.app.canvases.map((c) => c.name),
                    "Canvas"
                );
                setAutoFocusId(null);
                setSelection(NO_SELECTION);
                // a new canvas looks like the current one, without calculus mode
                dispatch({ type: "ADD_CANVAS", id: uuid(), name, settings: { ...getDoc().settings, calculus: false } });
            },
            confirmRemoveCanvas,
            renameCanvas: (id, name) => dispatch({ type: "RENAME_CANVAS", id, name }),
            switchCanvas: (id) => {
                setAutoFocusId(null);
                setHighlightedTreeId(null);
                setSelection(NO_SELECTION);
                dispatch({ type: "SWITCH_CANVAS", id });
            },
        };
    }, [dispatch, setSidebarOpen, setSidebarPlacement, setToolbarState, setToolbarPanel, setMinimapPreference]);

    React.useEffect(() => {
        if (!flashId) return;
        const timeout = setTimeout(() => setFlashId(null), 1600);
        return () => clearTimeout(timeout);
    }, [flashId]);

    // Ctrl/⌘+Z undoes, Ctrl+Y or Ctrl/⌘+Shift+Z redoes. Plain text boxes keep
    // their own undo; equations (MathQuill has none) use the app's history.
    React.useEffect(() => {
        const onKey = (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            const key = e.key.toLowerCase();
            if (key !== "z" && key !== "y") return;
            const target = e.target;
            const inEquation = target.closest && target.closest(".mq-editable-field");
            const inTextBox =
                target.tagName === "INPUT" ||
                target.tagName === "SELECT" ||
                (target.tagName === "TEXTAREA" && !inEquation) ||
                target.isContentEditable;
            if (inTextBox) return;
            e.preventDefault();
            e.stopPropagation();
            if (key === "y" || e.shiftKey) actions.redo();
            else actions.undo();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [actions]);

    // Copy, cut, paste, select all and delete for selected cards and plots.
    // While typing, the keys stay with the text.
    React.useEffect(() => {
        const onKey = (e) => {
            if (isTyping(e.target) || e.altKey) return;
            // a dialog is open: its own keys only
            if (document.querySelector(".dialog-backdrop")) return;
            const mod = e.ctrlKey || e.metaKey;
            const key = e.key.toLowerCase();
            const run = (fn) => {
                e.preventDefault();
                fn();
            };
            if (mod && key === "v") run(() => actions.paste());
            else if (mod && key === "a") run(actions.selectAll);
            else if (!mod && !e.shiftKey && key === "s") run(actions.toggleSelectMode);
            // Esc clears the selection, then leaves selection mode
            else if (key === "escape" && !actions.hasSelection()) actions.leaveSelectMode();
            else if (!actions.hasSelection()) return;
            else if (mod && key === "c") run(actions.copySelection);
            else if (mod && key === "x") run(actions.cutSelection);
            else if (!mod && (key === "delete" || key === "backspace")) run(actions.deleteSelection);
            else if (key === "escape") run(actions.clearSelection);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [actions]);

    // When a canvas is opened, go back to where it was left, or frame
    // everything on it the first time.
    const framedCanvas = React.useRef(null);
    React.useEffect(() => {
        if (!viewport.w || framedCanvas.current === app.activeId) return;
        const timeout = setTimeout(() => {
            framedCanvas.current = app.activeId;
            const view = latest.current.doc.view;
            if (view && transformRef.current) {
                transformRef.current.setTransform(view.positionX, view.positionY, view.scale, 0);
            } else {
                actions.fitAll();
            }
        }, 150);
        return () => clearTimeout(timeout);
    }, [app.activeId, viewport.w, actions]);

    // The sidebar only needs a summary of the canvases; tree counts don't
    // change while cards are dragged, so neither does this.
    const treeCounts = app.canvases
        .map((c) => `${app.docs[c.id].trees.length}${app.docs[c.id].settings.calculus ? "c" : ""}`)
        .join();
    const canvasSummaries = React.useMemo(
        () =>
            app.canvases.map((c) => ({
                ...c,
                trees: app.docs[c.id].trees.length,
                calculus: app.docs[c.id].settings.calculus,
            })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [app.canvases, treeCounts]
    );

    // On a phone, picking a canvas or a tree in the drawer closes it, so the
    // canvas can be seen.
    const sidebarActions = React.useMemo(() => {
        if (!compact) return actions;
        const thenClose = (action) => (...args) => {
            setDrawerOpen(false);
            return action(...args);
        };
        return {
            ...actions,
            addCanvas: thenClose(actions.addCanvas),
            switchCanvas: thenClose(actions.switchCanvas),
            addTree: thenClose(actions.addTree),
            focusTree: thenClose(actions.focusTree),
        };
    }, [compact, actions]);

    // what the sidebar shows, docked or in the toolbar
    const sidebarProps = {
        canvases: canvasSummaries,
        activeCanvasId: app.activeId,
        trees: doc.trees,
        results,
        setHighlightedTreeId,
        actions: sidebarActions,
    };

    return (
        <Context.Provider
            value={{
                app,
                doc,
                results,
                sizes,
                scale,
                setScale,
                viewport,
                highlightedIds,
                hoveredCardId,
                hoveredSourceId,
                showMinimap,
                autoFocusId,
                linkDrag,
                connectRequest,
                groupDrag,
                cardRequest,
                contextMenu,
                history,
                selection,
                notice,
                settings,
                calculus,
                selectMode,
                flashId,
                toolbar: {
                    minimized: toolbarState === "minimized",
                    panel: toolbarPanel === "none" ? null : toolbarPanel,
                    sidebar: { placement: sidebarPlacement, open: compact ? drawerOpen : sidebarOpen === "open" },
                    sidebarContent: sidebarPlacement === "floating" && <SidebarSections {...sidebarProps} />,
                },
                compact,
                transformRef,
                canvasRef,
                actions,
            }}
        >
            <div className={`app ${compact ? "app-compact" : ""}`}>
                {sidebarPlacement === "docked" && (compact ? drawerOpen : sidebarOpen === "open") && (
                    <SideBar
                        {...sidebarProps}
                        drawer={compact}
                        entering={sidebarEntering}
                        onEntered={actions.sidebarEntered}
                        onPopOut={actions.popOutSidebar}
                        onHide={actions.hideSidebar}
                    />
                )}
                <Canvas />
            </div>
            {confirmDialog && <ConfirmDialog dialog={confirmDialog} onClose={actions.closeConfirm} />}
        </Context.Provider>
    );
}

export default App;
