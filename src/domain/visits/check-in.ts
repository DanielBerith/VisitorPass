import { dateOf } from "../common/dates.js";
import type { DenyEntry } from "../people/deny-entry.js";
import type { VisitorType } from "../people/visitor-type.js";
import type { Site } from "../sites/site.js";
import type { Visit } from "./visit.js";

export const RefusalReasons = ["Evacuation", "OutsideWindow", "OnDenyList", "NoAccess", "AlreadyOnSite", "SiteFull"] as const;
export type RefusalReason = (typeof RefusalReasons)[number];

export interface Refusal {
  reason: RefusalReason;
  message: string;
}

/** What it is like at the site when somebody arrives. */
export interface Arrival {
  site: Site;
  type: VisitorType;
  isEvacuated: boolean;
  onSite: readonly Visit[];
  /** What the deny list says about the visitor. */
  denied: readonly DenyEntry[];
}

/** Why a visitor can't come in now, or null when they can. */
export function refusalOf(visit: Visit, { site, type, isEvacuated, onSite, denied }: Arrival, now: Date): Refusal | null {
  const { expectedFrom, expectedUntil, email } = visit.state;
  if (isEvacuated) {
    return { reason: "Evacuation", message: `${site.code} is being evacuated.` };
  }
  if (now < expectedFrom || now > expectedUntil) {
    const [from, until] = [expectedFrom.toISOString(), expectedUntil.toISOString()];
    return { reason: "OutsideWindow", message: `The visitor is expected from ${from} until ${until}.` };
  }
  if (denied.some((entry) => entry.countsAt(site.id, dateOf(now)))) {
    return { reason: "OnDenyList", message: "The visitor is on the deny list." };
  }
  if (type.zonesAt(site).length === 0) {
    return { reason: "NoAccess", message: `Visitor type ${type.code} can't enter any zone of ${site.code} any more.` };
  }
  if (onSite.some((other) => other.state.email === email)) {
    return { reason: "AlreadyOnSite", message: "The visitor is already on site." };
  }
  const { maxOccupancy } = site.state;
  if (onSite.length >= maxOccupancy) {
    return { reason: "SiteFull", message: `${site.code} is full with ${onSite.length} of ${maxOccupancy} visitors.` };
  }
  return null;
}
