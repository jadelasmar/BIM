import { TONE_COLORS } from "./toneColors";

export const toneClasses = {
  blue: TONE_COLORS.blueSoft10Nexus,
  cyan: TONE_COLORS.cyanSoft10,
  danger: TONE_COLORS.redSoft10Nexus,
  green: TONE_COLORS.emeraldSoft10Nexus,
  gray: TONE_COLORS.zincSoft10,
  indigo: TONE_COLORS.indigoSoft10,
  neutral: TONE_COLORS.zinc70060,
  orange: TONE_COLORS.amberSoft10Nexus,
  pink: TONE_COLORS.pinkSoft10,
  purple: TONE_COLORS.violetSoft10Nexus,
  red: TONE_COLORS.redSoft10Nexus,
  sky: TONE_COLORS.skySoft10,
  stock: TONE_COLORS.zinc70060,
  teal: TONE_COLORS.tealSoft10,
  warning: TONE_COLORS.amberSoft10Nexus,
  yellow: TONE_COLORS.yellowSoft10
};

export const workflowMeta = {
  add_product: { icon: "plus", tone: "green" },
  product_groups: { icon: "layers", tone: "blue" },
  add_stock_unit: { icon: "package-plus", tone: "blue" },
  receive_stock: { icon: "inbox", tone: "teal" },
  create_delivery: { icon: "delivery", tone: "indigo" },
  create_reservation: { icon: "clock-3", tone: "purple" },
  create_issue: { icon: "user-check", tone: "cyan" },
  create_repair: { icon: "wrench", tone: "pink" },
  create_removal: { icon: "package-x", tone: "danger" },
  create_client_return: { icon: "reset", tone: "yellow" },
  create_client_request: { icon: "clipboard", tone: "orange" },
  orders: { icon: "kanban", tone: "orange" },
  create_client_upgrade: { icon: "refresh-cw", tone: "sky" },
  create_updater: { icon: "layers", tone: "indigo" },
  add_supplier: { icon: "suppliers", tone: "orange" },
  add_client: { icon: "clients", tone: "neutral" }
};
