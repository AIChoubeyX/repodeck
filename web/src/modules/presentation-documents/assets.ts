export const assetURL = (deck: string, id: string) =>
  "/api/v1/assets?deck=" +
  encodeURIComponent(deck) +
  "&id=" +
  encodeURIComponent(id);
