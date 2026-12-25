import { call } from "./native";

const CONTAINER_ID = "print-pages";

/**
 * A web view can only print all of its page, so the pages are put into it, and
 * nothing but them shows on paper. They stay there until something else is
 * printed: nobody says when the Mac is done with them.
 */
export const printPages = async (
  pages: readonly HTMLImageElement[],
  isWide: boolean,
) => {
  const previous = document.getElementById(CONTAINER_ID);
  previous?.querySelectorAll("img").forEach((page) => {
    URL.revokeObjectURL(page.src);
  });
  previous?.remove();

  const container = document.createElement("div");
  container.id = CONTAINER_ID;
  const style = document.createElement("style");
  // Only the width follows the paper here, so the height goes by that. It fits
  // on A4 as well as on Letter. The paper has no margins of its own.
  style.textContent = `
    #${CONTAINER_ID} { display: none; }
    @media print {
      html, body {
        height: auto !important;
        overflow: visible !important;
        background: #fff !important;
      }
      body > * { display: none !important; }
      body > #${CONTAINER_ID} { display: block !important; }
      #${CONTAINER_ID} img {
        display: block;
        width: 100%;
        box-sizing: border-box;
        padding: 4%;
        aspect-ratio: ${isWide ? "1 / 0.7" : "1 / 1.28"};
        object-fit: contain;
        break-after: page;
      }
      #${CONTAINER_ID} img:last-child { break-after: auto; }
    }
  `;
  container.append(style, ...pages);
  document.body.appendChild(container);
  await call("print_window", { landscape: isWide });
};
