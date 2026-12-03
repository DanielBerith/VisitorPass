import { randomInt } from "node:crypto";

/** Letters and digits that can't be mistaken for each other. */
const characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const partLength = 4;

/** A code such as K7QM-2XRA. */
export function newBadgeCode(): string {
  const part = () => Array.from({ length: partLength }, () => characters[randomInt(characters.length)]).join("");
  return `${part()}-${part()}`;
}
