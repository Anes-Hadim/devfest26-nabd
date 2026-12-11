/** Demo helpers (sample accounts, PC switcher, mission control). On by default: every record in Nabd's
 *  demo is synthetic. Build with NEXT_PUBLIC_NABD_DEMO=off for a hospital install. */
export const DEMO = process.env.NEXT_PUBLIC_NABD_DEMO !== "off";
