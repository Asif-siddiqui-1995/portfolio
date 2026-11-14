// Page-wide decorative layers.
//
// A full-page <GhostFibers /> canvas used to live here, but every section
// (and the hero) paints an opaque background over it, so it was never
// visible while still rendering WebGL + bloom every frame across the whole
// page height. The hero has its own fibers canvas, which is what you see.
export default function BackgroundEffects() {
    return (
        <>
            <div className="ambient-glow" aria-hidden="true" />
            <div className="noise-overlay" aria-hidden="true" />
        </>
    );
}
