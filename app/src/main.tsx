import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PhotoStage } from "./components/PhotoStage";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("The page has no root element.");

// The photographer opens this same page with `?photo=1` in a window of its own,
// where the only thing on screen is the prop being drawn.
const photoMode = new URLSearchParams(window.location.search).has("photo");

// Photo mode runs without StrictMode: its double mount would open a second
// WebGL context on the same canvas, and the frame being captured would be blank.
createRoot(container).render(
  photoMode ? (
    <PhotoStage />
  ) : (
    <StrictMode>
      <App />
    </StrictMode>
  ),
);
