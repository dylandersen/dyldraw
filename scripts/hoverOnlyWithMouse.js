const CAN_HOVER = "(hover: hover) and (pointer: fine)";

/** what's in `:not()` is about when there's nothing hovering */
const withoutNegations = (selector) => {
  let result = "";
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    if (depth === 0 && selector.startsWith(":not(", i)) {
      depth = 1;
      i += ":not(".length - 1;
    } else if (depth === 0) {
      result += selector[i];
    } else if (selector[i] === "(") {
      depth++;
    } else if (selector[i] === ")") {
      depth--;
    }
  }
  return result;
};

const isAboutHovering = (selector) =>
  /:hover\b/.test(withoutNegations(selector));

/**
 * A tap leaves `:hover` on until the next one somewhere else, so on a phone
 * every button would look stuck after it was pressed. This keeps all styles
 * for hovering to pointers that can hover, so none of them has to say so.
 *
 * @returns {import("postcss").Plugin}
 */
module.exports.hoverOnlyWithMouse = () => ({
  postcssPlugin: "hover-only-with-mouse",
  Once(root, { AtRule }) {
    root.walkRules(/:hover/, (rule) => {
      if (rule.parent.type === "atrule" && rule.parent.params === CAN_HOVER) {
        return;
      }

      const hovering = rule.selectors.filter(isAboutHovering);
      if (hovering.length === 0) {
        return;
      }

      // right after the rest of the rule, so that the same styles win
      const media = new AtRule({
        name: "media",
        params: CAN_HOVER,
        source: rule.source,
      });
      media.append(rule.clone({ selectors: hovering }));
      rule.after(media);

      if (hovering.length === rule.selectors.length) {
        rule.remove();
      } else {
        rule.selectors = rule.selectors.filter(
          (selector) => !isAboutHovering(selector),
        );
      }
    });
  },
});
