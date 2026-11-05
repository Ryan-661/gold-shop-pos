import "@fontsource/noto-sans-myanmar/400.css";
import "./style.css";
import { mountOwnerSetup } from "./view";
const api = window.ownerSetup,
  root = document.getElementById("setup");
if (api && root) {
  const dispose = mountOwnerSetup(root, api);
  window.addEventListener("pagehide", dispose, { once: true });
}
