/** Only a weak forecast gets a colour. */
export function confidenceColor(confidence: number): string {
  if (confidence >= 0.8) return "";
  return confidence >= 0.5 ? "text-ios-orange" : "text-ios-red";
}
