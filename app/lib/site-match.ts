const SITE_NAME_STOPWORDS = new Set([
  "the",
  "of",
  "and",
  "at",
  "in",
  "for",
  "by",
  "near",
  "mall",
  "shopping",
  "centre",
  "center",
  "plaza",
  "complex",
]);

function normalizeSiteName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function siteNameTokens(name: string): string[] {
  return normalizeSiteName(name)
    .split(" ")
    .filter((token) => token.length > 1 && !SITE_NAME_STOPWORDS.has(token));
}

/**
 * Returns true when a candidate name refers to the selected site. The check is
 * directional: the candidate may be a shorter version of the selected display
 * name, but a broader neighbourhood name must not hide an unrelated mall.
 */
export function namesLikelySameSite(
  name: string,
  selectedArea: string,
): boolean {
  const nameNormalized = normalizeSiteName(name);
  const selectedNormalized = normalizeSiteName(selectedArea);

  if (!nameNormalized || !selectedNormalized) return false;
  if (nameNormalized === selectedNormalized) return true;

  if (
    nameNormalized.length >= 4 &&
    selectedNormalized.includes(nameNormalized)
  ) {
    return true;
  }

  const nameTokens = siteNameTokens(name);
  const selectedTokens = siteNameTokens(selectedArea);

  if (nameTokens.length < 2 || selectedTokens.length === 0) return false;

  // The first two distinctive tokens identify the property. This catches
  // names padded with "Shopping Centre" or a locality without matching every
  // branch of a brand.
  return (
    selectedTokens.includes(nameTokens[0]) &&
    selectedTokens.includes(nameTokens[1])
  );
}
