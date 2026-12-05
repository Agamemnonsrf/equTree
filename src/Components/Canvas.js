import React from "react";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { EquCard } from "./EquCard";
import { PlotCard } from "./PlotCard";
import { Connectors } from "./Connectors";
import { ConnectDialog } from "./ConnectDialog";
import { ContextMenu } from "./ContextMenu";
import { Icon } from "./Icons";
import { MiniMap } from "./MiniMap";
import { CanvasToolbar } from "./Panels";
import { useTree } from "../hooks/useTree";
import { MIN_SCALE, MAX_SCALE } from "../lib/layout";
import { dependencyIds, nodeLabel } from "../lib/tree";

const GRID_SIZE = 40;
// backgrounds with heavier lines draw one every this many cells
const MAJOR_EVERY = 5;
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl+";

// Changes whenever an equation `id` depends on (or how they're wired) does,
// but not when cards are only moved, so plots don't resample needlessly.
const branchSignature = (nodes, id) =>
    dependencyIds(nodes, id)
        .map((nodeId) => {
            const n = nodes[nodeId];
            const links = (n.links || []).map((l) => `${l.id}:${l.variable}`).join(",");
            return `${nodeId}|${n.variable}|${n.latex}|${n.children.join(",")}|${links}`;
        })
        .join(";");

// Presses on these aren't on the empty canvas.
const NOT_BACKGROUND = ".card-anchor, .connector-label, .minimap, button, input";

// Shift+drag on the empty canvas draws a selection rectangle, and so does a
// plain drag in selection mode; a click on the empty canvas clears the
// selection (otherwise a drag there pans).
const useMarquee = (canvasRef, actions, selectMode) => {
    const [rect, setRect] = React.useState(null);
    const selecting = React.useRef(selectMode);
    selecting.current = selectMode;

    React.useEffect(() => {
        const el = canvasRef.current;
        const onBackground = (e) =>
            e.button === 0 && e.target.closest(".canvas-wrapper") && !e.target.closest(NOT_BACKGROUND);

        const onPointerDown = (e) => {
            if (!onBackground(e)) return;
            // leave any equation being typed in, so the keys reach the canvas
            if (document.activeElement && document.activeElement !== document.body) {
                document.activeElement.blur();
            }
            const startX = e.clientX;
            const startY = e.clientY;
            if (!e.shiftKey && !selecting.current) {
                const up = (end) => {
                    window.removeEventListener("pointerup", up);
                    if (Math.hypot(end.clientX - startX, end.clientY - startY) < 4) actions.clearSelection();
                };
                window.addEventListener("pointerup", up);
                return;
            }
            // keep the canvas from panning
            e.preventDefault();
            e.stopPropagation();
            const box = el.getBoundingClientRect();
            const move = (m) => {
                setRect({
                    x: Math.min(startX, m.clientX) - box.left,
                    y: Math.min(startY, m.clientY) - box.top,
                    w: Math.abs(m.clientX - startX),
                    h: Math.abs(m.clientY - startY),
                });
                actions.selectInRect(startX, startY, m.clientX, m.clientY);
            };
            const up = (end) => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
                window.removeEventListener("pointercancel", up);
                setRect(null);
                if (Math.hypot(end.clientX - startX, end.clientY - startY) < 4) actions.clearSelection();
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
            window.addEventListener("pointercancel", up);
        };
        // the canvas pans on mousedown, which a selecting press must not reach
        const onMouseDown = (e) => {
            if ((e.shiftKey || selecting.current) && onBackground(e)) e.stopPropagation();
        };
        el.addEventListener("pointerdown", onPointerDown, true);
        el.addEventListener("mousedown", onMouseDown, true);
        return () => {
            el.removeEventListener("pointerdown", onPointerDown, true);
            el.removeEventListener("mousedown", onMouseDown, true);
        };
    }, [canvasRef, actions]);

    return rect;
};

// While Shift is held the canvas shows the selection crosshair (a class set
// directly, so typing capitals doesn't re-render the canvas).
const useShiftCrosshair = (canvasRef) => {
    React.useEffect(() => {
        const set = (on) => canvasRef.current && canvasRef.current.classList.toggle("shift-held", on);
        const update = (e) => set(e.shiftKey);
        const release = () => set(false);
        window.addEventListener("keydown", update);
        window.addEventListener("keyup", update);
        window.addEventListener("blur", release);
        return () => {
            window.removeEventListener("keydown", update);
            window.removeEventListener("keyup", update);
            window.removeEventListener("blur", release);
        };
    }, [canvasRef]);
};

// When the canvas's left edge moves (the sidebar comes or goes), the view
// shifts the other way in the same frame, so the cards stay still on screen.
const useStayPut = (canvasRef, transformRef) => {
    React.useLayoutEffect(() => {
        const el = canvasRef.current;
        let left = el.getBoundingClientRect().left;
        const observer = new ResizeObserver(() => {
            const next = el.getBoundingClientRect().left;
            const t = transformRef.current;
            if (next !== left && t) {
                const { positionX, positionY, scale } = t.instance.transformState;
                t.setTransform(positionX - (next - left), positionY, scale, 0);
            }
            left = next;
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, [canvasRef, transformRef]);
};

export const Canvas = () => {
    const {
        app,
        doc,
        results,
        sizes,
        scale,
        setScale,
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
        selectMode,
        toolbar,
        flashId,
        calculus,
        transformRef,
        canvasRef,
        actions,
    } = useTree();
    const marquee = useMarquee(canvasRef, actions, selectMode);
    useShiftCrosshair(canvasRef);
    useStayPut(canvasRef, transformRef);
    const selectedCount = [...selection].filter((id) => doc.nodes[id] || doc.plots[id]).length;

    // The grid is its own layer, slightly bigger than the canvas. Panning only
    // shifts it by less than one cell with a transform, which the browser can
    // do without repainting; only zooming changes the cell size.
    const gridRef = React.useRef(null);
    const gridScale = React.useRef(null);
    // The pattern repeats every MAJOR_EVERY cells (for backgrounds with
    // heavier lines), so that's the step it's shifted within.
    const updateGrid = (s, x, y) => {
        const el = gridRef.current;
        if (!el) return;
        const cell = GRID_SIZE * s;
        const major = cell * MAJOR_EVERY;
        if (gridScale.current !== s) {
            gridScale.current = s;
            el.style.setProperty("--cell", `${cell}px`);
        }
        const offsetX = ((x % major) + major) % major;
        const offsetY = ((y % major) + major) % major;
        el.style.transform = `translate3d(${offsetX - major}px, ${offsetY - major}px, 0)`;
    };
    const moving = (key, on) => () => actions.setMoving(key, on);

    // Focusing a field near the edge makes the browser scroll the clipped
    // wrapper, which would knock the cards out of line with the transform.
    React.useEffect(() => {
        const el = canvasRef.current;
        const resetScroll = (e) => {
            const target = e.target;
            if (target === el || target.classList?.contains("canvas-wrapper")) {
                target.scrollTop = 0;
                target.scrollLeft = 0;
            }
        };
        el.addEventListener("scroll", resetScroll, true);
        return () => el.removeEventListener("scroll", resetScroll, true);
    }, [canvasRef]);

    const linkStateOf = (id) => {
        if (!linkDrag) return null;
        if (linkDrag.fromId === id) return "source";
        if (linkDrag.targetId === id) return linkDrag.valid ? "valid" : "invalid";
        return null;
    };

    return (
        <div
            className={[
                "canvas",
                "canvas-background",
                linkDrag && "canvas-linking",
                selectMode && "canvas-selecting",
                `lines-${settings.lineWidth}`,
                `flow-${settings.lineFlow}`,
            ]
                .filter(Boolean)
                .join(" ")}
            data-background={settings.background}
            ref={canvasRef}
            onContextMenu={actions.openContextMenu}
        >
            <div className="canvas-grid" ref={gridRef} />
            <TransformWrapper
                ref={transformRef}
                limitToBounds={false}
                minScale={MIN_SCALE}
                maxScale={MAX_SCALE}
                doubleClick={{ disabled: true }}
                wheel={{ step: 0.08 }}
                panning={{ velocityDisabled: true }}
                onPanningStart={moving("pan", true)}
                onPanningStop={moving("pan", false)}
                onWheelStart={moving("wheel", true)}
                onWheelStop={moving("wheel", false)}
                onPinchingStart={moving("pinch", true)}
                onPinchingStop={moving("pinch", false)}
                onTransformed={(ref, t) => {
                    updateGrid(t.scale, t.positionX, t.positionY);
                    setScale(t.scale);
                    actions.saveView({
                        scale: t.scale,
                        positionX: t.positionX,
                        positionY: t.positionY,
                    });
                }}
            >
                <TransformComponent wrapperClass="canvas-wrapper" contentClass="canvas-content">
                    <Connectors
                        doc={doc}
                        sizes={sizes}
                        results={results}
                        highlightedIds={highlightedIds}
                        linkDrag={linkDrag}
                        lineWidth={settings.lineWidth}
                        lineShape={settings.lineShape}
                        arrowHead={settings.arrowHead}
                        lineFlow={settings.lineFlow}
                        actions={actions}
                    />
                    {Object.values(doc.nodes).map((node) => (
                        <EquCard
                            key={node.id}
                            node={node}
                            label={nodeLabel(doc, node.id)}
                            result={results[node.id] || {}}
                            highlighted={Boolean(
                                highlightedIds && highlightedIds.has(node.id) && node.id !== hoveredCardId
                            )}
                            autoFocus={autoFocusId === node.id}
                            linkState={linkStateOf(node.id)}
                            groupDragging={Boolean(groupDrag && groupDrag.has(node.id))}
                            selected={selection.has(node.id)}
                            flash={flashId === node.id}
                            request={cardRequest && cardRequest.id === node.id ? cardRequest : null}
                            calculus={calculus}
                            actions={actions}
                        />
                    ))}
                    {Object.values(doc.plots).map((plot) => (
                        <PlotCard
                            key={plot.id}
                            plot={plot}
                            targetLabel={nodeLabel(doc, plot.targetId)}
                            signature={[plot.targetId, ...(plot.extra || [])]
                                .filter((id) => doc.nodes[id])
                                .map((id) => branchSignature(doc.nodes, id))
                                .concat(calculus ? "calculus" : "")
                                .join("#")}
                            highlighted={Boolean(
                                highlightedIds &&
                                    highlightedIds.has(plot.targetId) &&
                                    // a hovered variable lights up its card, not plots of the equation
                                    !(hoveredSourceId && plot.targetId === hoveredCardId)
                            )}
                            selected={selection.has(plot.id)}
                            flash={flashId === plot.id}
                            groupDragging={Boolean(groupDrag && groupDrag.has(plot.id))}
                            linkState={linkStateOf(plot.id)}
                            actions={actions}
                        />
                    ))}
                </TransformComponent>
                {showMinimap && doc.trees.length > 0 && <MiniMap />}
            </TransformWrapper>
            {doc.trees.length === 0 && (
                <div className="empty-state">
                    <p>
                        {app.canvases.find((c) => c.id === app.activeId)?.name} is empty.
                    </p>
                    <button className="btn btn-primary" onClick={actions.addTree}>
                        Add a new tree
                    </button>
                </div>
            )}
            <CanvasToolbar
                history={history}
                selectMode={selectMode}
                calculus={calculus}
                minimized={toolbar.minimized}
                panel={toolbar.panel}
                sidebar={toolbar.sidebar}
                sidebarContent={toolbar.sidebarContent}
                settings={settings}
                scale={scale}
                showMinimap={showMinimap}
                doc={doc}
                results={results}
                actions={actions}
            />
            {marquee && (
                // drawn as SVG so its dashed border can march around it
                <svg
                    className="selection-rect"
                    style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
                    aria-hidden="true"
                >
                    <rect
                        x="1"
                        y="1"
                        width={Math.max(0, marquee.w - 2)}
                        height={Math.max(0, marquee.h - 2)}
                        rx="3"
                    />
                </svg>
            )}
            {selectedCount > 0 && !marquee && (
                <div className="selection-bar" onMouseDown={(e) => e.stopPropagation()}>
                    <span className="selection-count">{selectedCount} selected</span>
                    <button className="pill-btn" onClick={actions.copySelection} title={`Copy (${MOD}C)`}>
                        <Icon name="copy" />
                        Copy
                    </button>
                    <button className="pill-btn" onClick={actions.cutSelection} title={`Cut (${MOD}X)`}>
                        <Icon name="cut" />
                        Cut
                    </button>
                    <button className="pill-btn pill-btn-danger" onClick={actions.deleteSelection} title="Delete (Del)">
                        <Icon name="bin" />
                        Delete
                    </button>
                    <button
                        className="toolbar-btn selection-clear"
                        onClick={actions.clearSelection}
                        title="Clear selection (Esc)"
                        aria-label="Clear selection"
                    >
                        <Icon name="close" />
                    </button>
                </div>
            )}
            {notice && (
                <div className="canvas-notice" role="status" key={notice}>
                    {notice}
                </div>
            )}
            {connectRequest && (
                <ConnectDialog
                    key={`${connectRequest.sourceId}-${connectRequest.targetId}`}
                    request={connectRequest}
                    actions={actions}
                />
            )}
            {contextMenu && <ContextMenu menu={contextMenu} onClose={actions.closeContextMenu} />}
        </div>
    );
};
