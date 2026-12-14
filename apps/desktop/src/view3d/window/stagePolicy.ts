/**
 * Progressive stage scheduling policy for the 3D View window (`Scene.tsx`).
 *
 * Kept pure so unit tests can pin the exact software-WebGL + ANGLE behavior:
 * ANGLE on Mesa `llvmpipe` / SwiftShader advertises
 * `KHR_parallel_shader_compile`, even though shader compilation, buffer
 * uploads, and first-draw rasterization still run on the CPU and stall the
 * main thread for 400-3800 ms. `softwareGl` therefore always overrides the
 * extension check.
 */

export type ProgressiveStage = "kit" | "crowd" | "fieldDetail";

export interface StageDeferralInputs {
    /** True when WebGL renders on the CPU (SwiftShader, llvmpipe, Basic Render). */
    softwareGl: boolean;
    /** True when the context reports `KHR_parallel_shader_compile`. */
    hasParallelExtension: boolean;
    /**
     * True when the viewer explicitly triggered this change right now (e.g.
     * picking another venue in Settings, or editing the field once a full
     * field is already mounted). Explicit changes never wait for pause.
     */
    isExplicitChange: boolean;
}

/**
 * True only when the driver can compile shaders on real GPU worker threads
 * without competing with the main thread on the CPU.
 */
export function canParallelCompile(
    hasParallelExtension: boolean,
    softwareGl: boolean,
): boolean {
    return !softwareGl && hasParallelExtension;
}

/**
 * Whether a progressive stage should wait until playback is paused before
 * mounting and forcing its first draw in the same synchronous turn.
 *
 * - Explicit viewer actions always run immediately.
 * - Initial full-resolution field upgrades (`fieldDetail`) always defer while
 *   playing because painting and uploading a 4K/8K canvas blocks the main
 *   thread on every GPU.
 * - Background `kit` and `crowd` stages defer on software WebGL (or drivers
 *   without parallel shader compile), while hardware GPUs with parallel
 *   compile stream them in smoothly during playback.
 */
export function shouldDeferStageWhilePlaying(
    stage: ProgressiveStage,
    { softwareGl, hasParallelExtension, isExplicitChange }: StageDeferralInputs,
): boolean {
    if (isExplicitChange) return false;
    if (stage === "fieldDetail") return true;
    return !canParallelCompile(hasParallelExtension, softwareGl);
}

/** Records a `performance.mark` for stage timing diagnostics and e2e logs. */
export function recordStageMark(name: string): void {
    if (
        typeof performance !== "undefined" &&
        typeof performance.mark === "function"
    ) {
        performance.mark(`view3d:${name}`);
    }
}
