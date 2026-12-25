/**
 * Order limits as a leaf module (no imports). They are read while other modules build their validation
 * schemas at load time, so they must not live in a module that takes part in an import cycle
 * (stores -> store-template -> order-settings -> order-core -> stores): read from there mid-load, a constant
 * is not initialised yet and the whole request fails.
 */
export const MAX_MINOR = 2_147_483_647; // int4
export const MAX_LINE_QUANTITY = 20;
export const MAX_LINES = 30;
