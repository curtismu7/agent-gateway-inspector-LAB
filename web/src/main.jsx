import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { installArmFetch } from "./lib/arm.js";
import "./styles/standalone-ui.css";
import "./top-menu/top-menu.css";
import "./components/JsonPane.css";
import "./components/VerifyMark.css";
import "./gateway-trace/gateway-trace.css";
import "./app.css";

installArmFetch(); // Real arming is per tab: the token goes on every /api/ request, the vendored gateway card included
createRoot(document.getElementById("root")).render(<App />);
