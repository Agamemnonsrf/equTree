import React from "react";

const systemTheme = () =>
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";

// Applies a theme preference ("light", "dark" or "system", which follows the
// computer's setting) by writing the resolved theme to <html data-theme>,
// where the CSS picks it up. Returns the resolved theme.
export const useTheme = (preference) => {
    const [system, setSystem] = React.useState(systemTheme);

    React.useEffect(() => {
        if (!window.matchMedia) return;
        const query = window.matchMedia("(prefers-color-scheme: dark)");
        const onChange = () => setSystem(query.matches ? "dark" : "light");
        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
    }, []);

    const resolved = preference === "system" ? system : preference;

    React.useEffect(() => {
        document.documentElement.dataset.theme = resolved;
    }, [resolved]);

    return resolved;
};
