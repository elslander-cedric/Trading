import path from "node:path";

/** The gitignored folder for what the app can fetch again. TRADING_CACHE_DIR moves it, for tests. */
export const cacheDir = () => process.env.TRADING_CACHE_DIR ?? path.join(process.cwd(), ".cache");
