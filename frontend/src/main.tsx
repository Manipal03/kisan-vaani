import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import Farmer from "./Farmer";
import Officer from "./Officer";

// Two routes only, so no router library: "/" is the farmer screen, "/officer" the dashboard.
const isOfficer = window.location.pathname.startsWith("/officer");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isOfficer ? <Officer /> : <Farmer />}</React.StrictMode>
);

// Installable and usable offline: cache the app shell (production builds only).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
