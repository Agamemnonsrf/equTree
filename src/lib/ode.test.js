import { createSolution, OdeError } from "./ode";

describe("createSolution", () => {
    test("solves a harmonic oscillator both ways in time", () => {
        const s = createSolution((t, [x, y]) => [-y, x], 0, [1, 0], ["x", "y"]);
        for (const t of [1, 5, 20, 3, -2, -7]) {
            const [x, y] = s.at(t);
            expect(x).toBeCloseTo(Math.cos(t), 7);
            expect(y).toBeCloseTo(Math.sin(t), 7);
        }
    });

    test("time-dependent rates", () => {
        const s = createSolution((t, [y]) => [t], 1, [0], ["y"]);
        expect(s.at(3)[0]).toBeCloseTo((9 - 1) / 2, 9);
    });

    test("says where a solution blows up", () => {
        const s = createSolution((t, [y]) => [y * y], 0, [1], ["y"]);
        expect(() => s.at(2)).toThrow(OdeError);
        expect(() => s.at(2)).toThrow(/y blows up near t = 1/);
    });
});
