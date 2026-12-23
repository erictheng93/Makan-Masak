interface AtRule {
  nodes?: unknown[];
  replaceWith(...nodes: unknown[]): unknown;
  remove(): unknown;
}

/**
 * PostCSS plugin: unwrap every `@layer` block Tailwind 4 emits.
 *
 * Tailwind 3 used `@layer` only for ordering. In v4 it is a real cascade layer,
 * and any unlayered rule beats a layered one whatever its specificity. The apps
 * have plenty of unlayered CSS (app-ui.css, SFC styles, vendor CSS), which would
 * all start to override utilities. It also keeps styles working in browsers that
 * drop `@layer` blocks they do not know.
 */
export const tailwindUnlayer = {
  postcssPlugin: "tailwind-unlayer",
  AtRule: {
    layer(rule: AtRule) {
      if (rule.nodes) rule.replaceWith(rule.nodes);
      else rule.remove();
    },
  },
};
