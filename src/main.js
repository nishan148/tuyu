import "./styles/global.css";
import { Router } from "./router.js";

const app = document.querySelector("#app");
new Router(app).start().catch((error) => {
  document.querySelector("#routeLoader")?.classList.add("hidden");
  app.innerHTML = `<main class="fatal"><h1>MythMind could not start.</h1><p>Please refresh or contact support if this continues.</p></main>`;
  console.error(error);
});