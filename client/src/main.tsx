import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import {registerOffline} from "./lib/offline";
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
registerOffline();
