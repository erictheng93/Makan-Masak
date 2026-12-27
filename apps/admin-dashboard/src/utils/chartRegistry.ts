import {
  Chart,
  ArcElement,
  BarController,
  DoughnutController,
  LineController,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import { watch } from "vue";
import { isDark } from "@makanmasak/shared/composables/useTheme";

// Tree-shaken chart.js has no built-in types: `new Chart({ type: "bar" })`
// throws '"bar" is not a registered controller' unless the controller is
// registered. Every component that constructs a Chart directly imports this.
Chart.register(
  ArcElement,
  BarController,
  DoughnutController,
  LineController,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

// A canvas cannot read CSS variables, so Chart.js gets the page's colours as its
// defaults. A chart that sets no colours of its own then follows the theme.
function applyTheme() {
  const root = getComputedStyle(document.documentElement);
  const read = (name: string) => root.getPropertyValue(name).trim();

  Chart.defaults.color = read("--ui-muted");
  Chart.defaults.borderColor = read("--ui-separator");
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Object.assign(Chart.defaults.plugins.tooltip, {
    backgroundColor: read("--ui-raised"),
    titleColor: read("--ui-ink"),
    bodyColor: read("--ui-ink"),
    borderColor: read("--ui-separator"),
    borderWidth: 1,
    cornerRadius: 12,
    padding: 12,
    boxPadding: 4,
  });

  for (const chart of Object.values(Chart.instances)) chart.update("none");
}

watch(isDark, applyTheme, { immediate: true });
