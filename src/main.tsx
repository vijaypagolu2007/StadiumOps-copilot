import { render } from "solid-js/web";
import { applyTheme, resolveInitialTheme } from "@/app/theme";
import { App } from "@/app/App";
import "./styles.css";

applyTheme(resolveInitialTheme());

const root = document.getElementById("root");
if (root) {
  render(() => <App />, root);
}
