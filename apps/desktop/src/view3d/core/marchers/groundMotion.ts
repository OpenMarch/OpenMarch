/**
 * How fast a performer covers the ground and turns at a count, read from
 * the drill sampled at count boundaries and the plan's headings: what a
 * silk's wave follows (props-spec.md section 7). Every value is a function
 * of the count alone, never of the frames before it, so a scrub or a seek
 * gives the same answer as playing there. Pure: no three.js.
 */

/** One performer's ground track over the show. */
export interface GroundTrack {
    /** Distance covered by each count boundary, m (K + 1). */
    distance: Float64Array;
    /** Speed over each count, m/s (K). */
    speed: Float64Array;
    /** Velocity over each count, m/s: x, z interleaved (2 K). */
    velocity: Float64Array;
}

/**
 * The track of drill `positions` (x, z interleaved at each count
 * boundary, as the planner samples them), with count k lasting
 * `secondsPerCount(k)`.
 */
export function groundTrack(
    positions: Float64Array,
    secondsPerCount: (k: number) => number,
): GroundTrack {
    const K = Math.max(0, positions.length / 2 - 1);
    const distance = new Float64Array(K + 1);
    const speed = new Float64Array(K);
    const velocity = new Float64Array(K * 2);
    for (let k = 0; k < K; k++) {
        const dx = positions[k * 2 + 2] - positions[k * 2];
        const dz = positions[k * 2 + 3] - positions[k * 2 + 1];
        const d = Math.hypot(dx, dz);
        distance[k + 1] = distance[k] + d;
        const s = secondsPerCount(k);
        speed[k] = s > 0 ? d / s : 0;
        velocity[k * 2] = s > 0 ? dx / s : 0;
        velocity[k * 2 + 1] = s > 0 ? dz / s : 0;
    }
    return { distance, speed, velocity };
}

/** The distance covered by count clock `c`: linear within each count. */
export function groundDistanceAt(track: GroundTrack, c: number): number {
    const d = track.distance;
    const K = d.length - 1;
    if (K <= 0 || !(c > 0)) return 0;
    if (c >= K) return d[K];
    const k = Math.floor(c);
    return d[k] + (c - k) * (d[k + 1] - d[k]);
}

/**
 * The ground velocity at count clock `c`, (x, z) in m/s into `out`: each
 * count's at its middle, linear between, so a silk eases into a move instead
 * of jumping at the count boundary. Through a corner it passes below either leg's speed.
 */
export function groundVelocityAt(
    track: GroundTrack,
    c: number,
    out: [number, number] = [0, 0],
): [number, number] {
    const v = track.velocity;
    const K = v.length / 2;
    out[0] = out[1] = 0;
    if (K === 0 || !(c >= 0) || c > K) return out;
    const m = Math.min(Math.max(c - 0.5, 0), K - 1);
    const k = Math.min(Math.floor(m), K - 1);
    const next = Math.min(k + 1, K - 1);
    out[0] = v[k * 2] + (m - k) * (v[next * 2] - v[k * 2]);
    out[1] = v[k * 2 + 1] + (m - k) * (v[next * 2 + 1] - v[k * 2 + 1]);
    return out;
}
