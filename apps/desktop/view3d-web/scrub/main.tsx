/**
 * TEMPORARY (see ../README.md). Entry for the guard move scrub page: one
 * performer playing a guard move or position, read from the query string.
 */
import ReactDOM from "react-dom/client";
import "../styles.css";
import "@fontsource/dm-mono";
import "@fontsource/dm-sans";
import { ScrubPage } from "./ScrubPage";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    // no StrictMode: the stage's WebGL renderer is made once for its canvas
    <ScrubPage />,
);
