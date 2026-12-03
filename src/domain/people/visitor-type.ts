import { switchActive } from "../common/active.js";
import { AggregateRoot, Entity } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import { Guard } from "../common/guard.js";
import type { Site } from "../sites/site.js";

export interface VisitorTypeState {
  id: number;
  version: number;
  code: string;
  name: string;
  isActive: boolean;
}

/** A zone that visitors of a type may enter. */
export class ZoneAccess extends Entity {
  readonly state: Readonly<{ zoneId: number }>;

  constructor(id: number, zoneId: number) {
    super(id);
    this.state = { zoneId };
  }
}

export class VisitorType extends AggregateRoot {
  static readonly CodeMaxLength = 20;
  static readonly NameMaxLength = 100;

  readonly state: Readonly<VisitorTypeState>;
  readonly #state: VisitorTypeState;
  #access: readonly ZoneAccess[];

  private constructor(state: VisitorTypeState, access: readonly ZoneAccess[]) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
    this.#access = access;
  }

  static create(code: string, name: string, zoneIds: readonly number[]): VisitorType {
    const type = new VisitorType(
      {
        id: 0,
        version: 0,
        code: Guard.code(code, "Code", VisitorType.CodeMaxLength),
        name: Guard.text(name, "Name", VisitorType.NameMaxLength),
        isActive: true,
      },
      [],
    );
    type.#allow(zoneIds);
    return type;
  }

  static restore(state: VisitorTypeState, access: readonly ZoneAccess[]): VisitorType {
    return new VisitorType(state, access);
  }

  get code(): string {
    return this.#state.code;
  }

  get access(): readonly ZoneAccess[] {
    return this.#access;
  }

  change(name: string, zoneIds: readonly number[]): void {
    this.#state.name = Guard.text(name, "Name", VisitorType.NameMaxLength);
    this.#allow(zoneIds);
  }

  setActive(isActive: boolean): void {
    this.#state.isActive = switchActive(this.#state.isActive, isActive, "Visitor type", this.code);
  }

  ensureActive(): void {
    if (!this.#state.isActive) {
      throw new BusinessRuleError("visitor_type_inactive", `Visitor type ${this.code} is inactive.`);
    }
  }

  /** The names of the zones of a site that this type may enter. */
  zonesAt(site: Site): string[] {
    const open = new Set(this.#access.map((access) => access.state.zoneId));
    return site.zones.filter((zone) => open.has(zone.id)).map((zone) => zone.state.name);
  }

  #allow(zoneIds: readonly number[]): void {
    const known = new Map(this.#access.map((access) => [access.state.zoneId, access]));
    this.#access = [...new Set(zoneIds)].map((zoneId) => known.get(zoneId) ?? new ZoneAccess(0, zoneId));
  }
}
