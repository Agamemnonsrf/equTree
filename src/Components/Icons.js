import React from "react";

// The trash, plus, check and edit glyphs are the original Font Awesome paths;
// the rest are simple stroke icons drawn to match.
const PATHS = {
    trash: (
        <path d="M160 400C160 408.8 152.8 416 144 416C135.2 416 128 408.8 128 400V192C128 183.2 135.2 176 144 176C152.8 176 160 183.2 160 192V400zM240 400C240 408.8 232.8 416 224 416C215.2 416 208 408.8 208 400V192C208 183.2 215.2 176 224 176C232.8 176 240 183.2 240 192V400zM320 400C320 408.8 312.8 416 304 416C295.2 416 288 408.8 288 400V192C288 183.2 295.2 176 304 176C312.8 176 320 183.2 320 192V400zM317.5 24.94L354.2 80H424C437.3 80 448 90.75 448 104C448 117.3 437.3 128 424 128H416V432C416 476.2 380.2 512 336 512H112C67.82 512 32 476.2 32 432V128H24C10.75 128 0 117.3 0 104C0 90.75 10.75 80 24 80H93.82L130.5 24.94C140.9 9.357 158.4 0 177.1 0H270.9C289.6 0 307.1 9.358 317.5 24.94H317.5zM151.5 80H296.5L277.5 51.56C276 49.34 273.5 48 270.9 48H177.1C174.5 48 171.1 49.34 170.5 51.56L151.5 80zM80 432C80 449.7 94.33 464 112 464H336C353.7 464 368 449.7 368 432V128H80V432z" />
    ),
    plus: (
        <path d="M256 80c0-17.7-14.3-32-32-32s-32 14.3-32 32V224H48c-17.7 0-32 14.3-32 32s14.3 32 32 32H192V432c0 17.7 14.3 32 32 32s32-14.3 32-32V288H400c17.7 0 32-14.3 32-32s-14.3-32-32-32H256V80z" />
    ),
    check: (
        <path d="M470.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L192 338.7 425.4 105.4c12.5-12.5 32.8-12.5 45.3 0z" />
    ),
    edit: (
        <path d="M471.6 21.7c-21.9-21.9-57.3-21.9-79.2 0L362.3 51.7l97.9 97.9 30.1-30.1c21.9-21.9 21.9-57.3 0-79.2L471.6 21.7zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.8 15.7-7.4 21.9-13.5L437.7 172.3 339.7 74.3 172.4 241.7zM96 64C43 64 0 107 0 160V416c0 53 43 96 96 96H352c53 0 96-43 96-96V320c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H96c-17.7 0-32-14.3-32-32V160c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32H96z" />
    ),
};

const VIEWBOX = { trash: "0 0 448 512", plus: "0 0 448 512", check: "0 0 512 512", edit: "0 0 512 512" };

const STROKE_PATHS = {
    chart: (
        <>
            <path d="M3 3v18h18" />
            <path d="M7 15l4-5 3 3 5-7" />
        </>
    ),
    unlink: (
        <>
            <path d="M18.8 12.3l1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7" />
            <path d="M5.2 11.7l-1.7 1.7a5 5 0 0 0 7.1 7.1l1.7-1.7" />
            <path d="M8 2v3M2 8h3M16 22v-3M22 16h-3" />
        </>
    ),
    lock: (
        <>
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </>
    ),
    close: <path d="M18 6L6 18M6 6l12 12" />,
    undo: (
        <>
            <path d="M9 14L4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </>
    ),
    redo: (
        <>
            <path d="M15 14l5-5-5-5" />
            <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
        </>
    ),
    pencil: <path d="M15 4l5 5L9 20H4v-5L15 4z" />,
    // a window with a side panel
    sidebar: (
        <>
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <path d="M9 4v16" />
        </>
    ),
    // hide the side panel
    collapse: (
        <>
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <path d="M9 4v16M16 9l-3 3 3 3" />
        </>
    ),
    // lift out into a floating panel
    popout: (
        <>
            <path d="M14 4h6v6M20 4l-8 8" />
            <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
        </>
    ),
    // put back at the side
    dock: (
        <>
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <path d="M9 4v16" />
            <path d="M5.5 9.5h1M5.5 12h1M5.5 14.5h1" />
        </>
    ),
    warning: (
        <>
            <path d="M10.3 3.9L2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            <path d="M12 9.5v4M12 17h.01" />
        </>
    ),
    // waiting for another card
    // ∫
    integral: <path d="M16.5 4.2c-.5-.9-1.4-1.4-2.3-1.2-1.3.3-1.8 1.6-2 3.1l-1.4 11.8c-.2 1.5-.7 2.8-2 3.1-.9.2-1.8-.3-2.3-1.2" />,
    // a dashed selection box with the pointer at its corner
    select: (
        <>
            <rect x="3" y="3" width="13" height="13" rx="2" strokeDasharray="2.4 2.8" />
            <path d="M12.5 12.5l8 3-3.5 1.5-1.5 3.5z" />
        </>
    ),
    palette: (
        <>
            <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.7 17 3 12 3z" />
            <circle cx="7.5" cy="11" r="1.1" />
            <circle cx="10.5" cy="7.2" r="1.1" />
            <circle cx="15" cy="7.6" r="1.1" />
        </>
    ),
    search: (
        <>
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20.5 20.5" />
        </>
    ),
    // an open book: the calculus guide
    book: (
        <>
            <path d="M12 6.5C10.3 5 7.8 4.5 4 4.8v13.5c3.8-.3 6.3.2 8 1.7 1.7-1.5 4.2-2 8-1.7V4.8c-3.8-.3-6.3.2-8 1.7z" />
            <path d="M12 6.5V20" />
        </>
    ),
    "zoom-in": (
        <>
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20.5 20.5M10.5 7.8v5.4M7.8 10.5h5.4" />
        </>
    ),
    "zoom-out": (
        <>
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20.5 20.5M7.8 10.5h5.4" />
        </>
    ),
    // corners of a frame: fit everything in view
    fit: <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />,
    // a root with two branches: tidy layout
    tidy: (
        <>
            <rect x="3" y="9.5" width="6" height="5" rx="1.3" />
            <rect x="15" y="3.5" width="6" height="5" rx="1.3" />
            <rect x="15" y="15.5" width="6" height="5" rx="1.3" />
            <path d="M9 12h3M12 6v12M12 6h3M12 18h3" />
        </>
    ),
    // a folded map: the minimap
    map: (
        <>
            <path d="M3.5 6.5l5.5-2.5 6 2.5 5.5-2.5v13.5l-5.5 2.5-6-2.5-5.5 2.5z" />
            <path d="M9 4v13.5M15 6.5V20" />
        </>
    ),
    minimize: <path d="M6 12h12" />,
    expand: <path d="M7 10l5 5 5-5" />,
    sun: (
        <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
        </>
    ),
    moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
    monitor: (
        <>
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8M12 16v4" />
        </>
    ),
    copy: (
        <>
            <rect x="8.5" y="8.5" width="12" height="12" rx="2.2" />
            <path d="M15.5 8.5V5.7a2.2 2.2 0 0 0-2.2-2.2H5.7a2.2 2.2 0 0 0-2.2 2.2v7.6a2.2 2.2 0 0 0 2.2 2.2h2.8" />
        </>
    ),
    cut: (
        <>
            <circle cx="6" cy="18" r="2.8" />
            <circle cx="18" cy="18" r="2.8" />
            <path d="M8 16L19 3.5M16 16L5 3.5" />
        </>
    ),
    bin: (
        <>
            <path d="M4 7h16M10 11v6M14 11v6" />
            <path d="M6 7l1 12.2A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.8L18 7M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" />
        </>
    ),
    clock: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
        </>
    ),
    // a curve and its tangent: dx/dt
    rate: (
        <>
            <path d="M3 19c5 0 7-12 18-12" />
            <path d="M7 7l9 9" strokeDasharray="2 2.5" />
        </>
    ),
    list: (
        <>
            <path d="M9 6h11M9 12h11M9 18h11" />
            <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="3" />
        </>
    ),
};

const GRIP = (
    <>
        {[6, 12, 18].map((cy) =>
            [9, 15].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.7" />)
        )}
    </>
);

export const Icon = ({ name, className }) => {
    if (PATHS[name]) {
        return (
            <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox={VIEWBOX[name]} aria-hidden="true">
                {PATHS[name]}
            </svg>
        );
    }
    if (name === "grip") {
        return (
            <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
                {GRIP}
            </svg>
        );
    }
    // fill="none" sits on the group so a CSS fill on the <svg> can't paint
    // these outline icons solid
    return (
        <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
            <g
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                {STROKE_PATHS[name]}
            </g>
        </svg>
    );
};
