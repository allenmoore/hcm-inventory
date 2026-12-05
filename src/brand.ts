// Hope Center Ministries brand values (from the HCM Brand Guidelines, March 2023).
// Colors are also mirrored as CSS variables in styles.css.
export const BRAND = {
  name: "Hope Center Ministries",
  colors: {
    navy: "#254151", // primary
    gray: "#606060", // primary; web body copy
    lightGray: "#8C8C8B", // secondary
    red: "#D55342", // secondary accent
    white: "#FFFFFF",
    link: "#0EA9D6", // web hyperlinks
    headline: "#000000", // web headlines
  },
  logo: {
    standard: "/brand/logo.png", // standard horizontal logo, blue
    reversed: "/brand/logo-reversed.png", // one-color reversed, for dark backgrounds
    icon: "/brand/icon.png",
    iconReversed: "/brand/icon-reversed.png",
  },
} as const;
