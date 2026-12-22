/**
 * Points the editor to the fonts that are deployed with `excalidraw-app`, and
 * preloads the ones that every visit needs.
 *
 * @returns {import("vite").PluginOption}
 */
module.exports.woff2BrowserPlugin = () => {
  let isDev;

  const preload = (file) => `<link
        rel="preload"
        href="/fonts/${file}"
        as="font"
        type="font/woff2"
        crossorigin="anonymous"
      />`;

  return {
    name: "woff2BrowserPlugin",
    enforce: "pre",
    config(_, { command }) {
      isDev = command === "serve";
    },
    transform(code, id) {
      if (!isDev && id.endsWith("excalidraw-app/index.html")) {
        return code.replace(
          "<!-- PLACEHOLDER:EXCALIDRAW_APP_FONTS -->",
          `<script>
        window.EXCALIDRAW_ASSET_PATH = "/";
      </script>
      ${preload("Nunito/Nunito-UI-latin.woff2")}
      ${preload("BricolageGrotesque/BricolageGrotesque-latin.woff2")}
    `,
        );
      }
    },
  };
};
