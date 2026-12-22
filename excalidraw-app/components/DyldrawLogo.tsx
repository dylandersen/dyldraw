/** The mascot's face at icon sizes, all of them when there's room. */
export const DyldrawLogoIcon = ({ size = 18 }: { size?: number }) => (
  <img
    className="dyldraw-logo"
    src={size > 32 ? "/mascot.webp" : "/logo.webp"}
    alt=""
    width={size}
    height={size}
    draggable={false}
  />
);
