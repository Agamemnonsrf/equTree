import React from "react";
import { usePointerDrag } from "../hooks/usePointerDrag";

// Things that float over the canvas (the toolbar and what opens from it):
// dragged by a handle, kept inside their container, and remembered where
// they were left. Nothing on the canvas reaches them: they aren't part of
// it, so they don't pan, zoom or connect.

const readPosition = (key) => {
    try {
        const saved = JSON.parse(window.localStorage.getItem(key));
        if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved;
    } catch (err) {}
    return null;
};

const MARGIN = 10;

// `defaultPosition(area, size)` places it the first time; `top` keeps room
// above it (for a tab sticking out).
export const useFloating = (storageKey, defaultPosition, { top = MARGIN } = {}) => {
    const ref = React.useRef(null);
    const [position, setPosition] = React.useState(() => readPosition(storageKey));
    // the container's size, for things that open next to it
    const [area, setArea] = React.useState({ width: 0, height: 0 });
    const latest = React.useRef(position);
    latest.current = position;
    const placeFirst = React.useRef(defaultPosition);

    // as far inside the container as its size allows
    const clamp = React.useCallback(
        ({ x, y }) => {
            const el = ref.current;
            if (!el || !el.parentElement) return { x, y };
            const area = el.parentElement.getBoundingClientRect();
            return {
                x: Math.round(Math.min(Math.max(x, MARGIN), Math.max(MARGIN, area.width - el.offsetWidth - MARGIN))),
                y: Math.round(Math.min(Math.max(y, top), Math.max(top, area.height - el.offsetHeight - MARGIN))),
            };
        },
        [top]
    );

    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !el.parentElement) return;
        const area = el.parentElement.getBoundingClientRect();
        setArea({ width: area.width, height: area.height });
        setPosition((p) => clamp(p || placeFirst.current(area, { w: el.offsetWidth, h: el.offsetHeight })));

        // A panel on the right half grows and shrinks leftwards (opening,
        // minimizing), so its right edge stays where it was.
        let size = { w: el.offsetWidth, h: el.offsetHeight };
        const observer = new ResizeObserver(() => {
            const next = { w: el.offsetWidth, h: el.offsetHeight };
            const width = el.parentElement.getBoundingClientRect().width;
            setPosition((p) => {
                if (!p) return p;
                const onRight = p.x + size.w / 2 > width / 2;
                return clamp({ x: onRight ? p.x + size.w - next.w : p.x, y: p.y });
            });
            size = next;
        });
        observer.observe(el);
        // the container changes size with the window and the sidebar
        const container = el.parentElement;
        const refit = () => {
            const box = container.getBoundingClientRect();
            setArea({ width: box.width, height: box.height });
            setPosition((p) => p && clamp(p));
        };
        const areaObserver = new ResizeObserver(refit);
        areaObserver.observe(container);
        return () => {
            observer.disconnect();
            areaObserver.disconnect();
        };
    }, [clamp]);

    const startDrag = usePointerDrag({
        onStart: (e) => (e.target.closest("button") || !latest.current ? false : { ...latest.current }),
        onMove: (dx, dy, e, start) => setPosition(clamp({ x: start.x + dx, y: start.y + dy })),
        onEnd: () => {
            try {
                window.localStorage.setItem(storageKey, JSON.stringify(latest.current));
            } catch (err) {}
        },
    });

    const style = position
        ? { transform: `translate(${position.x}px, ${position.y}px)` }
        : { visibility: "hidden" };
    return { ref, style, startDrag, position, area };
};
