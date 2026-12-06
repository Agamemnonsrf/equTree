import { TAB_HEIGHT } from "./layout";

// Copying and pasting cards and plots.
//
// A clip holds plain copies of the chosen cards and plots, so it can be
// pasted into any canvas, any number of times. Pasting gives everything new
// ids. Within the clip, structure is kept: a card whose parent was copied
// stays its child, links between copied cards are kept. Anything else a card
// or plot refers to (a card it shares a value from, a plot's equation) keeps
// pointing at the original if it's on the canvas pasted into, and is dropped
// if not. A copied card whose parent wasn't copied becomes a tree's root.

const clone = (value) => JSON.parse(JSON.stringify(value));

export const copyItems = (doc, ids) => {
    const chosen = new Set(ids);
    const nodes = Object.values(doc.nodes).filter((node) => chosen.has(node.id));
    const plots = Object.values(doc.plots || {}).filter((plot) => chosen.has(plot.id));
    if (nodes.length === 0 && plots.length === 0) return null;
    // copied roots keep their tree's name
    const treeNames = {};
    nodes.forEach((node) => {
        const tree = node.parent === null && doc.trees.find((t) => t.id === node.treeId);
        if (tree) treeNames[node.id] = tree.name;
    });
    return clone({ nodes, plots, treeNames });
};

// "Tree 1" stays "Tree 1" if the name is free, otherwise "Tree 1 copy",
// "Tree 1 copy 2" and so on.
const copyName = (taken, base) => {
    if (!taken.includes(base)) return base;
    let name = `${base} copy`;
    for (let n = 2; taken.includes(name); n++) name = `${base} copy ${n}`;
    return name;
};

// The new trees, cards and plots for pasting `clip` into `doc`, with the
// clip's top left corner (including the cards' tabs) at `at`, or offset a
// little from where it was copied when `at` isn't given.
export const pasteClip = (doc, clip, { at, newId }) => {
    const copied = new Set(clip.nodes.map((node) => node.id));
    const ids = {};
    [...clip.nodes, ...clip.plots].forEach((item) => {
        ids[item.id] = newId();
    });
    const nodeRef = (id) => (copied.has(id) ? ids[id] : doc.nodes[id] ? id : null);

    const items = [...clip.nodes, ...clip.plots];
    const minX = Math.min(...items.map((item) => item.x));
    const minY = Math.min(...items.map((item) => item.y));
    const dx = at ? at.x - minX : 40;
    const dy = at ? at.y + TAB_HEIGHT - minY : 40;

    const nodes = {};
    clip.nodes.forEach((node) => {
        const keepsParent = node.parent !== null && copied.has(node.parent);
        const id = ids[node.id];
        nodes[id] = {
            ...node,
            id,
            parent: keepsParent ? ids[node.parent] : null,
            variable: keepsParent ? node.variable : null,
            children: node.children.filter((c) => copied.has(c)).map((c) => ids[c]),
            links: (node.links || [])
                .map((link) => ({ ...link, id: nodeRef(link.id) }))
                .filter((link) => link.id),
            x: node.x + dx,
            y: node.y + dy,
        };
    });

    // every card without a parent starts a tree of its own
    const taken = doc.trees.map((tree) => tree.name);
    const trees = [];
    const setTree = (id, treeId) => {
        nodes[id].treeId = treeId;
        nodes[id].children.forEach((child) => setTree(child, treeId));
    };
    clip.nodes.forEach((node) => {
        const root = nodes[ids[node.id]];
        if (root.parent !== null) return;
        const name = copyName(taken, clip.treeNames[node.id] || node.variable || "Tree");
        taken.push(name);
        const tree = { id: newId(), name, rootId: root.id };
        trees.push(tree);
        setTree(root.id, tree.id);
    });

    const plots = {};
    clip.plots.forEach((plot) => {
        const targetId = nodeRef(plot.targetId);
        if (!targetId) return;
        const keep = (list) => (list || []).map(nodeRef).filter(Boolean);
        const id = ids[plot.id];
        const series = keep(plot.series);
        plots[id] = {
            ...plot,
            id,
            targetId,
            xId: plot.xId ? nodeRef(plot.xId) : null,
            series: series.length ? series : [targetId],
            extra: keep(plot.extra),
            whole: keep(plot.whole),
            overrides: Object.fromEntries(
                Object.entries(plot.overrides || {})
                    .map(([nodeId, value]) => [nodeRef(nodeId), value])
                    .filter(([nodeId]) => nodeId)
            ),
            x: plot.x + dx,
            y: plot.y + dy,
        };
    });

    return { trees, nodes, plots, ids: [...Object.keys(nodes), ...Object.keys(plots)] };
};
