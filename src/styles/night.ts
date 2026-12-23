import design from "../../docs/design/tokens.json";

/** The page's background for places CSS cannot reach, such as the browser's own bars. */
export const night = design.color.tokens.find(({ name }) => name === "night")?.value.night;
