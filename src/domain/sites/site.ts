import { switchActive } from "../common/active.js";
import { AggregateRoot, Entity } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import { Guard } from "../common/guard.js";

export interface SiteState {
  id: number;
  version: number;
  code: string;
  name: string;
  /** The most visitors that can be on site at the same time. */
  maxOccupancy: number;
  isActive: boolean;
}

export class Zone extends Entity {
  readonly state: Readonly<{ name: string }>;

  constructor(id: number, name: string) {
    super(id);
    this.state = { name };
  }
}

export class Site extends AggregateRoot {
  static readonly CodeMaxLength = 20;
  static readonly NameMaxLength = 100;
  static readonly MaxOccupancy = 100_000;
  static readonly MaxZones = 100;

  readonly state: Readonly<SiteState>;
  readonly #state: SiteState;
  readonly #zones: Zone[];

  private constructor(state: SiteState, zones: readonly Zone[]) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
    this.#zones = [...zones];
  }

  static create(code: string, name: string, maxOccupancy: number, zones: readonly string[]): Site {
    const state = { id: 0, version: 0, code: Guard.code(code, "Code", Site.CodeMaxLength), isActive: true };
    const site = new Site({ ...state, ...checkedDetails(name, maxOccupancy) }, []);
    zones.forEach((zone) => site.addZone(zone));
    return site;
  }

  static restore(state: SiteState, zones: readonly Zone[]): Site {
    return new Site(state, zones);
  }

  get code(): string {
    return this.#state.code;
  }

  get zones(): readonly Zone[] {
    return this.#zones;
  }

  /** A lower occupancy sends nobody away, but nobody else can come in until enough people left. */
  change(name: string, maxOccupancy: number): void {
    Object.assign(this.#state, checkedDetails(name, maxOccupancy));
  }

  /** <visits> are the visitors who are on site or expected. */
  setActive(isActive: boolean, visits: number): void {
    const next = switchActive(this.#state.isActive, isActive, "Site", this.code);
    if (!next && visits > 0) {
      throw new BusinessRuleError("site_in_use", `${visits} visitors are on site or expected at ${this.code}.`);
    }
    this.#state.isActive = next;
  }

  ensureActive(): void {
    if (!this.#state.isActive) {
      throw new BusinessRuleError("site_inactive", `Site ${this.code} is inactive.`);
    }
  }

  addZone(name: string): void {
    if (this.#zones.length >= Site.MaxZones) {
      throw new BusinessRuleError("too_many_zones", `A site has at most ${Site.MaxZones} zones.`);
    }
    this.#zones.push(new Zone(0, this.#checkedZone(0, name)));
  }

  renameZone(id: number, name: string): void {
    this.#zones[this.#zoneIndex(id)] = new Zone(id, this.#checkedZone(id, name));
  }

  /** <types> are the visitor types that may enter the zone. */
  removeZone(id: number, types: readonly string[]): void {
    const index = this.#zoneIndex(id);
    if (types.length > 0) {
      throw new BusinessRuleError("zone_in_use", `The zone is open to ${types.join(", ")}.`);
    }
    this.#zones.splice(index, 1);
  }

  #zoneIndex(id: number): number {
    const index = this.#zones.findIndex((zone) => zone.id === id);
    if (index < 0) {
      throw new BusinessRuleError("unknown_zone", `Site ${this.code} has no zone ${id}.`);
    }
    return index;
  }

  #checkedZone(id: number, name: string): string {
    const checked = Guard.text(name, "Zone name", Site.NameMaxLength);
    if (this.#zones.some((zone) => zone.id !== id && zone.state.name.toLowerCase() === checked.toLowerCase())) {
      throw new BusinessRuleError("duplicate_zone", `Site ${this.code} already has a zone named ${checked}.`);
    }
    return checked;
  }
}

function checkedDetails(name: string, maxOccupancy: number): Pick<SiteState, "name" | "maxOccupancy"> {
  return {
    name: Guard.text(name, "Name", Site.NameMaxLength),
    maxOccupancy: Guard.range(maxOccupancy, "Maximum occupancy", 1, Site.MaxOccupancy),
  };
}
