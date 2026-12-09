import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { WrappedStory } from "./views/WrappedStory";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WrappedStory />
  </StrictMode>
);
