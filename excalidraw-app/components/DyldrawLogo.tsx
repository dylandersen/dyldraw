/** The mascot doing something, for a screen that would otherwise be empty. */
export const MascotPose = ({
  pose,
}: {
  pose: "trash" | "search" | "broken";
}) => (
  <img
    className="mascot-pose"
    src={`/mascot-${pose}.webp`}
    alt=""
    width={132}
    height={132}
    draggable={false}
  />
);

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
