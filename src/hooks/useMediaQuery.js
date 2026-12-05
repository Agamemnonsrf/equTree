import React from "react";

// Phones, in either orientation: too little room for a docked sidebar, a
// full toolbar and a minimap at once.
export const COMPACT_QUERY = "(max-width: 640px), (max-height: 500px) and (max-width: 1000px)";

// Whether a CSS media query matches now, kept up to date as the window
// changes (rotating a phone, resizing a window).
export const useMediaQuery = (query) => {
    const get = () => typeof window !== "undefined" && Boolean(window.matchMedia) && window.matchMedia(query).matches;
    const [matches, setMatches] = React.useState(get);
    React.useEffect(() => {
        if (!window.matchMedia) return undefined;
        const list = window.matchMedia(query);
        const update = () => setMatches(list.matches);
        update();
        if (list.addEventListener) list.addEventListener("change", update);
        else list.addListener(update);
        return () => {
            if (list.removeEventListener) list.removeEventListener("change", update);
            else list.removeListener(update);
        };
    }, [query]);
    return matches;
};
