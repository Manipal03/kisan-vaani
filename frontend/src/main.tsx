import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import About from "./About";
import Chat from "./Chat";
import Crops from "./Crops";
import Farmer from "./Farmer";
import Officer from "./Officer";
import Status from "./Status";
import Weather from "./Weather";
import { usePath } from "./nav";

// Pages: / (ask by voice), /crops, /weather, /about, /status, /officer. A tiny router, no library.
function App() {
  const path = usePath();
  if (path.startsWith("/officer")) return <Officer />;
  if (path.startsWith("/chat")) return <Chat />;
  if (path.startsWith("/crops")) return <Crops />;
  if (path.startsWith("/weather")) return <Weather />;
  if (path.startsWith("/about")) return <About />;
  if (path.startsWith("/status")) return <Status />;
  return <Farmer />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Installable and usable offline: cache the app shell (production builds only).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
